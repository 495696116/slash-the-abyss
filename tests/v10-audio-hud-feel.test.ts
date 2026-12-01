import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { createServer as httpServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, afterEach, before, beforeEach, test } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import type { UI } from '../src/ui.ts'
import type { Effect, Stage, World } from '../src/types.ts'

declare global {
  interface Window {
    feel: { ui: UI; battle(stage: Stage): World; width(id: string): number }
  }
}

let vite: ViteDevServer, http: Server, browser: Browser, page: Page, origin: string, cache: string
const errors: string[] = []
before(async () => {
  cache = await mkdtemp(join(tmpdir(), 'zhanyuan-feel-'))
  http = httpServer((req, res) => {
    if (req.url !== '/feel-fixture') return vite.middlewares(req, res)
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><script type="module" src="/@vite/client"></script><link rel="stylesheet" href="/src/style.css"><main id="app"><div id="interface"></div></main></html>')
  })
  vite = await createServer({ cacheDir: cache, logLevel: 'error',
    server: { middlewareMode: true, port: 0, strictPort: false, watch: null, hmr: { server: http },
      fs: { allow: [process.cwd(), await realpath('node_modules'), cache] } } })
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve))
  origin = 'http://127.0.0.1:' + (http.address() as AddressInfo).port
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] })
})
after(async () => {
  await browser?.close()
  await vite?.close()
  if (http?.listening) await new Promise<void>(resolve => http.close(() => resolve()))
  if (cache) await rm(cache, { recursive: true, force: true })
})
beforeEach(async () => {
  page = await browser.newPage({ viewport: { width: 1440, height: 810 } })
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await page.goto(origin + '/feel-fixture')
  await page.evaluate(async () => {
    const [{ UI }, { Combat }] = await Promise.all([import('/src/ui.ts'), import('/src/combat.ts')])
    const noop = () => {}, combat = new Combat()
    const ui = new UI({ start: noop, listen: noop, command: noop, forge: noop, mute: noop,
      muted: () => true, replay: noop, camera: noop, hold: noop })
    window.feel = { ui, battle(stage) {
      const s = combat.reset({ stage })
      ui.invalidate()
      ui.draw(s)
      return s
    }, width(id) {
      return document.getElementById(id)!.getBoundingClientRect().width
    } }
  })
})
afterEach(async () => {
  await page?.close()
  assert.deepEqual(errors.splice(0), [])
})

test('弟子与宗师实测掉血四成，前沿立即缩进，金线停顿、滑落并在回血时同步', async () => {
  const shots = await page.evaluate(async () => {
    const { battle, ui, width } = window.feel, s = battle(3)
    const read = () => [width('hp'), width('loss'), width('enemyhp'), width('enemyloss')]
    const full = read()
    s.player.hp *= .6
    s.enemies[0].hp *= .6
    ui.draw(s)
    const now = performance.now()
    const at = async (ms: number) => {
      await new Promise(resolve => setTimeout(resolve, Math.max(0, ms - (performance.now() - now))))
      ui.draw(s)
      return read()
    }
    const flash = document.querySelector('.health')!.getAnimations()[0].effect!.getTiming().duration
    const immediate = read(), hold = await at(175), chasing = await at(350), settled = await at(850)
    for (const actor of [s.player, s.enemies[0]]) actor.hp = actor.maxHp * .35
    ui.draw(s)
    for (const actor of [s.player, s.enemies[0]]) actor.hp = actor.maxHp * .5
    ui.draw(s)
    const healed = read()
    return { full, immediate, hold, chasing, settled, healed, flash }
  })
  assert.equal(shots.flash, 180)
  for (const i of [0, 2]) {
    const full = shots.full[i], red = full * .6
    for (const shot of [shots.immediate, shots.hold]) {
      assert.ok(Math.abs(shot[i] - red) < 1 && Math.abs(shot[i + 1] - full) < 1, JSON.stringify(shots))
    }
    assert.ok(shots.chasing[i + 1] > red + 1 && shots.chasing[i + 1] < full - 2)
    assert.ok(Math.abs(shots.settled[i + 1] - red) < 1)
    assert.ok(Math.abs(shots.healed[i] - full / 2) < 1 && shots.healed[i] === shots.healed[i + 1])
  }
})

test('两位师兄分别受击，追落中再中刀从眼前金线续接，重开与换敌不继承旧残影', async () => {
  const result = await page.evaluate(async () => {
    const { ui, battle, width } = window.feel, s = battle(2)
    const elder = s.enemies.find(e => e.kind === 'elder')!, swift = s.enemies.find(e => e.kind === 'swift')!
    const full = width('hp-elder')
    elder.hp *= .6
    ui.draw(s)
    const swiftClean = width('hp-swift') === width('loss-swift')
    await new Promise(resolve => setTimeout(resolve, 355))
    const chasing = width('loss-elder')
    elder.hp = elder.maxHp * .3
    swift.hp *= .6
    ui.draw(s)
    const second = width('loss-elder'), otherGap = width('loss-swift') - width('hp-swift')
    await new Promise(resolve => setTimeout(resolve, 145))
    const held = width('loss-elder')
    elder.hp = 0
    ui.draw(s)
    const fatal = [width('hp-elder'), width('loss-elder')]
    const next = battle(1)
    next.enemies[1].hp *= .25
    next.focusId = next.enemies[1].id
    ui.draw(next)
    const switched = Math.abs(width('enemyhp') - width('enemyloss'))
    const last = battle(3)
    last.enemies[0].hp = 0
    ui.draw(last)
    const finalCut = [width('enemyhp'), width('enemyloss')]
    await document.getElementById('enemyloss')!.getAnimations()[0].finished
    ui.draw(last)
    return { full, swiftClean, chasing, second, otherGap, held, fatal, switched, finalCut,
      cleared: !document.querySelector('.enemy-hud')!.checkVisibility() }
  })
  assert.ok(result.swiftClean && result.chasing > result.full * .6 && result.chasing < result.full - 1)
  assert.ok(Math.abs(result.second - result.chasing) < 1 && Math.abs(result.held - result.second) < 1)
  assert.ok(result.otherGap > result.full / 3 && result.fatal[0] === 0 && result.fatal[1] > 0)
  assert.equal(result.switched, 0)
  assert.ok(result.finalCut[0] === 0 && result.finalCut[1] > 0 && result.cleared)
})

test('处决印随活目标开闭，七成五架势亮起，战报入手札并遵守观招间隔', async () => {
  const result = await page.evaluate(() => {
    const { ui, battle } = window.feel, s = battle(2)
    const [elder, swift] = s.enemies, notice = document.getElementById('notice')!
    const seals = () => [...document.querySelectorAll('.execute-seal')].filter(el => el.checkVisibility()).map(el => el.id)
    const state = () => { ui.draw(s); return [notice.textContent, seals()] }
    s.focusId = elder.id
    elder.posture = elder.maxPosture * .749
    swift.posture = swift.maxPosture * .75
    swift.parryWindow = 1
    const open = state(), ember = [elder, swift].map(a => document.getElementById('post-' + a.kind)!.parentElement!.classList.contains('near-break'))
    elder.parryWindow = 1
    const both = state()
    swift.parryWindow = 0
    const other = state()
    elder.hp = 0
    const ended = state()
    const single = battle(1)
    single.focusId = single.enemies[0].id
    single.enemies[1].parryWindow = 1
    ui.draw(single)
    const solo = [notice.textContent, seals()]
    single.enemies[1].parryWindow = 0
    const whisper = document.querySelector<HTMLElement>('.watcher-whisper')!
    let now = performance.now()
    Object.defineProperty(performance, 'now', { value: () => now })
    const report = (text: string) => {
      single.notice = text
      single.noticeTime = 75
      ui.draw(single)
      return [notice.textContent, whisper.hidden ? '' : whisper.textContent]
    }
    const sword = report('剑反　·　破法')
    now += 2700
    const busy = report('截脉　·　破招')
    now += 1600
    const stale = report('截脉　·　破招')
    report('')
    const interrupt = report('截脉　·　破招')
    now += 4200
    single.noticeTime = 4
    ui.draw(single)
    const repeated = report('截脉　·　破招')
    single.enemies[0].parryWindow = 3
    ui.draw(single, true)
    return { open, both, other, ended, solo, ember, sword, busy, stale, interrupt, repeated, film: [notice.checkVisibility(), seals()] }
  })
  const cue = '破势 · 左键断金'
  assert.deepEqual(result.open, [cue, ['execute-swift']])
  assert.deepEqual(result.both, [cue, ['execute-elder', 'execute-swift']])
  assert.deepEqual(result.other, [cue, ['execute-elder']])
  assert.deepEqual(result.ended, ['', []])
  assert.deepEqual(result.solo, [cue, ['enemyexecute']])
  assert.deepEqual(result.ember, [false, true])
  assert.deepEqual(result.sword, ['剑反破法', '宗师观招 · 见你借来剑破法，已记下还锋时机'])
  assert.deepEqual(result.busy, ['截脉破招', ''])
  assert.deepEqual(result.stale, result.busy)
  assert.deepEqual(result.interrupt, ['截脉破招', '宗师观招 · 见你截脉断招，已记下出刀先后'])
  assert.deepEqual(result.repeated, result.interrupt)
  assert.deepEqual(result.film, [false, []])
})

test('处决印、气血与观招手札在桌面、横持和竖持战斗中各占其位', async () => {
  const collisions: string[] = []
  await page.evaluate(async () => {
    const [{ AudioDirector }, { dialogue }] = await Promise.all([import('/src/sound.ts'), import('/src/beats.ts')])
    new AudioDirector()
    const caption = document.querySelector<HTMLElement>('.voice-caption')!
    const speaker = document.createElement('small')
    speaker.textContent = '守关宗师'
    caption.replaceChildren(speaker, document.createTextNode(dialogue.m_phase1_start))
    caption.hidden = false
    caption.classList.add('on')
  })
  for (const [width, height] of [[1440, 810], [1280, 720], [1024, 576], [844, 390], [667, 375], [390, 844], [360, 640]]) {
    await page.setViewportSize({ width, height })
    for (const stage of [1, 2, 3] as const) {
      const overlaps = await page.evaluate(stage => {
        const { ui, battle } = window.feel, s = battle(stage)
        for (const e of s.enemies) e.parryWindow = 5
        s.notice = '剑反　·　破法'
        s.noticeTime = 75
        ui.draw(s)
        const panels = Array.from(document.querySelectorAll<HTMLElement>(
          '.hud .bar, .execute-seal, .nameplate, #enemyname, #name-elder, #name-swift, .stage-id, .rec-chip, .ai-status, .watcher-whisper, #notice, .voice-caption.on'
        )).filter(el => el.checkVisibility())
        const problems: string[] = []
        for (const [index, el] of panels.entries()) {
          const a = el.getBoundingClientRect()
          if (a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight) problems.push(el.className)
          for (const other of panels.slice(index + 1)) {
            const b = other.getBoundingClientRect()
            if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
              problems.push(`${el.id || el.className} (${a.x}, ${a.y}, ${a.width}×${a.height}) / ${other.id || other.className} (${b.x}, ${b.y}, ${b.width}×${b.height})`)
          }
        }
        return problems
      }, stage)
      collisions.push(...overlaps.map(pair => `${width}×${height} 第 ${stage} 境　${pair}`))
    }
  }
  assert.deepEqual(collisions, [])
})

test('原生 Web Audio 实测配乐动态比、双声部刀鸣、蓄压和脚步，声部结束后逐节点断开', async t => {
  const sound = await page.evaluate(async () => {
    const { AudioDirector } = await import('/src/sound.ts')
    const director = new AudioDirector()
    await Reflect.get(director, 'loadTask')
    director.unlock()
    const ctx: AudioContext = Reflect.get(director, 'ctx')
    await ctx.resume()
    await Promise.all(Reflect.get(director, 'samples').values())
    const s = window.feel.battle(1)
    s.enemies.forEach(e => { e.z = s.player.z + 30 })
    const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
    const confirmation: GainNode = Reflect.get(director, 'confirmation')
    const ratio = async (id: string) => {
      director.update(s, true, true)
      await wait(800)
      const loop = Reflect.get(director, 'loops').get(id)
      const mix = director.evidence().mix
      return loop.gain.gain.value * mix.music / (confirmation.gain.value * mix.effects)
    }
    const explore = await ratio('explore')
    s.enemies[0].z = s.player.z
    const combat = await ratio('combat')
    const stereo = ctx.createChannelSplitter(2)
    const meters = [ctx.createAnalyser(), ctx.createAnalyser()]
    confirmation.connect(stereo)
    meters.forEach((meter, i) => { meter.fftSize = 32768; stereo.connect(meter, i) })

    // Observe the native graph without replacing a source, clock, filter or destination.
    const edges = new Set<AudioNode>(), outputs = new Map<AudioNode, AudioNode>(), created: AudioNode[] = []
    const params = new Map<AudioParam, number[][]>()
    const connect = AudioNode.prototype.connect, disconnect = AudioNode.prototype.disconnect
    const set = AudioParam.prototype.setValueAtTime, ramp = AudioParam.prototype.exponentialRampToValueAtTime
    AudioNode.prototype.connect = function (...args) {
      outputs.set(this, args[0] as AudioNode)
      edges.add(this); created.push(this)
      return Reflect.apply(connect, this, args)
    } as typeof connect
    AudioNode.prototype.disconnect = function (...args) {
      edges.delete(this)
      return Reflect.apply(disconnect, this, args)
    }
    const trace = (original: typeof set) => function(this: AudioParam, value: number, time: number) {
      const history = params.get(this) ?? []
      history.push([value, time])
      params.set(this, history)
      return original.call(this, value, time)
    }
    AudioParam.prototype.setValueAtTime = trace(set)
    AudioParam.prototype.exponentialRampToValueAtTime = trace(ramp)
    const emit = async (type: string, emphasis?: Effect['emphasis'], z = 37) => {
      const i = created.length
      s.effects = [{ type, emphasis, id: ++s.serial, age: 0, life: 39, x: 0, z, owner: '', size: 1, hue: 43, angle: 0 }]
      director.update(s, true, true)
      await wait(0)
      return created.slice(i)
    }
    try {
      const parry = await emit('parry', 'parry')
      const envelope = (source: AudioNode) => params.get((outputs.get(source) as GainNode).gain)!
      const duration = (source: AudioNode) => Math.round((envelope(source).at(-1)![1] - envelope(source)[0][1]) * 1000)
      const tones = parry.filter(node => node instanceof OscillatorNode).map(n => [params.get(n.frequency)!.map(([hz]) => hz), duration(n)])
      const bands = parry.filter(node => node instanceof BiquadFilterNode).map(n => [n.type, params.get(n.frequency)![0][0], duration(n)])
      const samples = parry.filter(n => n instanceof AudioBufferSourceNode).filter(n => n.detune.value !== 0)
      const cents = samples.map(n => n.detune.value), delay = envelope(samples[1])[0][1] - envelope(samples[0])[0][1]
      const pans = parry.filter(node => node instanceof StereoPannerNode).map(n => n.pan.value)
      await wait(130)
      const peak = Math.max(...meters.map(meter => {
        const pcm = new Float32Array(meter.fftSize)
        meter.getFloatTimeDomainData(pcm)
        return pcm.reduce((p, n) => Math.max(p, Math.abs(n)), 0)
      }))
      const intake = []
      for (const [type, emphasis] of [['execute', undefined], ['bladeImpact', 'break'], ['bladeImpact', 'heavy']] as const) {
        const nodes = await emit(type, emphasis)
        const notes = nodes.filter(n => n instanceof OscillatorNode).map(n => params.get(n.frequency)!)
        intake.push([notes[0][0][0], notes[0][1][0], notes[1][0][1] - notes[0][0][1]])
      }
      const snow = await emit('footprint'), stone = await emit('footprint', undefined, -32)
      const grain = (nodes: AudioNode[]) => nodes.filter(n => n instanceof BiquadFilterNode).map(n => params.get(n.frequency)![0][0])
      const deadline = performance.now() + 4000
      while (edges.size && performance.now() < deadline) await wait(40)
      return { explore, combat, tones, bands, cents, delay, pans, peak, peakRatio: combat * confirmation.gain.value / peak,
        intake, snow: grain(snow), stone: grain(stone), heard: director.evidence().sfx,
        leaked: [...edges].map(n => n.constructor.name) }
    } finally {
      AudioNode.prototype.connect = connect
      AudioNode.prototype.disconnect = disconnect
      AudioParam.prototype.setValueAtTime = set
      AudioParam.prototype.exponentialRampToValueAtTime = ramp
      confirmation.disconnect(stereo)
      stereo.disconnect()
      await ctx.close()
    }
  })
  for (const gain of [sound.explore, sound.combat]) assert.ok(gain >= .33 && gain <= .38, String(gain))
  assert.deepEqual(sound.tones, [[[88, 42], 90], [[2340], 420], [[3510], 408]])
  assert.deepEqual(sound.bands, [['bandpass', 2800, 35]])
  assert.equal(sound.cents.length, 2)
  assert.ok(sound.cents[0] < 0 && sound.cents[1] > 0 && sound.pans[0] < 0 && sound.pans[1] > 0)
  assert.equal(Math.round(sound.delay * 1000), 8)
  assert.ok(sound.peak > 0 && sound.peak < 1 && sound.peakRatio >= .33 && sound.peakRatio <= .38, JSON.stringify(sound))
  t.diagnostic(`配乐增益 / 弹反实测立体声峰值 = ${sound.peakRatio.toFixed(3)}`)
  for (const [start, end, gap] of sound.intake) assert.ok(start < end && gap > .02 && gap < .06)
  assert.deepEqual(sound.snow, [1780, 2350])
  assert.deepEqual(sound.stone, [1150])
  assert.ok(sound.heard.includes('parryBell') && sound.heard.includes('parry_clang_heavy'))
  assert.deepEqual(sound.leaked, [])
})
