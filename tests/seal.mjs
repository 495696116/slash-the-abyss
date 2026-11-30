import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { localJudge, localSoul } from '../shared/rules.mjs'

const url = process.env.PREVIEW_URL || 'http://127.0.0.1:4399'
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
  args: [
    '--autoplay-policy=no-user-gesture-required',
    ...(process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [])
  ]
})
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
const evidence = { errors: [], taps: [], cover: [], soloYield: {}, hud: {}, focus: {}, routes: {}, bgm: {} }
page.on('pageerror', (e) => evidence.errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') evidence.errors.push(m.text())
})
const get = () => page.evaluate(() => window.__ZHANYUAN_DEBUG__.getState())
const step = (n, input = {}) =>
  page.evaluate(([n, input]) => window.__ZHANYUAN_DEBUG__.step(n, input), [n, input])
const load = (s, resume = false) =>
  page.evaluate(
    ([s, resume]) => {
      const d = window.__ZHANYUAN_DEBUG__
      d.reset({ stage: s.stage, seed: s.seed, initialState: s })
      d.renderFrame()
      if (resume) d.resume()
    },
    [s, resume]
  )
const wait = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 15000 })
try {
  // Observe HTML media playback through real browser media clocks, including elements mixed into Web Audio.
  await page.addInitScript(() => {
    const loops = new Map(),
      played = new Set()
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      played.add(this)
      return play.call(this)
    }
    const source = AudioContext.prototype.createMediaElementSource
    AudioContext.prototype.createMediaElementSource = function (el) {
      loops.set(el, this)
      return source.call(this, el)
    }
    window.readMedia = () =>
      [...played].map((el) => ({
        path: new URL(el.currentSrc || el.src || location.href).pathname,
        looping: el.loop,
        paused: el.paused,
        muted: el.muted,
        time: el.currentTime,
        mixed: loops.has(el)
      }))
  })
  const cast = await fetch(new URL('/assets/presentation.json', url)).then(r => r.json())
  await page.route('**/assets/presentation.json', r => r.fulfill({ json: { ...cast, cutscenes: {} } }))
  await page.goto(url)
  const enter = page.getByRole('button', { name: '点击踏入山门' })
  await enter.waitFor()
  await enter.click()
  await wait(() => document.querySelector('.paint-caption:not([hidden]) span')?.textContent)
  const paintingMedia = () => page.evaluate(() => window.readMedia().filter((x) => !x.mixed && !x.paused))
  const active = await paintingMedia()
  assert.ok(active.some((x) => x.path.includes('/voice/')) && active.some((x) => x.path.includes('/music/')))
  await page.keyboard.press('KeyM')
  let media = await paintingMedia()
  assert.ok(media.length >= 2 && media.every((x) => x.muted))
  await page.locator('.film-mute').click()
  media = await paintingMedia()
  assert.ok(media.length >= 2 && media.every((x) => !x.muted))
  assert.equal(await page.locator('.film-mute').evaluate((el) => el === document.activeElement), true)
  await page.keyboard.press('Space')
  assert.equal((await get()).cinematicVideo, true)
  media = await paintingMedia()
  assert.ok(media.length >= 2 && media.every((x) => x.muted))
  await page.keyboard.press('Space')
  assert.equal((await get()).cinematicVideo, true)
  assert.ok((await paintingMedia()).every((x) => !x.muted))
  await page.locator('.film-skip').focus()
  await page.keyboard.press('Space')
  await wait(() => !window.__ZHANYUAN_DEBUG__.getState().cinematicVideo)
  evidence.mute = {
    active: active.map((x) => x.path),
    keyboardMuted: true,
    buttonRestored: true,
    muteFocusedSpace: ['muted', 'restored'],
    stayedInFilm: true,
    skipFocusedSpace: true
  }
  const stage = (n) => page.evaluate((n) => window.__ZHANYUAN_DEBUG__.reset({ stage: n, seed: 7104 }), n)
  const base = await stage(1),
    bridge = await stage(2),
    ending = await stage(3)
  const quiet = {
    ...base,
    phase: 'battle',
    effects: [],
    buffer: '',
    token: '',
    guardHeld: false,
    inputQueue: [],
    enemies: base.enemies.map((e) => ({ ...e, mode: 'stun', duration: 99999, age: 0, stop: 0 }))
  }
  await load(quiet, true)
  for (const ms of [0, 8, 16, 25, 50]) {
    const before = (await get()).stats.parryAttemptCount
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('KeyK', { delay: ms })
      await page.waitForTimeout(47)
    }
    const starts = (await get()).stats.parryAttemptCount - before
    assert.equal(starts, 12, ms + 'ms taps')
    evidence.taps.push({ ms, sent: 12, starts })
  }
  await load(quiet)
  assert.equal((await step(1, { parryPressed: true })).player.mode, 'guard')
  assert.equal((await step(14)).player.mode, 'guard')
  let s = await step(1)
  assert.equal(s.player.mode, 'idle')
  assert.equal(s.stats.parryAttemptCount, 1)
  s = await step(50, { parryPressed: true, guard: true })
  assert.equal(s.stats.parryAttemptCount, 2)
  assert.equal(s.player.mode, 'guard')
  assert.equal((await step(1)).player.mode, 'idle')
  evidence.guardWindow = { ticks: 15, heldTicks: 50, starts: 2 }
  evidence.guardWindow.boundaryStrikes = []
  for (const impactTick of [15, 16]) {
    const enemies = bridge.enemies.map((e) =>
      e.kind === 'swift'
        ? { ...e, x: 0, z: 1.85, mode: 'windup', age: 0, duration: impactTick - 5, stop: 0, burst: 0 }
        : { ...e, x: -4, z: -5, mode: 'stun', age: 0, duration: 999, stop: 0 }
    )
    await load({
      ...bridge,
      phase: 'battle',
      player: { ...bridge.player, x: 0, z: 3.2, facing: Math.PI },
      enemies,
      brothers: { ...bridge.brothers, intro: true },
      token: 'swift'
    })
    const hit = await step(impactTick, { parryPressed: true })
    assert.equal(hit.stats.parrySuccessCount, Number(impactTick === 15))
    if (impactTick === 16) assert.ok(hit.player.hp < hit.player.maxHp)
    evidence.guardWindow.boundaryStrikes.push({
      impactTick,
      parries: hit.stats.parrySuccessCount,
      hp: hit.player.hp
    })
  }
  for (const distance of [1.8, 5.6]) {
    const player = {
      ...bridge.player,
      x: 0,
      z: 3.2,
      facing: Math.PI,
      mode: 'idle',
      duration: 0,
      age: 0,
      stop: 0,
      cooldown: 0
    }
    const enemies = bridge.enemies.map((e) =>
      e.kind === 'swift'
        ? { ...e, x: 0, z: 1.85, mode: 'strike', age: 0, duration: 36, burst: 0, stop: 0 }
        : {
            ...e,
            x: -0.32,
            z: player.z - Math.sqrt(distance ** 2 - 0.32 ** 2),
            mode: 'idle',
            age: 0,
            cooldown: 999,
            stop: 0
          }
    )
    await load({
      ...bridge,
      phase: 'battle',
      player,
      enemies,
      brothers: { ...bridge.brothers, intro: true, covers: 0 },
      inputQueue: [],
      buffer: '',
      token: '',
      guardHeld: false
    })
    let rescue, slash, push
    for (let i = 0; i < 92; i++) {
      s = await step(1, { guard: true, ...(i ? {} : { parryPressed: true }) })
      const elder = s.enemies.find((e) => e.kind === 'elder')
      if (!rescue && s.brothers.covers) {
        assert.equal(elder.mode, 'cover')
        assert.ok(s.effects.some((f) => f.type === 'b1_cover'))
        rescue = { frame: s.frame, x: elder.x, z: elder.z }
      }
      if (rescue && s.effects.some((f) => f.type === 'enemySlash' && f.owner === elder.id)) slash = s.frame
      if (slash && Math.hypot(s.player.x - player.x, s.player.z - player.z) > 0.4) {
        push = Math.hypot(s.player.x - player.x, s.player.z - player.z)
        break
      }
    }
    assert.ok(rescue && slash && push, 'rescue at ' + distance + 'm')
    evidence.cover.push({
      distance,
      voice: true,
      cover: rescue.frame,
      bladeFrame: slash,
      playerDisplacement: push
    })
  }
  const kin = {
    ...bridge,
    phase: 'battle',
    brothers: { ...bridge.brothers, intro: true },
    player: { ...bridge.player, x: -0.5, z: 3.1 },
    enemies: bridge.enemies.map((e, i) => ({
      ...e,
      x: i ? 1.2 : -2,
      z: 2,
      dx: i ? 1.2 : -2,
      dz: 2,
      mode: 'stun',
      duration: 10000,
      age: 80
    }))
  }
  for (const kind of ['elder', 'swift']) {
    const enemies = kin.enemies.map((e) => (e.kind === kind ? { ...e, mode: 'yield', hp: 0 } : e))
    await load({ ...kin, enemies })
    const stance = await page.evaluate((kind) => {
      const d = window.__ZHANYUAN_DEBUG__
      d.renderFrame()
      return d.measureBridgeStances()[kind]
    }, kind)
    assert.ok(
      stance.knee < 0.12 && Math.abs(stance.head - 1.05) < 0.19 && stance.otherKnee > stance.knee + 0.1,
      JSON.stringify(stance)
    )
    assert.ok(stance.bladeTip !== null && Math.abs(stance.bladeTip) < 0.095, JSON.stringify(stance))
    evidence.soloYield[kind] = stance
  }
  assert.notEqual(evidence.soloYield.elder.support, evidence.soloYield.swift.support)
  const hudSouls = [localSoul('月下桂花糕'), localSoul('寒霜凝成冰莲')]
  const firstJudge = localJudge({ stage: 1, stats: { ...base.stats, dodgeCount: 9, dodgeLeft: 8 } })
  const nextJudge = localJudge({
    stage: 2,
    stats: { ...bridge.stats, parryAttemptCount: 6, parrySuccessCount: 6 },
    brothers: kin.brothers,
    mind: firstJudge.mind,
    history: [{ ...base.stats, dodgeCount: 9, dodgeLeft: 8 }]
  })
  evidence.labels = {}
  evidence.panels = {}
  evidence.longPanels = {}
  const longLine = (n) => '风从断桥来，你接刀时沉肩，收势尚能照应身后。'.repeat(10).slice(0, n)
  for (const [w, h] of [
    [1024, 576],
    [1280, 720],
    [1440, 900],
    [1920, 1080]
  ]) {
    await page.setViewportSize({ width: w, height: h })
    await load({ ...kin, souls: hudSouls })
    const labels = await page.locator('.techniques .skill-label').evaluateAll((els) =>
      els.map((el) => {
        const box = el.getBoundingClientRect(),
          button = el.closest('button'),
          chip = button.querySelector('kbd'),
          key = chip.getBoundingClientRect()
        return {
          short: el.textContent,
          title: button.title,
          accessible: button.getAttribute('aria-label'),
          left: box.left,
          right: box.right,
          keyLeft: key.left,
          keyRight: key.right,
          keyGap: box.top - key.bottom,
          ringGap: key.top - button.getBoundingClientRect().bottom - 3,
          keyFont: parseFloat(getComputedStyle(chip).fontSize),
          bottom: box.bottom,
          clipped: el.scrollWidth > el.clientWidth
        }
      })
    )
    const gaps = labels.slice(1).map((v, i) => v.left - labels[i].right)
    assert.ok(Math.min(...gaps) >= 6 && labels.every((v) => !v.clipped), JSON.stringify({ w, labels, gaps }))
    const keyGaps = labels.slice(1).map((v, i) => v.keyLeft - labels[i].keyRight)
    assert.ok(Math.min(...keyGaps) >= 6 && labels.every((v) => v.keyGap >= 6 && v.bottom <= h), JSON.stringify({ w, labels, keyGaps }))
    assert.ok(labels.every(v => v.ringGap >= 6 && v.keyFont >= 10.5), JSON.stringify({ w, labels }))
    const forged = labels.slice(4, 6)
    assert.ok(
      forged.every(
        (v, i) => [...v.short].length === 4 && v.title.includes(hudSouls[i].name) && v.accessible === v.title
      )
    )
    evidence.labels[w + 'x' + h] = { gaps, minGap: Math.min(...gaps), minKeyGap: Math.min(...keyGaps, ...labels.map((v) => v.keyGap)), forged }
    for (const [world, verdict] of [
      [base, firstJudge],
      [kin, nextJudge]
    ]) {
      await load({
        ...world,
        phase: 'interlude',
        lastVerdict: verdict,
        ai: verdict,
        pendingSoul: hudSouls[world.stage - 1]
      })
      const panel = await page.locator('.scroll.forge').evaluate((el) => {
        const r = el.getBoundingClientRect(),
          record = el.querySelector('.npc-record')
        const rects = [...record.children].map((e) => e.getBoundingClientRect())
        return {
          scrollX: el.scrollWidth - el.clientWidth,
          scrollY: el.scrollHeight - el.clientHeight,
          withinViewport: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
          badges: [...record.querySelectorAll('dt')].map((x) => x.textContent),
          topSpread: Math.max(...rects.map((x) => x.top)) - Math.min(...rects.map((x) => x.top)),
          memory: [...record.querySelectorAll('.npc-memory span')].map((x) => x.title),
          mind: [...record.querySelectorAll('.npc-mind b')].map((x) => Number(x.textContent)),
          rules: record.querySelector('.npc-tactics').innerText
        }
      })
      assert.deepEqual(
        [panel.scrollX, panel.scrollY, panel.topSpread, panel.withinViewport],
        [0, 0, 0, true],
        JSON.stringify({ w, panel })
      )
      assert.deepEqual(panel.badges, ['记忆留痕 AI NPC', '心境量化', '规则校验生效'])
      assert.deepEqual(panel.mind, [verdict.mind.concern, verdict.mind.approval])
      assert.deepEqual(panel.memory, verdict.mind.memory.slice(-2))
      assert.ok(world.stage === 1 ? panel.rules.includes('雾障收紧') : panel.rules.includes('截你左路'))
      evidence.panels[w + 'x' + h + '/' + world.stage] = panel
      const longVerdict = {
        ...verdict,
        dialogue: longLine(190),
        brothers: world.stage === 2 ? { elder: longLine(118), swift: longLine(118) } : null,
        mind: { ...verdict.mind, memory: verdict.mind.memory.map(() => longLine(100)) }
      }
      await load({
        ...world,
        phase: 'interlude',
        ai: longVerdict,
        lastVerdict: longVerdict,
        pendingSoul: { ...hudSouls[0], inscription: longLine(90) }
      })
      const longPanel = await page.locator('.scroll.forge').evaluate((el) => ({
        scrollX: el.scrollWidth - el.clientWidth,
        scrollY: el.scrollHeight - el.clientHeight,
        actionVisible:
          el.querySelector('[data-act=continue]').getBoundingClientRect().bottom <=
          el.getBoundingClientRect().bottom + 1
      }))
      assert.deepEqual(
        longPanel,
        { scrollX: 0, scrollY: 0, actionVisible: true },
        JSON.stringify({ w, stage: world.stage, longPanel })
      )
      evidence.longPanels[w + 'x' + h + '/' + world.stage] = longPanel
    }
    for (const fallen of ['elder', 'swift']) {
      await load({
        ...kin,
        enemies: kin.enemies.map((e) => (e.kind === fallen ? { ...e, mode: 'yield', hp: 0 } : e))
      })
      const axes = await page.evaluate(() =>
        [...document.querySelectorAll('.brother-hud > div')].map((cell) => {
          const mid = (e) => {
            const b = e.getBoundingClientRect()
            return b.x + b.width / 2
          }
          const axes = [...cell.children].filter((el) => !el.hidden).map((el) => mid(el))
          return {
            cell: mid(cell),
            axes,
            maxDeviation: Math.max(...axes.map((x) => Math.abs(x - mid(cell))))
          }
        })
      )
      assert.ok(
        axes.every((x) => x.maxDeviation <= 1),
        JSON.stringify(axes)
      )
      evidence.hud[w + 'x' + h + '/' + fallen] = axes
    }
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  const verdict = localJudge({ stage: 1, stats: base.stats })
  for (const phase of ['title', 'interlude', 'victory']) {
    await load({ ...base, phase, lastVerdict: verdict, pendingSoul: localSoul('青瓷'), history: [] })
    await page.evaluate(() => document.activeElement?.blur())
    let hidden = 0
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab')
      if (await page.evaluate(() => !!document.activeElement?.closest('.hud'))) hidden++
    }
    assert.equal(hidden, 0)
    const status = await page
      .locator('.hud')
      .evaluate((el) => ({ inert: el.inert, visibility: getComputedStyle(el).visibility }))
    assert.deepEqual(status, { inert: true, visibility: 'hidden' })
    evidence.focus[phase] = { ...status, hidden }
  }
  await load({ ...base, phase: 'interlude', lastVerdict: verdict })
  let requests = 0
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/forge-soul')) requests++
  })
  const intent = page.locator('#intent')
  await intent.fill('月下桂花糕')
  for (const event of [{ isComposing: true }, { keyCode: 229 }])
    await intent.dispatchEvent('keydown', { bubbles: true, key: 'Enter', code: 'Enter', ...event })
  assert.equal(requests, 0)
  assert.equal((await get()).pendingSoul, null)
  await intent.press('Enter')
  await wait(() => !!window.__ZHANYUAN_DEBUG__.getState().pendingSoul)
  assert.equal(requests, 1)
  evidence.ime = { compositionRequests: 0, committedRequests: requests, soul: (await get()).pendingSoul }
  const lateIntent = '远钟入雪'
  await page.route('**/api/forge-soul', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 9300))
    await route.fulfill({
      json: {
        ...localSoul(lateIntent),
        name: '远钟·照雪回环',
        source: 'modelscope',
        provider: 'modelscope-qwen',
        model: 'latency-fixture'
      }
    })
  })
  await intent.fill(lateIntent)
  const delayedStart = performance.now()
  await intent.press('Enter')
  await wait(() => window.__ZHANYUAN_DEBUG__.getState().pendingSoul?.name === '远钟·照雪回环')
  evidence.delayedForge = {
    delayedByMs: 9300,
    adoptedAfterMs: Math.round(performance.now() - delayedStart),
    source: (await get()).pendingSoul.source,
    model: (await get()).pendingSoul.model
  }
  await page.unroute('**/api/forge-soul')
  await load({ ...ending, phase: 'ending', sceneTick: 233, gateOpen: 100 / 170, lastVerdict: verdict })
  const title = () => page.locator('.cinema h2').textContent()
  assert.equal(await title(), '半寸收刀')
  await step(3)
  assert.ok((await get()).gateOpen > 0.6)
  assert.equal(await title(), '镇渊门开')
  evidence.gateTitle = { fraction: (await get()).gateOpen, title: await title() }
  // Move across near/far combat distance using ordinary scene selection; read both elements after each fade.
  const near = {
    ...quiet,
    enemies: quiet.enemies.map((e) => ({ ...e, x: quiet.player.x + 0.5, z: quiet.player.z + 0.5 }))
  }
  const far = {
    ...quiet,
    enemies: quiet.enemies.map((e) => ({ ...e, x: quiet.player.x + 15, z: quiet.player.z + 15 }))
  }
  const tracks = () =>
    page.evaluate(() => window.readMedia().filter((x) => x.mixed && x.looping && x.path.includes('/music/')))
  await load(near)
  await wait(() => window.readMedia().some((x) => x.mixed && !x.paused && x.path.includes('bgm_combat')))
  await load(far)
  await wait(() => window.readMedia().some((x) => x.mixed && x.paused && x.path.includes('bgm_combat')))
  const paused = (await tracks()).find((x) => x.path.includes('bgm_combat')).time
  await page.waitForTimeout(240)
  assert.equal((await tracks()).find((x) => x.path.includes('bgm_combat')).time, paused)
  await load(near)
  await wait(() =>
    window.readMedia().some((x) => x.mixed && !x.paused && x.path.includes('bgm_combat') && x.time > 0)
  )
  await page.waitForTimeout(840)
  const running = await tracks()
  assert.ok(running.filter((x) => !x.paused).length === 1)
  evidence.bgm = { stablePausedSeconds: paused, reactivated: running }
  for (const [one, two, data] of [
    ['forge-soul', 'forge-skill', { intent: '冰莲冻结刀影' }],
    ['master-judge', 'master-review', { stage: 1, stats: base.stats }]
  ]) {
    const results = []
    for (const route of [one, two]) {
      const res = await fetch(url + '/api/' + route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      })
      assert.equal(res.status, 200)
      const body = await res.json()
      results.push(body)
      evidence.routes[route] = { status: res.status, provider: body.provider, source: body.source }
    }
    if (results.every((x) => x.source === 'local')) assert.deepEqual(...results)
    assert.deepEqual(Object.keys(results[0]).sort(), Object.keys(results[1]).sort())
  }
  const rig = (await get()).gateRig
  assert.deepEqual(rig.cloudDepths, [-8, -18, -35])
  assert.equal(rig.crownModel, 'P02')
  assert.deepEqual(rig.snow, { size: 128, linear: true, maximumPixels: 13 })
  for (const material of Object.values(rig.landscapeMaterials))
    assert.ok(
      material.meshes > 0 &&
        material.metalnessMax === 0 &&
        material.roughnessMin >= 0.88 &&
        material.envMapIntensity === 0.22
    )
  evidence.visual = rig
  assert.deepEqual(evidence.errors, [])
  console.log(JSON.stringify(evidence, null, 2))
} finally {
  await browser.close()
}
