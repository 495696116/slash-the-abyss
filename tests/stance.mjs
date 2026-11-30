import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { centerX } from '../src/route.ts'

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
  args: process.platform === 'darwin' ? ['--use-angle=metal','--enable-gpu'] : []
})
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } }), errors = []
  page.on('pageerror', e => errors.push(e.message))
  const base = process.env.PREVIEW_URL || 'http://127.0.0.1:4399'
  await page.goto(base)
  await page.getByRole('button', { name: '点击踏入山门' }).click()
  await page.locator('.pavo-film:not([hidden])').waitFor()
  await page.keyboard.press('Space')
  await page.waitForFunction(() => !window.__ZHANYUAN_DEBUG__.getState().cinematicVideo)
  const result = await page.evaluate(portrait => {
    const d = window.__ZHANYUAN_DEBUG__, base = d.reset({ stage: 1 }), result = {}
    let frame = 120
    for (const [key, stride, distance] of [['far',0,10], ['ready',0,6.5], ['walk',.055,10], ['run',.11,10], ['portrait',0,10]]) {
      const player = { ...base.player, mode: 'idle', stride, facing: .55 }
      const foes = base.enemies.map((e,i) => ({ ...e, x: player.x + (i ? 8 + i : 0), z: player.z - distance, mode: 'stun', duration: 900 }))
      const samples = []
      for (let i=0; i<35; i++) {
        d.reset({ stage:1, initialState:{ frame: frame += 3, player, enemies:key === 'portrait' ? base.enemies : foes } })
        d.renderFrame()
        if (i >= 4 && i % 3 === 1) samples.push(d.measureHeroCarry())
      }
      result[key] = samples
    }
    const transitions = []
    for (const [mode, duration, combo] of [['light',27,1], ['light',29,2], ['light',35,3], ['heavy',53,1], ['counter',24,1], ['execute',35,1], ['guard',30,1], ['dodge',28,1], ['stun',16,1]]) {
      const pose = (mode, age, stride) => {
        d.reset({ stage: 1, initialState: {frame: ++frame, player: { ...base.player, mode, age, duration, stride, facing: .55, combo }} })
        d.renderFrame()
      }
      for (const fraction of [.15, .58, .94]) {
        for (let i=0;i<9;i++) pose(mode, Math.round(duration * fraction), 0)
        for (let i=0;i<9;i++) {
          pose('idle', i, mode === 'dodge' ? .11 : 0)
          const g = d.getState().assetDetails.student.grip
          transitions.push({ from: mode, combo, fraction, frame: i, dot: g.axisForearmDot, grip: g.distance })
        }
      }
    }
    for (let i=0;i<12;i++) {
      d.reset({ stage: 1, initialState: {frame: ++frame, player: { ...base.player, ...portrait }} }); d.renderFrame()
    }
    d.setCaptureResolution(); d.setReviewHUD(false); d.setCameraPreset('student'); d.renderFrame()
    return { poses: result, transitions }
  }, {x: centerX(45.5), z: 45.5, facing: -.46})
  if (process.env.STANCE_SHOT) await page.screenshot({ path: process.env.STANCE_SHOT, type:'jpeg', quality:96 })
  if (process.env.STANCE_REPORT) await writeFile(process.env.STANCE_REPORT, JSON.stringify(result))
  for (const transition of result.transitions) assert.ok(transition.dot >= -.1 && transition.grip <= .068, JSON.stringify(transition))
  for (const [mode, samples] of Object.entries(result.poses)) for (const p of samples) {
    assert.ok(p && p.gripDistance <= .068 && Math.abs(p.handUnitMeters - .01) < .001, JSON.stringify(p))
    assert.ok(p.forearmDot >= -.1 && p.blade[0] < -.07 && p.blade[1] < -.08, mode + JSON.stringify(p))
    assert.equal(p.clip, ({ far:'combat_idle', portrait:'combat_idle', ready:'ready_idle', walk:'walk', run:'run' })[mode])
    if (mode === 'walk' || mode === 'run') {
      const supportingBoot = Math.min(...Object.values(p.soles))
      assert.ok(supportingBoot > -.035 && supportingBoot < (mode === 'walk' ? .035 : .065), mode + JSON.stringify(p))
      continue
    }
    assert.ok(p.ankles >= .28 && p.ankles <= .40 && p.head[1] > 1.40, mode + JSON.stringify(p))
    assert.ok(p.leftHand[0]-p.hips[0] > .20 && Math.abs(p.leftHand[2]-p.hips[2]) < .13 &&
      Math.abs(p.leftHand[1]-p.hips[1]) < .15, mode + JSON.stringify(p))
    assert.ok(Object.values(p.soles).every(y => y > -.035 && y < .04), mode + JSON.stringify(p))
    assert.ok(p.blade[2] > (mode === 'ready' ? .80 : .48), mode + JSON.stringify(p))
  }
  const gaitFrames = []
  await page.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__, s = d.reset({stage:1})
    d.reset({stage:1, initialState:{player:{...s.player, facing:Math.PI}}})
    d.setReviewHUD(false); d.setCameraPreset('student'); d.setCaptureResolution()
    for (let i=0;i<12;i++) { d.step(1,{z:-1}); d.renderFrame() }
  })
  for (const phase of [0,.25,.5,.75]) {
    const sample = await page.evaluate(phase => {
      const d = window.__ZHANYUAN_DEBUG__
      for (let i=0;i<120;i++) {
        d.step(1,{z:-1}); d.renderFrame()
        const p=d.measureHeroCarry()
        if (p.clip==='run' && p.phase>=phase && p.phase<phase+.04) return p
      }
    }, phase)
    assert.ok(sample && sample.forearmDot >= -.1 && sample.blade[2] < -.65)
    const bladeDegrees = Math.asin(-sample.blade[1]) * 180 / Math.PI
    assert.ok(bladeDegrees >= 22 && bladeDegrees <= 35, JSON.stringify(sample))
    assert.ok(Math.abs(sample.rightElbow[0] - sample.hips[0]) < .42 &&
      sample.wrist[1] - sample.hips[1] < .10, JSON.stringify(sample))
    gaitFrames.push(sample)
    if (process.env.RUN_SHOT) sample.photo = await sharp(await page.screenshot()).resize(800,450).toBuffer()
  }
  const travel = gaitFrames.map(p=>p.leftHand[2]-p.hips[2])
  assert.ok(Math.max(...travel)-Math.min(...travel)>.17, JSON.stringify(travel))
  if (process.env.RUN_SHOT) await sharp({create:{width:1600,height:900,channels:3,background:'#000'}})
    .composite(gaitFrames.map((p,i)=>({input:p.photo,left:(i%2)*800,top:Math.floor(i/2)*450})))
    .jpeg({quality:95,chromaSubsampling:'4:4:4'}).toFile(process.env.RUN_SHOT)
  console.log('Run phases',gaitFrames.map(p=>p.phase.toFixed(3)), 'free-arm travel',Math.max(...travel)-Math.min(...travel))
  const hand = await page.evaluate(() => window.__ZHANYUAN_DEBUG__.measureHands().student)
  assert.ok(hand.weightedVertices > 30 && hand.nearestHandSurface < .04 && hand.maxHandReach < .24, JSON.stringify(hand))
  assert.deepEqual(errors, [])
  const ranges = values => [Math.min(...values), Math.max(...values)].map(x => +x.toFixed(4))
  console.log(JSON.stringify({ poses: Object.fromEntries(Object.entries(result.poses).map(([mode, rows]) =>
    [mode, { samples: rows.length, ankleMeters: ranges(rows.map(r => r.ankles)), forearmDot: ranges(rows.map(r => r.forearmDot)),
      gripMeters: ranges(rows.map(r => r.gripDistance)), supportingSoleMeters: ranges(rows.map(r => Math.min(...Object.values(r.soles)))) }])),
    transitionMinimumDot: Math.min(...result.transitions.map(p => p.dot)), hand }))
} finally { await browser.close() }
