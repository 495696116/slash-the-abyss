import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { chapterLines, dialogue, dialogueMix, speaker } from '../src/beats.ts'

const base = process.env.PREVIEW_URL || 'http://127.0.0.1:4399'
const root = new URL('../public/assets/audio/voice/', import.meta.url)
const lines = JSON.parse(await readFile(new URL('voice-manifest.json', root)))
const cast = await fetch(new URL('/assets/presentation.json', base)).then(r => r.json())
assert.deepEqual(lines.map(l => l.id).sort(), Object.keys(dialogue).sort())
assert.equal(lines.length, 18)
assert.equal((await readdir(root)).filter(name => name.endsWith('.mp3')).length, 18)
for (const line of lines) {
  const { id, text, role, duration } = line
  assert.equal(text, dialogue[id])
  assert.equal(role, speaker(id))
  assert.deepEqual(cast.captions[id], { text, role, duration })
  const bytes = await readFile(new URL(id + '.mp3', root))
  const served = await fetch(new URL(cast.audio.voice[id], base))
  assert.ok(served.ok)
  assert.ok(bytes.equals(Buffer.from(await served.arrayBuffer())), 'Served take differs: ' + id)
  // MPEG-1 Layer III Info header and gapless encoder delay/padding give the decoded PCM length.
  const info = bytes.indexOf('Info')
  assert.ok(info >= 36, id)
  const header = bytes.subarray(info - 36, info - 32)
  assert.equal(header.readUInt16BE() & 0xfffe, 0xfffa)
  assert.equal(header[2] >> 4, 13, '256 kbps ' + id)
  assert.equal((header[2] >> 2) & 3, 0, '44.1 kHz ' + id)
  assert.notEqual(header[3] >> 6, 3, 'stereo ' + id)
  const flags = bytes.readUInt32BE(info + 4)
  assert.ok(flags & 1)
  let encoder = info + 8
  for (const [flag, size] of [[1,4], [2,4], [4,100], [8,4]]) if (flags & flag) encoder += size
  const trim = bytes.readUIntBE(encoder + 21, 3)
  const samples = bytes.readUInt32BE(info + 8) * 1152 - (trim >> 12) - (trim & 4095)
  assert.equal(Math.round(duration * 44100), samples, id)
}

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
  args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : []
})
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  // Exercise the real painting fallback even when the optional movies have been installed.
  await page.route('**/assets/presentation.json', r => r.fulfill({ json: { ...cast, cutscenes: {} } }))
  await page.addInitScript(({ lines, duck }) => {
    const trace = window.voiceTrace = { events: [], samples: {}, release: {}, combat: [], errors: [] }
    const byId = new Map(lines.map(line => [line.id, line]))
    const urlId = url => new URL(url, location.href).pathname.match(/\/audio\/voice\/([\w-]+)\.mp3$/)?.[1]
    const active = new Set()
    let bed, lastEnded
    window.Audio = new Proxy(window.Audio, { construct(target, args) {
      const element = Reflect.construct(target, args)
      const id = urlId(element.src)
      if (id) {
        for (const type of ['playing', 'ended']) element.addEventListener(type, () => {
          trace.events.push({ id, type, at: performance.now(), time: element.currentTime, duration: element.duration })
          if (type === 'playing') { active.add(element); lastEnded = null }
          else { active.delete(element); lastEnded = id }
        })
        element.addEventListener('error', () => { if (element.getAttribute('src')) trace.errors.push('media ' + id) })
      } else if (element.src.includes('/music/')) {
        element.addEventListener('playing', () => { if (element.volume <= .2) bed = element })
      }
      return element
    } })
    function sample() {
      if (active.size > 1) trace.errors.push('overlapping takes')
      for (const el of active) {
        if (el.paused || el.currentTime < .05 || el.duration - el.currentTime < .05) continue
        const id = urlId(el.src), line = byId.get(id)
        const cap = document.querySelector('.pavo-film:not([hidden]) .film-dialogue:not([hidden])')
        if (el.muted || el.playbackRate !== 1 || cap?.dataset.line !== id ||
            cap?.querySelector('small')?.textContent !== line.role || cap?.querySelector('span')?.textContent !== line.text)
          trace.errors.push('audiovisual mismatch ' + id)
        if (bed && !bed.paused && !bed.muted && Math.abs(bed.volume - .19 * duck) < .001)
          trace.samples[id] = (trace.samples[id] || 0) + 1
      }
      if (lastEnded && bed && !bed.paused) trace.release[lastEnded] = Math.max(trace.release[lastEnded] || 0, bed.volume)
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
    // Follow each real fetched combat buffer through decoding to its native source.start().
    const urls = new WeakMap()
    const read = Response.prototype.arrayBuffer, decode = BaseAudioContext.prototype.decodeAudioData
    Response.prototype.arrayBuffer = async function() {
      const bytes = await read.call(this)
      const id = urlId(this.url)
      if (id) urls.set(bytes, id)
      return bytes
    }
    BaseAudioContext.prototype.decodeAudioData = function(bytes, ...args) {
      const result = decode.call(this, bytes, ...args), id = urls.get(bytes)
      if (id) result.then(buffer => urls.set(buffer, id))
      return result
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function(...args) {
      const id = urls.get(this.buffer)
      if (id) {
        const cap = document.querySelector('.voice-caption'), line = byId.get(id)
        if (cap.hidden || cap.dataset.line !== id || cap.textContent !== line.role + line.text)
          trace.errors.push('combat subtitle ' + id)
        trace.combat.push(id)
      }
      return start.apply(this, args)
    }
  }, { lines, duck: dialogueMix.gain })
  await page.goto(base)
  await page.getByRole('button', { name: '点击踏入山门' }).click()
  const heard = id => page.waitForFunction(id => window.voiceTrace.combat.includes(id), id, { timeout: 16000 })
  await heard('h_determination')
  assert.deepEqual(await page.evaluate(() => window.voiceTrace.combat), ['h_determination'])
  for (const [stage, phase, last] of [[2,'bridgeIntro','b2_intro'], [3,'draw','m_phase1_start'], [3,'ending','m_defeat_2']]) {
    await page.evaluate(([stage, phase]) => {
      const d = window.__ZHANYUAN_DEBUG__
      d.reset({ stage, initialState: { phase } }); d.resume()
    }, [stage, phase])
    await page.waitForFunction(id => window.voiceTrace.events.some(e => e.id === id && e.type === 'ended') &&
      !window.__ZHANYUAN_DEBUG__.getState().cinematicVideo, last)
  }
  for (const [event, id] of Object.entries({ b1_cover:'b1_cover', b2_taunt:'b2_taunt', b1_defeated:'b1_down', b2_defeated:'b2_down' })) {
    await page.evaluate(event => {
      const d = window.__ZHANYUAN_DEBUG__, s = d.reset({ stage: 2 })
      const fx = { id: 30, type: event, x: s.player.x, z: s.player.z, age: 0, life: 80, angle: 0, hue: 42, size: 1, owner: s.enemies[0].id }
      d.reset({ stage: 2, initialState: { serial: fx.id, effects: [fx], brothers: { ...s.brothers, intro: true } } })
      d.resume()
    }, event)
    await heard(id)
  }
  for (const [flaw, id] of [['greed','m_taunt_1'], ['roll','m_taunt_2'], ['balanced','m_act1_clear']]) {
    await page.evaluate(flaw => {
      const d = window.__ZHANYUAN_DEBUG__, s = d.reset({ stage: 1 })
      d.reset({ stage: 1, initialState: { phase: 'interlude', lastVerdict: { ...s.ai, mind: { ...s.ai.mind, flaw } } } })
    }, flaw)
    await heard(id)
  }
  for (const [stage, initialState, last] of [[2, { phase: 'bridgeYield' }, 'b2_yield'], [3, { bossPhase: 2 }, 'm_phase2_roar']]) {
    await page.evaluate(([stage, initialState]) => window.__ZHANYUAN_DEBUG__.reset({ stage, initialState }), [stage, initialState])
    await heard(last)
  }
  const t = await page.evaluate(() => window.voiceTrace)
  assert.deepEqual([...errors, ...t.errors], [])
  const film = Object.values(chapterLines).flat()
  assert.deepEqual(t.events.map(e => e.type + '/' + e.id), film.flatMap(id => ['playing/' + id, 'ended/' + id]))
  for (const e of t.events) {
    if (e.type === 'playing') assert.ok(e.time < .15, e.id + ' starts at ' + e.time)
    else assert.ok(Math.abs(e.time - e.duration) < .03, e.id + ' ended early')
    assert.ok(t.samples[e.id] > 8, 'Ducked frames ' + e.id)
  }
  for (const list of Object.values(chapterLines)) assert.ok(t.release[list.at(-1)] >= .188, 'BGM release ' + list.at(-1))
  assert.deepEqual([...new Set([...film, ...t.combat])].sort(), Object.keys(dialogue).sort())
  console.log(JSON.stringify({ takes: lines.length, firstScene: t.events.slice(0,4), duckedFrames: t.samples, release: t.release, combat: t.combat }))
} finally {
  await browser.close()
}
