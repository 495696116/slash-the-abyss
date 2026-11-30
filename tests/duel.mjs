import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { localSoul } from '../shared/rules.mjs'
import { duelist } from './duelist.mjs'

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
  args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : []
})
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
const cdp = await page.context().newCDPSession(page)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
const query = () => page.evaluate(() => window.__ZHANYUAN_DEBUG__.getState())
const load = (state, resume = false) =>
  page.evaluate(
    ([s, live]) => {
      const d = window.__ZHANYUAN_DEBUG__
      d.reset({ stage: s.stage, seed: s.seed, initialState: s })
      d.renderFrame()
      if (live) d.resume()
    },
    [state, resume]
  )
const step = (n, i = {}) => page.evaluate(([n, i]) => window.__ZHANYUAN_DEBUG__.step(n, i), [n, i])
const wait = (f, arg) => page.waitForFunction(f, arg, { timeout: 5000 })
const evidence = {}
try {
  await page.addInitScript(() => {
    const tools = (window.__THREE_DEVTOOLS__ = new EventTarget())
    tools.addEventListener('observe', ({ detail }) => {
      if (detail.isScene && !window.duelScene) window.duelScene = detail
    })
  })
  await page.goto(process.env.PREVIEW_URL || 'http://127.0.0.1:4399/')
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__?.getState().ready)
  const base = await page.evaluate(() => window.__ZHANYUAN_DEBUG__.reset({ seed: 73, stage: 1 }))
  const p = { ...base.player, x: 3, z: 37, facing: Math.PI }
  const foes = base.enemies.slice(0, 2).map((a, i) => ({
    ...a,
    x: 3 + i * 1.65,
    z: 35.5,
    facing: 0,
    mode: 'stun',
    duration: 9000,
    cooldown: 9000
  }))
  const quiet = { ...base, player: p, enemies: foes, effects: [], token: foes[0].id, energy: 100 }
  const foot = (id) => page.evaluate((id) => {
    const [x, y] = window.__ZHANYUAN_DEBUG__.frameSubjects()[id].root
    const rect = document.querySelector('#world').getBoundingClientRect()
    return [rect.left + x * rect.width, rect.top + y * rect.height]
  }, id)
  const mouseHits = []
  for (const [leftX, rightX, z] of [[2.4, 4.3, 35.2], [1.65, 4.4, 36.7], [2.2, 4.55, 35.65]]) {
    const targets = foes.map((e, i) => ({ ...e, x: i ? rightX : leftX, z, hp: 1000, maxHp: 1000 }))
    for (const mode of ['idle', 'light', 'heavy']) {
      const player = { ...p, facing: Math.atan2(leftX - p.x, z - p.z), mode, age: { idle: 0, light: 16, heavy: 31 }[mode],
        combo: 1, duration: { idle: 0, light: 27, heavy: 53 }[mode], lockedTarget: mode === 'idle' ? undefined : targets[0].id }
      await load({ ...quiet, player, enemies: targets }, true)
      await page.mouse.click(...await foot(targets[1].id))
      await page.mouse.move(...await foot(targets[0].id))
      await wait(() => window.__ZHANYUAN_DEBUG__.getState().stats.lightAttackCount === 1)
      const hit = await query()
      assert.equal(hit.player.lockedTarget, targets[1].id, JSON.stringify({ leftX, rightX, mode, actual: hit.player.lockedTarget }))
      await wait((id) => {
        const s = window.__ZHANYUAN_DEBUG__.getState()
        return s.enemies.find(e => e.id === id).struckFrame >= s.frame - s.player.age && s.player.age > 3
      }, targets[1].id)
      mouseHits.push([mode, hit.player.lockedTarget])
    }
  }
  assert.equal(mouseHits.length, 9)
  evidence.aimedHits = mouseHits
  const arena = {
    ...quiet,
    enemies: foes.map(e => ({ ...e, z: 24 })),
    souls: [localSoul('寒霜凝成冰莲'), localSoul('九霄连锁雷霆')]
  }
  await load(arena, true)
  await page.evaluate(() => {
    window.clickTimes = []
    const record = e => {
      if (e.button === 0) window.clickTimes.push(performance.now())
      if (window.clickTimes.length === 10) window.removeEventListener('mouseup', record, true)
    }
    window.addEventListener('mouseup', record, true)
  })
  await page.mouse.click(570, 395, { clickCount: 10 })
  await page.waitForTimeout(1300)
  const burst = await query(), times = await page.evaluate(() => window.clickTimes)
  assert.equal(times.length, 10)
  assert.ok(times[9] - times[0] <= 150)
  assert.ok(burst.stats.lightAttackCount >= 1 && burst.stats.lightAttackCount <= 2)
  assert.equal(burst.player.mode, 'idle')

  const buttons = { q: { q: true }, f: { e: true }, v: { ult: true }, right: { parryPressed: true }, space: { dodge: true } }
  const cancellations = []
  const attacking = (mode, age = 5) => ({
    ...arena, buffer: 'heavy', bufferFrame: 0, inputQueue: [{ key: 'light', frame: 0 }],
    player: { ...p, mode, age, combo: 1, duration: mode === 'light' ? 27 : 53, stop: .10, cooldown: 0 }
  })
  for (const mode of ['light', 'heavy', 'counter', 'recover']) {
    for (const [key, press] of Object.entries(buttons)) {
      const setup = attacking(mode)
      if (key === 'space') setup.player.cooldown = 9
      await load(setup)
      const next = await step(1, press)
      const expected = key === 'right' ? 'guard' : key === 'space' ? 'dodge' : 'cast'
      assert.equal(next.player.mode, expected, mode + '/' + key)
      assert.equal(next.player.stop, 0)
      assert.ok(!['light', 'heavy'].includes(next.buffer))
      assert.ok(!next.inputQueue.some(a => ['light', 'heavy'].includes(a.key)))
      if (['q', 'f', 'v'].includes(key)) assert.ok(next.soulCooldowns[{ q: 0, f: 1, v: 2 }[key]] > 0)
      cancellations.push(mode + '/' + key)
    }
  }
  for (const mode of ['light', 'heavy']) {
    for (const key of ['KeyQ', 'KeyV', 'right']) {
      await load(attacking(mode), true)
      if (key === 'right') {
        await page.mouse.click(570, 395, { button: 'right' })
        await wait(() => window.__ZHANYUAN_DEBUG__.getState().stats.parryAttemptCount === 1)
      } else {
        await page.keyboard.press(key)
        await wait(slot => window.__ZHANYUAN_DEBUG__.getState().soulCooldowns[slot] > 0, key === 'KeyQ' ? 0 : 2)
      }
    }
  }
  await load(attacking('light', 12))
  const moved = await step(1, { z: -1 })
  assert.equal(moved.player.mode, 'idle')
  assert.ok(moved.player.z < p.z)
  assert.equal(moved.buffer, '')
  assert.equal((await step(70)).stats.heavyAttackCount, 0)
  await load(attacking('light', 12), true)
  await page.keyboard.down('KeyW')
  try {
    await wait(z => window.__ZHANYUAN_DEBUG__.getState().player.z < z, p.z)
    const walking = await query()
    assert.equal(walking.player.mode, 'idle')
    assert.equal(walking.buffer, '')
    assert.equal(walking.stats.heavyAttackCount, 0)
  } finally { await page.keyboard.up('KeyW') }

  await load(arena)
  for (let i = 0; i < 10; i++) await step(1, { light: true, aimX: 4, aimZ: 35 })
  const drained = await step(160)
  assert.ok(drained.stats.lightAttackCount >= 1 && drained.stats.lightAttackCount <= 2)
  assert.equal(drained.player.mode, 'idle')
  evidence.cancels = {
    burstMs: times[9] - times[0], swings: burst.stats.lightAttackCount,
    strikesAcrossTenTicks: drained.stats.lightAttackCount, cancellations, moved: moved.player.z - p.z
  }
  const neighbors = foes.map((e, i) => ({ ...e, x: i ? 4.3 : 2.4, z: 35.2 }))
  await load({ ...quiet, enemies: neighbors }, true)
  await page.keyboard.press('Tab')
  await wait((id) => window.__ZHANYUAN_DEBUG__.getState().focusId === id, neighbors[0].id)
  await page.mouse.click(...await foot(neighbors[1].id))
  await wait(() => window.__ZHANYUAN_DEBUG__.getState().stats.lightAttackCount === 1)
  assert.equal((await query()).player.lockedTarget, neighbors[0].id)

  const pointRight = { aimX: 4.3, aimZ: 35.2 }
  await load({ ...quiet, enemies: neighbors, player: { ...p, mode: 'stun', age: 0, duration: 9 } })
  let blocked = await step(1, { heavy: true, ...pointRight })
  assert.equal(blocked.bufferAim.aimX, pointRight.aimX)
  assert.ok(Math.abs(Math.hypot(blocked.bufferAim.aimDX, blocked.bufferAim.aimDZ) - 1) < 1e-9)
  await step(8, { aimX: 2.4, aimZ: 35.2 })
  assert.equal((await query()).player.lockedTarget, neighbors[1].id)
  const aimedReplay = await page.evaluate(() => window.__ZHANYUAN_DEBUG__.exportReplayBundle())
  blocked = await page.evaluate(r => window.__ZHANYUAN_DEBUG__.loadReplayBundle(r), aimedReplay)
  assert.equal(blocked.player.lockedTarget, neighbors[1].id)
  await load({ ...quiet, enemies: neighbors })
  await step(1, { dodge: true, light: true, x: -1, ...pointRight })
  blocked = await step(1, { aimX: 2.4, aimZ: 35.2 })
  assert.equal(blocked.player.mode, 'counter')
  assert.equal(blocked.player.lockedTarget, neighbors[1].id)
  await load({ ...quiet, enemies: foes.map((e, i) => ({ ...e, x: i ? 5 : 3.4, z: i ? 35 : 35.9 })) })
  assert.equal((await step(1, { light: true, aimX: 10, aimZ: 30 })).player.lockedTarget, foes[1].id)
  await load({ ...quiet, player: { ...p, mode: 'stun', age: 0, duration: 5 } })
  await step(1, { light: true, aimX: 9, aimZ: 45 })
  const empty = await step(4, { aimX: 0, aimZ: 25 })
  assert.equal(empty.player.lockedTarget, undefined)
  assert.ok(Math.abs(empty.player.facing - Math.atan2(6, 8)) < 1e-9)
  await load({ ...quiet, player: { ...p, mode: 'stun', age: 0, duration: 5 } })
  await step(1, { light: true, aimDX: 1, aimDZ: 0 })
  const horizon = await step(4)
  assert.equal(horizon.player.lockedTarget, undefined)
  assert.ok(Math.abs(horizon.player.facing - Math.PI / 2) < 1e-9)
  await load(quiet, true)
  await page.mouse.move(644, 352)
  await page.mouse.click(644, 352)
  await wait(() => window.__ZHANYUAN_DEBUG__.getState().stats.lightAttackCount === 1)
  assert.equal((await query()).stats.heavyAttackCount, 0)
  await load(quiet, true)
  await page.mouse.down()
  await wait(() => window.__ZHANYUAN_DEBUG__.getState().stats.heavyAttackCount === 1)
  await page.waitForTimeout(300)
  await page.mouse.up()
  let s = await query()
  assert.deepEqual([s.stats.lightAttackCount, s.stats.heavyAttackCount], [0, 1])
  // Exercise the exact threshold without relying on OS timer precision at the boundary.
  for (const elapsed of [259, 260]) {
    await load(quiet, true)
    await page.evaluate((elapsed) => {
      const c = document.querySelector('#world'),
        clock = performance.now.bind(performance)
      let now = clock()
      Object.defineProperty(performance, 'now', { configurable: true, value: () => now })
      try {
        c.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }))
        now += elapsed
        c.dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true }))
      } finally {
        delete performance.now
      }
    }, elapsed)
    await wait(() => {
      const a = window.__ZHANYUAN_DEBUG__.getState().stats
      return a.lightAttackCount + a.heavyAttackCount === 1
    })
    const stats = (await query()).stats
    assert.equal(stats.heavyAttackCount, elapsed === 260 ? 1 : 0)
  }
  await load(quiet, true)
  await page.mouse.down({ button: 'left' })
  await page.mouse.click(644, 352, { button: 'right' })
  await wait(() => window.__ZHANYUAN_DEBUG__.getState().stats.parryAttemptCount === 1)
  await page.mouse.up({ button: 'left' })
  await load(quiet, true)
  for (let i = 0; i < 12; i++) await page.mouse.click(644, 352, { button: 'right' })
  await wait(() => window.__ZHANYUAN_DEBUG__.getState().stats.parryAttemptCount === 12)
  await page.mouse.down({ button: 'right' })
  await wait(
    () => window.__ZHANYUAN_DEBUG__.getState().player.age > 19 && window.__ZHANYUAN_DEBUG__.getState().guardHeld
  )
  await page.mouse.up({ button: 'right' })
  await wait(() => window.__ZHANYUAN_DEBUG__.getState().player.mode === 'idle')
  await page.keyboard.press('Tab')
  await wait(() => window.__ZHANYUAN_DEBUG__.getState().camera.lockVisible)
  assert.equal((await query()).focusId, foes[0].id)
  await page.mouse.wheel(0, 120)
  await wait((id) => window.__ZHANYUAN_DEBUG__.getState().focusId === id, foes[1].id)
  await page.mouse.click(644, 352, { button: 'middle' })
  await wait(() => !window.__ZHANYUAN_DEBUG__.getState().focusId)
  assert.equal(await page.evaluate(() => !!document.pointerLockElement), false)
  await load(quiet, true)
  await page.mouse.move(1255, 355)
  await wait(() => window.__ZHANYUAN_DEBUG__.getState().camera.yaw > 0.25)
  assert.ok((await query()).camera.yaw <= Math.PI / 10)
  const restingFov = (await query()).camera.fov
  await page.keyboard.down('KeyW')
  await wait(rest => window.__ZHANYUAN_DEBUG__.getState().camera.fov > rest + 3, restingFov)
  await page.keyboard.up('KeyW')
  // Only editable controls retain the browser menu, even while battle inputs are locked.
  await load({ ...quiet, phase: 'interlude', lastVerdict: base.ai })
  const menu = (selector) =>
    page.locator(selector).evaluate((el) => {
      const event = new MouseEvent('contextmenu', { cancelable: true, bubbles: true })
      el.dispatchEvent(event)
      return event.defaultPrevented
    })
  await page.locator('#intent').click({ button: 'right' })
  assert.equal(await menu('#intent'), false)
  assert.equal(await menu('#world'), true)
  await page.evaluate(() => {
    window.duelMenus = []
    window.addEventListener('contextmenu', e => window.duelMenus.push([e.isTrusted, e.defaultPrevented, e.target.id]))
  })
  await page.locator('#intent').click({ button: 'right' })
  assert.deepEqual(await page.evaluate(() => window.duelMenus.at(-1)), [true, false, 'intent'])
  await page.keyboard.press('Escape')
  const boss = await page.evaluate(() => window.__ZHANYUAN_DEBUG__.reset({ stage: 3, seed: 73 }))
  const awakening = { ...boss.enemies[0], mode: 'awaken', age: 18, duration: 84 }
  await load({ ...boss, bossPhase: 2, bossEntered: true, master: awakening, enemies: [awakening] }, true)
  assert.ok(await page.locator('.phase-challenge').isVisible())
  await page.mouse.click(640, 360, { button: 'right' })
  assert.deepEqual(await page.evaluate(() => window.duelMenus.at(-1)), [true, true, 'world'])
  assert.equal((await query()).stats.parryAttemptCount, 0)
  assert.equal(await menu('.phase-challenge'), true)
  await load(quiet, true)
  assert.equal(await menu('#world'), true)
  await page.locator('.techniques [data-hold=light]').click({ button: 'right' })
  await page.waitForTimeout(72)
  assert.equal((await query()).stats.lightAttackCount, 0)
  evidence.mouse = { thresholdMs: [259, 260], rapidRightTaps: 12, heldAndChorded: true, wheelAndTab: true }

  for (const [key, attack] of [
    ['Space', 'mouse'],
    ['Shift', 'KeyJ']
  ]) {
    await load(quiet, true)
    await page.keyboard.press(key)
    await wait(() => window.__ZHANYUAN_DEBUG__.getState().player.mode === 'dodge')
    if (attack === 'mouse') await page.mouse.click(640, 350)
    else await page.keyboard.press(attack)
    await wait(() => window.__ZHANYUAN_DEBUG__.getState().player.mode === 'counter')
  }
  const counters = []
  for (const after of [21, 22]) {
    await load(quiet)
    await step(1, { dodge: true, x: 1 })
    await step(22 + after)
    s = await step(1, { light: true })
    counters.push(s.player.mode)
    if (after === 21) {
      const before = { x: s.player.x, z: s.player.z }
      s = await step(6)
      assert.ok(Math.hypot(s.player.x - before.x, s.player.z - before.z) > 0.7)
      assert.ok(s.enemies.some((e) => e.hp < e.maxHp))
    }
  }
  assert.deepEqual(counters, ['counter', 'light'])
  await load({ ...quiet, buffer: 'heavy', bufferTime: 65 })
  await step(1, { dodge: true, light: true, x: 1 })
  assert.equal((await step(1)).player.mode, 'counter')
  const dodge = async (ticks) => {
    await load({ ...quiet, enemies: [{ ...foes[0], mode: 'windup', age: 35 - (ticks - 5), duration: 36 }] })
    await step(1, { dodge: true, x: 1 })
    return step(ticks)
  }
  s = await dodge(10)
  const echo = s.effects.find((e) => e.type === 'perfectDodge')
  assert.ok(echo && echo.x === p.x && echo.z === p.z && echo.life === 27)
  assert.equal(s.highlight.kind, 'dodge')
  assert.equal(s.player.hp, p.hp)
  assert.equal(
    (await dodge(11)).effects.some((e) => e.type === 'perfectDodge'),
    false
  )
  evidence.dodge = { counterBoundary: counters, perfectWindowTicks: 10, echoLifeTicks: echo.life }
  await load({ ...quiet, energy: 40, enemies: [{ ...foes[0], mode: 'windup', age: 30, duration: 36 }] })
  const breath = await page.evaluate(async () => {
    const d = window.__ZHANYUAN_DEBUG__
    d.step(1, { dodge: true, x: 1 })
    d.resume()
    const start = performance.now(), samples = []
    while (performance.now() - start < 500) {
      await new Promise(resolve => requestAnimationFrame(resolve))
      const s = d.getState()
      if (s.highlight?.kind === 'dodge') samples.push(s.timeScale)
    }
    return { minimum: Math.min(...samples), restored: samples.at(-1), refund: d.getState().energy - 40 }
  })
  assert.ok(Math.abs(breath.minimum - .66) < .002 && breath.restored === 1 && breath.refund >= 16, JSON.stringify(breath))
  evidence.dodge.live = breath

  const readyStrike = { ...foes[0], mode: 'strike', duration: 17, age: 4 }
  await load({ ...quiet, enemies: [readyStrike] })
  s = await step(1, { parryPressed: true })
  assert.equal(s.highlight.kind, 'parry')
  await step(1, { light: true })
  s = await step(15)
  assert.equal(s.highlight.kind, 'execute')
  assert.equal(s.timeScale, 1)
  const replay = await page.evaluate(() => window.__ZHANYUAN_DEBUG__.exportReplayBundle())
  const again = await page.evaluate((r) => window.__ZHANYUAN_DEBUG__.loadReplayBundle(r), replay)
  assert.deepEqual(again.highlight, s.highlight)
  assert.deepEqual(again.enemies, s.enemies)
  for (const stage of [2, 3]) {
    const duel = await page.evaluate((stage) => window.__ZHANYUAN_DEBUG__.reset({ stage }), stage)
    const z = stage === 2 ? 3 : -32,
      x = stage === 2 ? -2 : 1
    const player = { ...duel.player, x, z, facing: Math.PI }
    const defender = {
      ...duel.enemies[0],
      x,
      z: z - 1.3,
      facing: 0,
      duration: 60,
      age: 0,
      mode: stage === 2 ? 'guard' : 'windup',
      feint: stage === 3
    }
    const enemies = [defender, ...duel.enemies.slice(1).map((a) => ({ ...a, hp: 0, mode: 'yield' }))]
    const bout = {
      ...duel,
      player,
      enemies,
      token: defender.id,
      brothers: duel.brothers && { ...duel.brothers, intro: true }
    }
    await load(bout)
    s = await step(10, { light: true })
    assert.ok(s.effects.some((e) => e.type === 'clash'))
    assert.ok(s.enemies[0].posture < defender.posture && s.player.posture < player.posture)
    assert.equal(s.enemies[0].hp, defender.hp)
    await load({
      ...bout,
      bossPhase: 2,
      enemies: [{ ...defender, hp: 1, mode: 'stun', feint: false }, ...enemies.slice(1)]
    })
    s = await step(10, { light: true })
    assert.equal(s.highlight.kind, 'final')
    assert.equal(s.phase, stage === 2 ? 'bridgeYield' : 'ending')
  }
  const closeups = {}
  for (const [kind, enemy] of [['execute', { hp: 500, parryWindow: 60 }], ['final', { hp: 1 }]]) {
    await load({ ...quiet, enemies: [{ ...foes[0], ...enemy }] }, true)
    await page.evaluate(kind => {
      const d = window.__ZHANYUAN_DEBUG__, samples = []
      window.closeup = new Promise(resolve => {
        const deadline = performance.now() + 2500
        let began = 0
        function measure(t) {
          const s = d.getState()
          if (s.highlight?.kind === kind) {
            if (!began) began = t
            samples.push({ ms: t - began, scale: s.timeScale, push: s.camera.highlight })
          }
          if (t > deadline || (began && t - began > 385)) resolve(samples)
          else requestAnimationFrame(measure)
        }
        requestAnimationFrame(measure)
      })
    }, kind)
    await page.keyboard.press('KeyJ')
    const clock = await page.evaluate(() => window.closeup)
    assert.ok(clock.length >= 8, kind + ' closeup missed')
    const minScale = Math.min(...clock.map(n => n.scale)), recovered = clock.at(-1).scale
    assert.ok(minScale <= .24 && recovered === 1 && clock.some(n => n.push > .87), JSON.stringify(clock))
    closeups[kind] = { minScale, recovered }
  }
  evidence.cinema = { ...closeups.final, execute: closeups.execute, fixedStepReplay: true }

  const intents = [
    '寒霜凝成冰莲',
    '九霄连锁雷霆',
    '三道绯红次元剑气波',
    '闪避原地留雷电爆炸残影',
    '把周围怪物吸过来的黑洞重劈',
    '陨石从天砸落'
  ]
  const souls = intents.map(localSoul)
  assert.equal(new Set(souls.map((a) => a.shape)).size, 6)
  for (const soul of souls) {
    await load({ ...quiet, souls: [soul] })
    s = await step(19, { q: true })
    await page.evaluate(() => window.__ZHANYUAN_DEBUG__.renderFrame())
    const visible = await page.evaluate(() =>
      window.duelScene
        .getObjectByName('BladeArts')
        .children.filter((g) => g.visible)
        .map((g) => g.name)
    )
    assert.ok(visible.includes(soul.shape), JSON.stringify(visible))
    if (soul.shape === 'thunder_chain') assert.equal(visible.filter((x) => x === 'arc').length, 2)
    if (soul.shape === 'frost_nova') assert.ok(s.enemies.every((e) => e.frostUntil > s.frame))
    if (soul.shape === 'vortex_pull') {
      const vortex = s.effects.find((e) => e.type === soul.shape)
      assert.ok(Math.hypot(vortex.x - p.x, vortex.z - p.z) > 1)
      assert.ok(Math.hypot(s.enemies[1].x - vortex.x, s.enemies[1].z - vortex.z) < 1.3)
      s = await step(12)
      assert.ok(s.enemies.every((e) => e.hp < e.maxHp))
    }
    if (soul.shape === 'wave_triple') {
      s = await step(18)
      assert.equal(s.effects.find((e) => e.type === soul.shape).hits[foes[0].id], 7)
    }
  }
  evidence.souls = souls.map((a) => a.shape)
  await load(quiet)
  await step(46, { ult: true })
  await page.evaluate(() => window.__ZHANYUAN_DEBUG__.renderFrame())
  assert.equal((await query()).camera.arts.swords, 8)
  const sword = await page.evaluate(() => {
    const mesh = window.duelScene.getObjectByName('sword_judgment').children.find(obj => obj.isInstancedMesh)
    const geo = mesh.geometry
    return { instances: mesh.count, triangles: geo.getAttribute('position').count / 3,
      finishes: new Set(geo.getAttribute('finish').array).size, pbr: mesh.material.isMeshStandardMaterial }
  })
  assert.ok(sword.instances === 8 && sword.triangles > 500 && sword.finishes === 8 && sword.pbr, JSON.stringify(sword))
  evidence.swords = sword

  // Read the rendered pine pixels using an ID pass through the very same camera, depth and film stack.
  await load(quiet)
  const [normal, idPass] = await page.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__,
      canvas = document.querySelector('#world')
    d.setCaptureResolution()
    d.setCameraPreset('overview')
    d.renderFrame()
    const normal = canvas.toDataURL()
    const originals = new Map()
    window.duelScene.traverse((g) => {
      if (g.name !== 'P04') return
      g.traverse((mesh) => {
        if (!mesh.isMesh) return
        for (const m of [].concat(mesh.material)) {
          if (originals.has(m)) continue
          originals.set(m, [m.onBeforeCompile, m.customProgramCacheKey])
          m.onBeforeCompile = (sh) => {
            sh.fragmentShader = sh.fragmentShader.replace(
              '#include <opaque_fragment>',
              'outgoingLight=vec3(2.,0.,1.7);\n#include <opaque_fragment>'
            )
          }
          m.customProgramCacheKey = () => 'duel-test-pine-id'
          m.needsUpdate = true
        }
      })
    })
    d.renderFrame()
    const mask = canvas.toDataURL()
    for (const [m, [compile, key]] of originals) {
      m.onBeforeCompile = compile
      m.customProgramCacheKey = key
      m.needsUpdate = true
    }
    d.setCameraPreset('auto')
    return [normal, mask]
  })
  const raw = (uri) =>
    sharp(Buffer.from(uri.split(',')[1], 'base64'))
      .removeAlpha()
      .raw()
      .toBuffer()
  const [pixels, mask] = await Promise.all([raw(normal), raw(idPass)])
  let pinePixels = 0,
    white = 0
  for (let i = 0; i < mask.length; i += 3) {
    if (mask[i] < 180 || mask[i + 2] < 165 || mask[i + 1] + 85 > mask[i]) continue
    pinePixels++
    if (pixels[i] > 235 && pixels[i + 1] > 235 && pixels[i + 2] > 229) white++
  }
  assert.ok(pinePixels > 1000 && white === 0, JSON.stringify({ pinePixels, white }))
  evidence.pines = { pinePixels, white }

  // Walk behind a real gatepost, then sight through the opening with the normal follow camera.
  const [west, east] = base.terracePillars
  const behindGate = (x) => load({ ...quiet, player: { ...p, x, z: west.z - 2.2 } })
  await behindGate(west.x - .45)
  const postMaterial = await page.evaluate(() => {
    const mesh = window.duelScene.getObjectByName('P02').getObjectByProperty('isMesh', true)
    return [].concat(mesh.material)[0].uuid
  })
  const gateSurface = () => page.evaluate(() => {
    const mesh = window.duelScene.getObjectByName('P02').getObjectByProperty('isMesh', true)
    const m = [].concat(mesh.material)[0]
    return [m.uuid, m.opacity, m.transparent, m.depthWrite]
  })
  const gateOpacity = (opacity) => wait(value => {
    const mesh = window.duelScene.getObjectByName('P02').getObjectByProperty('isMesh', true)
    return [].concat(mesh.material)[0].opacity === value
  }, opacity)
  await gateOpacity(.25)
  assert.deepEqual(await gateSurface(), [postMaterial, .25, true, false])
  await behindGate((west.x + east.x) / 2)
  await gateOpacity(1)
  assert.deepEqual(await gateSurface(), [postMaterial, 1, false, true])
  evidence.gateOcclusion = { behindPost: .25, openPassage: 1, reusedMaterial: true }

  const master = await page.evaluate(() => window.__ZHANYUAN_DEBUG__.reset({ stage: 3, seed: 73 }))
  const finish = {
    ...master,
    phase: 'victory',
    lastVerdict: base.ai,
    history: [base.stats, base.stats, base.stats],
    souls: [souls[0], souls[1]]
  }
  const cycles = []
  await page.addScriptTag({ content: 'window.trialDuelist = ' + duelist.toString() })
  await load(finish)
  for (let n = 0; n <= 6; n++) {
    await page.locator('[data-act=trial]').click()
    await step(916)
    assert.equal((await query()).phase, 'battle')
    const phase = await page.evaluate(() => {
      const d = window.__ZHANYUAN_DEBUG__
      let s = d.getState()
      for (let i = 0; i < 14000 && s.phase === 'battle'; i += 4) {
        const input = window.trialDuelist(s)
        if (
          Math.hypot(s.master.x - s.player.x, s.master.z - s.player.z) < 3.1 &&
          s.energy >= 85 &&
          s.soulCooldowns[2] === 0
        )
          input.ult = true
        s = d.step(4, input)
        if (i % 96 === 0 || input.ult || input.q || input.e) d.renderFrame()
      }
      if (s.phase === 'ending') d.step(575)
      d.renderFrame()
      return d.getState().phase
    })
    assert.equal(phase, 'victory')
    await wait(() => !!window.__ZHANYUAN_DEBUG__.getState().lastVerdict && document.querySelector('.pavo-film').hidden)
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
    await cdp.send('HeapProfiler.collectGarbage')
    const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters')
    const { geometries, textures, programs, arts } = (await query()).camera
    const resources = {
      elements: await page.locator('*').count(),
      nodes,
      jsEventListeners,
      geometries,
      textures,
      programs,
      artSlots: arts.slots
    }
    if (n > 0)
      for (const [resource, total] of Object.entries(resources))
        assert.ok(
          total <= cycles[0][resource],
          'trial ' + n + ' retained ' + resource + ': ' + JSON.stringify(resources)
        )
    cycles.push(resources)
  }
  evidence.restarts = { rounds: 6, before: cycles[0], after: cycles.at(-1) }
  assert.deepEqual(errors, [])
  console.log(JSON.stringify(evidence, null, 2))
} finally {
  await browser.close()
}
