import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { build } from 'vite'
import { chapterLines, dialogueMix } from '../src/beats.ts'
const url = process.env.PREVIEW_URL || 'http://127.0.0.1:4399',
  installed = await access('/Applications/Google Chrome.app').then(
    () => true,
    () => false
  )
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || (installed ? 'chrome' : undefined),
  args: [
    '--autoplay-policy=no-user-gesture-required',
    ...(process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [])
  ]
})
try {
  const page = await browser.newPage(),
    errors = [],
    requests = [],
    media = await readFile(new URL('./fixtures/cutscene.mp4', import.meta.url))
  const live = await fetch(url + '/assets/presentation.json').then((r) => r.json())
  page.on('response', (r) => {
    if (r.status() === 404) errors.push(r.url())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  const base = { cutscenes: {}, audio: { music: {}, sfx: {}, voice: {} } },
    slots = ['intro', 'brothers', 'draw', 'gate']
  let inventory = base
  const [fixture] = await build({
    configFile: false,
    logLevel: 'silent',
    publicDir: false,
    build: {
      write: false,
      lib: { entry: 'src/cutscenes.ts', formats: ['es'] },
      minify: false
    }
  })
  await page.route('**/__film-module.js', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: fixture.output[0].code })
  )
  await page.route('**/__film-test', (r) => r.fulfill({ contentType: 'text/html', body: '<body></body>' }))
  await page.route('**/assets/presentation.json', (r) => r.fulfill({ json: inventory }))
  await page.route('**/fixture-*.mp4', (r) => {
    requests.push(r.request().url())
    return r.fulfill({
      status: 200,
      contentType: 'video/mp4',
      body: r.request().url().includes('invalid') ? Buffer.from('invalid-decode') : media
    })
  })
  await page.goto(url + '/__film-test')
  await page.evaluate(async () => {
    const m = await import('/__film-module.js')
    await m.presentationReady
    window.events = []
    window.blends = []
    window.film = new m.CutsceneManager(
      (x) => window.events.push(x),
      () => false
    )
    window.probe = () => m.refreshPresentation()
    window.show = (id) => {
      window.ends = 0
      return window.film.play(id, () => {
        window.ends++
        const v = document.querySelector('.pavo-film video')
        window.blends.push(v?.duration - v?.currentTime)
      })
    }
  })
  for (const id of slots) assert.equal(await page.evaluate((id) => window.show(id), id), false)
  assert.equal(requests.length, 0)
  inventory = { ...live, cutscenes: Object.fromEntries(slots.map((id) => [id, '/fixture-' + id + '.mp4'])) }
  await page.evaluate(() => window.probe())
  for (const [i, id] of slots.entries()) {
    assert.equal(await page.evaluate((id) => window.show(id), id), true)
    await page.waitForSelector('.pavo-film:not([hidden]) video')
    if (i % 2) {
      await page.getByRole('button', { name: 'Space 跳过' }).click()
      await page.evaluate(() => window.film.skip())
    }
    await page.waitForFunction(() => !window.film.playing)
    assert.equal(await page.evaluate(() => window.ends), 1)
  }
  const events = await page.evaluate(() => window.events),
    blends = await page.evaluate(() => window.blends)
  assert.deepEqual(events, [true, false, true, false, true, false, true, false])
  for (const i of [0, 2]) assert.ok(Math.abs(blends[i]) < .04, 'Native soundtrack must reach its ending: ' + blends[i])
  inventory = { ...base, cutscenes: { draw: '/fixture-invalid.mp4' } }
  await page.evaluate(() => window.probe())
  await page.evaluate(() => window.show('draw'))
  await page.waitForFunction(() => !window.film.playing)
  assert.equal(await page.evaluate(() => window.ends), 0)
  const paintings = []
  inventory = { ...live, cutscenes: { draw: '/fixture-invalid.mp4' } }
  await page.evaluate(() => window.probe())
  for (const id of slots) {
    await page.evaluate((id) => window.show(id), id)
    await page.waitForSelector('.pavo-film[data-track="painting"] .paint-frame[data-elapsed]')
    await page.waitForFunction(() => document.querySelector('.paint-caption span')?.textContent)
    const moment = await page.evaluate(() => {
      const frame = document.querySelector('.paint-frame'),
        img = frame.querySelector('img')
      return {
        width: img.naturalWidth,
        height: img.naturalHeight,
        speaker: document.querySelector('.paint-caption small').textContent,
        caption: document.querySelector('.paint-caption span').textContent
      }
    })
    assert.equal(moment.width, 1600)
    assert.equal(moment.height, 900)
    if (id === 'brothers')
      await page.waitForFunction(() =>
        document.querySelector('.paint-caption small')?.textContent.includes('陆惊鸿')
      )
    const endSeconds = await (await page.waitForFunction(() =>
      Number(document.querySelector('.pavo-film.dissolve .paint-frame')?.dataset.elapsed))).jsonValue()
    const spoken = chapterLines[id].reduce((sum, line) => sum + live.captions[line].duration, 0)
    const returned = spoken + dialogueMix.release
    assert.ok(endSeconds >= Math.max(8, returned) && endSeconds <= Math.max(10, returned + 1), id + ' ' + endSeconds)
    await page.waitForFunction(() => !window.film.playing)
    assert.equal(await page.evaluate(() => window.ends), 1)
    paintings.push({ slot: id, ...moment, endSeconds, invalidVideoRecovered: id === 'draw' })
  }
  await page.evaluate(() => window.show('intro'))
  await page.waitForSelector('.paint-frame[data-elapsed]')
  await page.getByRole('button', { name: 'Space 跳过' }).click()
  await page.waitForFunction(() => !window.film.playing)
  assert.equal(await page.evaluate(() => window.ends), 1)
  const game = await browser.newPage({ viewport: { width: 960, height: 540 } })
  const names = {
    intro: '01-intro',
    brothers: '02-bridge-brothers',
    draw: '03-draw-blade',
    gate: '04-gate-open'
  }
  const gameSlots = Object.fromEntries(
    Object.entries(names).map(([k, v]) => [k, '/assets/cutscenes/' + v + '.mp4'])
  )
  const transitions = []
  let installedAfterTitle = false
  let titleLoop
  game.on('pageerror', (e) => errors.push(e.message))
  game.on('response', (r) => {
    if (r.status() === 404) errors.push(r.url())
  })
  await game.route('**/assets/presentation.json', (r) =>
    r.fulfill({ json: { ...base, titleLoop, cutscenes: installedAfterTitle ? gameSlots : {} } })
  )
  await game.route('**/assets/cutscenes/*.mp4', (r) => r.fulfill({ contentType: 'video/mp4', body: media }))
  await game.goto(url)
  async function scene(key, skip) {
    const video = game.locator('.pavo-film:not([hidden]) video')
    await video.waitFor({ state: 'visible' })
    assert.equal(new URL(await video.getAttribute('src'), url).pathname, gameSlots[key])
    if (key === 'intro') {
      await game.evaluate(() => window.addEventListener('contextmenu', e => {
        window.filmMenu = [e.isTrusted, e.defaultPrevented, !!e.target.closest('.pavo-film')]
      }, { once: true }))
      await game.mouse.click(480, 270, { button: 'right' })
      assert.deepEqual(await game.evaluate(() => window.filmMenu), [true, true, true])
    }
    if (skip) await game.keyboard.press('Space')
    await game.waitForFunction(() => !window.__ZHANYUAN_DEBUG__.getState().cinematicVideo)
    const s = await game.evaluate(() => window.__ZHANYUAN_DEBUG__.getState())
    const finalPhase = key === 'gate' ? 'victory' : 'battle'
    if (key === 'gate' || key === 'draw')
      await game.waitForFunction((phase) => window.__ZHANYUAN_DEBUG__.getState().phase === phase, finalPhase)
    else assert.equal(s.phase, finalPhase)
    transitions.push({ slot: names[key], stage: s.stage, phase: s.phase, skipped: skip })
  }
  const enter = game.getByRole('button', { name: '点击踏入山门' })
  await enter.waitFor()
  await game.waitForFunction(() => window.__ZHANYUAN_DEBUG__?.getState().ready)
  assert.deepEqual(await game.locator('.title-menu button span').allTextContents(), ['踏入山门', '自由演武', '断刃宗卷', '音画键位'])
  assert.equal(await game.locator('.title-screen video').getAttribute('src'), null)
  assert.ok(await game.locator('.title-distance').evaluate(img => img.complete && img.naturalWidth >= 1280))
  await game.getByRole('button', { name: '自由演武' }).click()
  await game.waitForFunction(() => {
    const s = window.__ZHANYUAN_DEBUG__.getState()
    return s.stage === 3 && s.freeTrial && s.souls.length === 2 && s.phase === 'battle'
  })
  titleLoop = '/assets/cutscenes/00-title-loop.mp4'
  await game.evaluate(() => window.__ZHANYUAN_DEBUG__.reset({ initialState: { phase: 'title' } }))
  await game.waitForFunction(() => {
    const video = document.querySelector('.title-screen.has-loop video')
    return video?.loop && video.muted && !video.paused && video.currentTime > 0
  })
  const titleVideo = await game.locator('.title-screen video').elementHandle()
  installedAfterTitle = true
  await enter.click()
  assert.ok(await titleVideo.evaluate(video => video.paused))
  await scene('intro', true)
  await game.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__,
      s = d.reset({ stage: 2 })
    d.reset({
      stage: 2,
      initialState: { player: { ...s.player, z: 12 }, brothers: { ...s.brothers, intro: false } }
    })
    d.resume()
  })
  await scene('brothers', false)
  await game.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__,
      s = d.reset({ stage: 3 })
    d.reset({ stage: 3, initialState: { bossEntered: false, player: { ...s.player, z: -24 } } })
    d.resume()
  })
  await scene('draw', true)
  await game.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__,
      s = d.reset({ stage: 3 })
    const p = { ...s.player, z: -32, facing: Math.PI },
      master = { ...s.enemies[0], x: p.x, z: p.z - 1.25, hp: 1, mode: 'stun', duration: 100, age: 0 }
    d.reset({
      stage: 3,
      initialState: {
        bossEntered: true,
        bossPhase: 2,
        player: p,
        enemies: [master],
        master,
        bossCycle: 300
      }
    })
    d.resume()
  })
  await game.keyboard.press('j')
  await scene('gate', false)
  await game.close()
  assert.deepEqual(errors, [])
  console.log(
    JSON.stringify({
      slots,
      live,
      fixture: {
        transitions,
        paintings,
        absentRequests: 0,
        played: 4,
        skipped: 2,
        exactlyOnce: true,
        paintSkipTest: true,
        mp4InstalledAfterTitle: installedAfterTitle,
        invalidReturnedToEngine: true,
        blendSeconds: blends.filter((_, i) => i % 2 === 0),
        gameAudioGates: events
      },
      errors
    })
  )
} finally {
  await browser.close()
}
