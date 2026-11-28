import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile, access } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { duelist } from './duelist.mjs'
import { verifyMechanics } from './mechanics.mjs'

const url = process.env.PREVIEW_URL || 'http://127.0.0.1:4399'
const destination =
  process.env.REVIEW_DIR ||
  '/Users/qiaoran/Workspace/Personal/魔搭AI造游戏大赛/03-提交物料/v1.1-review-640w'
const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url))
const channel =
  process.env.CHROME_CHANNEL ||
  (await access('/Applications/Google Chrome.app').then(
    () => 'chrome',
    () => undefined
  ))
const browser = await chromium.launch({ channel, headless: true })
const errors = [],
  outside = [],
  photos = [],
  oracles = []
await mkdir(destination, { recursive: true })
await mkdir(fixtures, { recursive: true })
const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1
})
const page = await context.newPage()
function track(p) {
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (req) => {
    if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== new URL(url).origin)
      outside.push(req.url())
  })
  p.on('response', (r) => {
    if (/\/api\/(master-judge|forge-soul)$/.test(r.url()) && r.request().method() === 'POST')
      oracles.push(r.status())
  })
}
track(page)
await page.addInitScript({ content: 'window.reviewDuelist=' + duelist.toString() })
const paused = () => page.evaluate(() => window.__ZHANYUAN_DEBUG__.step(0))
const get = () => page.evaluate(() => window.__ZHANYUAN_DEBUG__.getState())
const grid = () => page.evaluate(() => window.__ZHANYUAN_DEBUG__.scanWalkableGrid())
const positionDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
async function shot(name, camera, hud = true) {
  await page.evaluate(
    ([id, visible]) => {
      const d = window.__ZHANYUAN_DEBUG__
      d.setReviewHUD(visible)
      d.setCameraPreset(id)
      d.renderFrame()
    },
    [camera, hud]
  )
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  )
  const raw = await page.screenshot({ type: 'png' }),
    preview = await sharp(raw).resize({ width: 640 }).jpeg({ quality: 88, mozjpeg: true }).toBuffer()
  const meta = await sharp(preview).metadata()
  assert.equal(meta.width, 640)
  const stats = await sharp(preview).stats()
  assert.ok(stats.entropy > 4.0, 'image has visible structure: ' + name)
  await writeFile(path.join(destination, name + '.jpg'), preview)
  photos.push({ name, camera, bytes: preview.length, entropy: +stats.entropy.toFixed(2) })
  await page.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__
    d.setReviewHUD(true)
    d.setCameraPreset('auto')
  })
}
async function fight(stage, until = 'clear') {
  const result = await page.evaluate(
    ({ stage, until }) => {
      const d = window.__ZHANYUAN_DEBUG__
      let s = d.getState()
      for (let f = 0; f < 6500 && s.phase === 'battle' && s.stage === stage; f++) {
        let i
        if (s.stageTick % 7 === 0) {
          i = window.reviewDuelist(s)
          window.reviewHeld = { x: i.x, z: i.z, guard: i.guard }
        } else i = window.reviewHeld || {}
        s = d.step(1, i)
        if (until === 'field' && s.stageTick >= 93)
          return { phase: s.phase, mark: true, tick: s.stageTick }
        if (
          until === 'slash' &&
          ((s.player.mode === 'heavy' && s.player.age >= 31 && s.player.age < 34) ||
            (s.player.mode === 'execute' && s.player.age >= 19 && s.player.age < 21))
        )
          return { phase: s.phase, mark: true, tick: s.stageTick }
        if (until === 'awaken' && s.bossPhase === 2 && s.master.mode === 'awaken')
          return { phase: s.phase, mark: true, tick: s.stageTick, hp: s.master.hp, max: s.master.maxHp }
        if (until === 'wave' && s.swordWaves.some((w) => w.age >= 3))
          return { phase: s.phase, mark: true, tick: s.stageTick, rushes: s.bossRush }
        if (
          until === 'soul' &&
          s.effects.some((e) => e.type === 'wave_triple' && e.age >= 18 && e.age < 22)
        )
          return { phase: s.phase, mark: true, tick: s.stageTick }
      }
      return {
        stage: s.stage,
        phase: s.phase,
        hp: s.player.hp,
        stats: s.stats,
        enemy: s.enemies.map((e) => [e.kind, e.hp, e.mode]),
        tick: s.stageTick
      }
    },
    { stage, until }
  )
  assert.notEqual(result.phase, 'defeat', 'input-only fighter fell: ' + JSON.stringify(result))
  if (until !== 'clear') assert.ok(result.mark, 'missed ' + until + ': ' + JSON.stringify(result))
  else
    assert.ok(
      ['interlude', 'ending'].includes(result.phase),
      'stage did not clear: ' + JSON.stringify(result)
    )
  return result
}
function simulationOnly(s) {
  const { fps, frameTime, assets, renderer, aiState, assetDetails, ...world } = s
  return world
}
try {
  await page.goto(url)
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__?.getState().renderer)
  assert.equal((await get()).renderer, 'WebGL2')
  const ids = await fetch(url + '/api/assets').then((r) => r.json())
  if (ids.length)
    await page.waitForFunction(
      (ids) => ids.every((id) => window.__ZHANYUAN_DEBUG__.getState().assets[id] === 'glb'),
      ids,
      { timeout: 30000 }
    )
  const gpu = await page.evaluate(() => {
    const gl = document.getElementById('world').getContext('webgl2'),
      ext = gl.getExtension('WEBGL_debug_renderer_info')
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
  })
  const startup = await page.evaluate(() =>
    Object.fromEntries(
      performance
        .getEntriesByType('mark')
        .filter((e) => e.name.startsWith('zhanyuan:'))
        .map((e) => [e.name, Math.round(e.startTime)])
    )
  )
  await shot('00-开场首页', 'auto')
  assert.equal((await get()).assetDetails.student.socket, 'Spine')
  await page.getByRole('button', { name: '查阅招式谱' }).click()
  assert.equal(await page.locator('dialog').isVisible(), true)
  await page.getByRole('button', { name: '返回关内' }).click()
  await page.getByRole('button', { name: '踏入断界' }).click()
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__.getState().phase === 'battle')
  await page.keyboard.press('F3')
  assert.equal(await page.locator('.probe').isVisible(), true)
  await page.keyboard.press('F3')
  const initialPlayer = (await get()).player
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(260)
  await page.keyboard.up('KeyW')
  assert.ok(positionDistance((await get()).player, initialPlayer) > 0.15, 'W moves the real player')
  await page.mouse.move(640, 405)
  await page.mouse.down({ button: 'left' })
  await page.waitForTimeout(360)
  await page.mouse.up({ button: 'left' })
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__.getState().stats.heavyAttackCount > 0)
  await page.keyboard.press('Space')
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__.getState().stats.dodgeCount > 0)
  await page.mouse.down({ button: 'right' })
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__.getState().stats.parryAttemptCount > 0)
  await page.mouse.up({ button: 'right' })
  await page.waitForTimeout(2500)
  const timing = (await get()).frameTime
  if (!/swiftshader/i.test(gpu)) {
    assert.ok(timing.fps >= 57 && timing.medianMs < 17.7 && timing.p95Ms < 22, JSON.stringify(timing))
  }
  const rigs = (await get()).assetDetails
  if (ids.includes('C02-run')) {
    assert.equal(rigs.master.joints, 24)
    assert.equal(rigs.master.weapon, 'W02')
    assert.equal(rigs.master.hand, 'RightHand')
    assert.ok(rigs.master.trimmedTriangles > 100)
    assert.deepEqual(rigs.master.clips.sort(), ['idle', 'run', 'walk'])
    assert.equal(rigs.student.joints, 24)
    assert.equal(rigs.student.weapon, 'W01')
    assert.ok(
      Object.entries(rigs).some(
        ([id, r]) =>
          id.startsWith('shade-') &&
          r.articulation.elbows.every((n) => n >= 55) &&
          r.articulation.knees.some((n) => n > 25)
      ),
      'a prowling skinned enemy bends both elbows and its knees'
    )
  }
  const canvas = await page.locator('#world').screenshot(),
    { data, info } = await sharp(canvas).raw().removeAlpha().toBuffer({ resolveWithObject: true })
  let dark = 0,
    white = 0,
    mean = 0
  for (let i = 0; i < data.length; i += 3) {
    const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
    mean += lum
    if (lum < 8) dark++
    if (lum > 246) white++
  }
  const pixels = info.width * info.height
  assert.ok(mean / pixels > 18 && mean / pixels < 205)
  assert.ok(dark / pixels < 0.65 && white / pixels < 0.05)
  const mechanics = await verifyMechanics(page)
  await page.evaluate(() =>
    window.__ZHANYUAN_DEBUG__.reset({
      seed: 38971,
      stage: 1,
      initialState: { phase: 'title', enemies: [], frame: 0 }
    })
  )
  await page.getByRole('button', { name: '踏入断界' }).click()
  await paused()
  const scans = [await grid()]
  assert.equal(scans[0].stuckPoints, 0)
  await fight(1, 'field')
  await shot('01-苍蓝暴雨断界台', 'auto', false)
  await fight(1, 'slash')
  await shot('02-试锋出刀', 'student', false)
  const cutPose = (await get()).assetDetails.student
  if (ids.includes('C01')) {
    assert.equal(cutPose.articulation.spine.filter((n) => n > 0).length, 3)
    assert.ok(cutPose.articulation.knees.some((n) => n > 20))
  }
  const first = await fight(1)
  await page.waitForFunction(() => !!window.__ZHANYUAN_DEBUG__.getState().lastVerdict)
  await page.getByRole('button', { name: '绯红三叠浪' }).click()
  await page.waitForFunction(
    () => window.__ZHANYUAN_DEBUG__.getState().pendingSoul?.shape === 'wave_triple'
  )
  await shot('03-师父评刀与铸魂', 'master')
  await page.getByRole('button', { name: '携魂入雷池' }).click()
  assert.equal((await get()).stage, 2)
  await fight(2, 'soul')
  await shot('04-紫电雷池与觉醒', 'combat')
  scans.push(await grid())
  assert.equal(scans.at(-1).stuckPoints, 0)
  const second = await fight(2)
  await page.waitForFunction(() => !!window.__ZHANYUAN_DEBUG__.getState().lastVerdict)
  await page.getByLabel('将你的破邪执念写入刀中').fill('弹反时让周围邪祟被紫雷依次贯穿')
  await page.getByRole('button', { name: '铸造', exact: true }).click()
  await page.waitForFunction(() => !!window.__ZHANYUAN_DEBUG__.getState().pendingSoul)
  await page.getByRole('button', { name: '赴断刃之约' }).click()
  assert.equal((await get()).phase, 'draw')
  await page.evaluate(() => window.__ZHANYUAN_DEBUG__.step(103))
  await shot('05-拔拐出刃', 'duel')
  if (ids.includes('W03')) assert.equal((await get()).assetDetails.master.weapon, 'W03')
  await page.evaluate(() => window.__ZHANYUAN_DEBUG__.step(37))
  assert.equal((await get()).phase, 'battle')
  const awakening = await fight(3, 'awaken')
  assert.equal(awakening.hp, awakening.max / 2)
  const triplet = await fight(3, 'wave')
  assert.equal(triplet.rushes, 3)
  scans.push(await grid())
  assert.equal(scans.at(-1).stuckPoints, 0)
  const third = await fight(3)
  for (const [result, low, high] of [
    [first, 35, 45],
    [second, 45, 55],
    [third, 50, 70]
  ])
    assert.ok(
      result.stats.clearTimeSec >= low && result.stats.clearTimeSec <= high,
      JSON.stringify(result)
    )
  await page.evaluate(() => window.__ZHANYUAN_DEBUG__.step(202))
  await page.waitForFunction(
    () =>
      window.__ZHANYUAN_DEBUG__.getState().phase === 'victory' &&
      !!window.__ZHANYUAN_DEBUG__.getState().lastVerdict
  )
  await shot('06-镇渊门开与出关诏书', 'gate')
  const final = await get(),
    bundle = await page.evaluate(() => window.__ZHANYUAN_DEBUG__.exportReplayBundle())
  assert.equal(final.history.length, 3)
  assert.equal(final.souls.length, 2)
  assert.equal(final.ai.mind.memory.length, 3)
  assert.equal(final.gateOpen, 1)
  assert.equal(final.master.hp, 0)
  assert.match(final.ai.title, /^[\u3400-\u9fff]{4}$/u)
  const replayFile = path.join(fixtures, 'sample-replay.json')
  await writeFile(replayFile, JSON.stringify(bundle) + '\n')
  const restored = await page.evaluate(
    (b) => window.__ZHANYUAN_DEBUG__.loadReplayBundle(b),
    JSON.parse(await readFile(replayFile, 'utf8'))
  )
  assert.deepEqual(simulationOnly(restored), simulationOnly(final), 'entire deterministic final world')
  assert.equal(oracles.filter((s) => s === 200).length, 5)
  await page.getByRole('button', { name: '自由试炼' }).click()
  assert.equal((await get()).freeTrial, true)
  await page.evaluate((b) => window.__ZHANYUAN_DEBUG__.loadReplayBundle(b), bundle)
  await page.getByRole('button', { name: '重走三劫' }).click()
  assert.equal((await get()).stage, 1)
  const fallback = await context.newPage()
  track(fallback)
  await fallback.route('**/api/assets', (route) => route.fulfill({ json: [] }))
  await fallback.goto(url)
  await fallback.waitForFunction(() => window.__ZHANYUAN_DEBUG__?.getState().renderer)
  assert.ok(
    Object.values(await fallback.evaluate(() => window.__ZHANYUAN_DEBUG__.getState().assets)).every(
      (v) => v === 'procedural'
    )
  )
  await fallback.getByRole('button', { name: '踏入断界' }).click()
  assert.equal(await fallback.evaluate(() => window.__ZHANYUAN_DEBUG__.getState().renderer), 'WebGL2')
  await fallback.close()
  const staticPage = await context.newPage()
  track(staticPage)
  await staticPage.setViewportSize({ width: 390, height: 844 })
  let staticApiRequests = 0
  await staticPage.route('**/api/**', (r) => {
    staticApiRequests++
    return r.abort()
  })
  await staticPage.route(url + '/', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      body: (await response.text()).replace('content="fullstack"', 'content="static"')
    })
  })
  await staticPage.goto(url)
  await staticPage.getByRole('button', { name: '踏入断界' }).click()
  await staticPage.evaluate(() =>
    window.__ZHANYUAN_DEBUG__.reset({ seed: 44, initialState: { phase: 'interlude' } })
  )
  await staticPage.getByRole('button', { name: '黑洞重劈' }).click()
  await staticPage.waitForFunction(
    () => window.__ZHANYUAN_DEBUG__.getState().pendingSoul?.shape === 'vortex_pull'
  )
  assert.equal(
    await staticPage.evaluate(() => window.__ZHANYUAN_DEBUG__.getState().lastVerdict.source),
    'local'
  )
  await staticPage.getByRole('button', { name: '携魂入雷池' }).click()
  assert.equal(await staticPage.evaluate(() => window.__ZHANYUAN_DEBUG__.getState().stage), 2)
  assert.equal(staticApiRequests, 0)
  await staticPage.close()
  const software = await chromium.launch({
    channel,
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  })
  let softwareGpu
  try {
    const smoke = await software.newPage({ viewport: { width: 640, height: 360 } })
    track(smoke)
    await smoke.goto(url)
    await smoke.waitForFunction(() => window.__ZHANYUAN_DEBUG__?.getState().renderer)
    softwareGpu = await smoke.evaluate(() => {
      const d = window.__ZHANYUAN_DEBUG__
      d.reset({ stage: 1 })
      d.step(12, { light: true })
      d.renderFrame()
      const gl = document.getElementById('world').getContext('webgl2'),
        ext = gl.getExtension('WEBGL_debug_renderer_info')
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
    })
    assert.ok((await sharp(await smoke.locator('#world').screenshot()).stats()).entropy > 4)
  } finally {
    await software.close()
  }
  assert.deepEqual(errors, [], 'browser console and page errors')
  assert.deepEqual(outside, [], 'external page requests')
  console.log(
    JSON.stringify(
      {
        gpu,
        softwareGpu,
        startup,
        assets: ids.length,
        timing,
        rigs,
        mechanics,
        pixels: {
          mean: +(mean / pixels).toFixed(2),
          blackPct: +((dark / pixels) * 100).toFixed(3),
          whitePct: +((white / pixels) * 100).toFixed(3)
        },
        scans,
        stages: [first, second, third],
        awakening,
        triplet,
        cutPose,
        title: final.ai.title,
        souls: final.souls.map((s) => s.name),
        oracleSources: bundle.actions
          .filter((a) => a.input.verdict || a.input.soul)
          .map((a) => (a.input.verdict || a.input.soul).source),
        frames: final.frame,
        segments: bundle.actions.length,
        photos,
        consoleErrors: errors.length,
        externalRequests: outside.length
      },
      null,
      2
    )
  )
} finally {
  await browser.close()
}
