import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { duelist } from './duelist.mjs'

const channel =
  process.env.CHROME_CHANNEL ||
  (await access('/Applications/Google Chrome.app').then(
    () => 'chrome',
    () => undefined
  ))
const browser = await chromium.launch({ channel, headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
const get = () => page.evaluate(() => window.__ZHANYUAN_DEBUG__.getState())
const held = new Set()
async function keys(i) {
  const next = new Set(
    [
      i.x < 0 ? 'KeyA' : i.x > 0 ? 'KeyD' : '',
      i.z < 0 ? 'KeyW' : i.z > 0 ? 'KeyS' : '',
      i.guard ? 'KeyK' : ''
    ].filter(Boolean)
  )
  for (const key of held)
    if (!next.has(key)) {
      await page.keyboard.up(key)
      held.delete(key)
    }
  for (const key of next)
    if (!held.has(key)) {
      await page.keyboard.down(key)
      held.add(key)
    }
  for (const [k, v] of Object.entries({
    light: 'KeyJ',
    heavy: 'KeyU',
    dodge: 'Space',
    q: 'KeyQ',
    e: 'KeyE'
  }))
    if (i[k]) await page.keyboard.press(v)
}
try {
  await page.goto(process.env.PREVIEW_URL || 'http://127.0.0.1:4399/')
  await page.getByRole('button', { name: '踏入断界' }).click()
  const stages = []
  for (const stage of [1, 2, 3]) {
    await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__.getState().phase === 'battle')
    let state = await get(),
      started = performance.now(),
      clock = started,
      reactions = 0
    const seen = new Set(),
      fps = [],
      p95 = []
    while (state.phase === 'battle' && performance.now() - started < 100000) {
      const move = duelist(state)
      if (stage === 3) seen.add(state.master.mode)
      if (state.frameTime.samples >= 100) {
        fps.push(state.fps)
        p95.push(state.frameTime.p95Ms)
      }
      await keys(move)
      // Sample incoming tells every ~117 ms, just as a person must decide and press a key.
      clock += 116.7
      await page.waitForTimeout(Math.max(0, clock - performance.now()))
      reactions++
      state = await get()
    }
    const wall = (performance.now() - started) / 1000
    await keys({})
    const stat = state.history[stage - 1]
    assert.ok(
      stat,
      JSON.stringify({ stage, hp: state.player.hp, phase: state.phase, clock: state.stats.clearTimeSec })
    )
    const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)]
    const result = {
      stage,
      wallSec: +wall.toFixed(2),
      combatSec: stat.clearTimeSec,
      hp: stat.hpRemainingPct,
      decisions: reactions,
      medianFPS: +median(fps).toFixed(2),
      typicalP95ms: +median(p95).toFixed(2),
      ...(stage === 3 ? { moves: [...seen] } : {})
    }
    console.log(JSON.stringify(result))
    stages.push(result)
    if (stage === 3) {
      for (const move of ['awaken', 'rushAim', 'rush', 'waveAim', 'wave']) assert.ok(seen.has(move))
      break
    }
    await page.waitForFunction(() => !!window.__ZHANYUAN_DEBUG__.getState().lastVerdict)
    if (stage === 1) await page.getByRole('button', { name: '绯红三叠浪' }).click()
    else {
      await page.getByLabel('将你的破邪执念写入刀中').fill('弹反时让周围邪祟被紫雷依次贯穿')
      await page.getByRole('button', { name: '铸造', exact: true }).click()
    }
    await page.waitForFunction(() => !!window.__ZHANYUAN_DEBUG__.getState().pendingSoul)
    await page.getByRole('button', { name: stage === 1 ? '携魂入雷池' : '赴断刃之约' }).click()
  }
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__.getState().phase === 'victory')
  assert.deepEqual(errors, [])
  for (const [i, [low, high]] of [
    [35, 45],
    [45, 55],
    [50, 70]
  ].entries())
    assert.ok(
      stages[i].combatSec >= low && stages[i].combatSec <= high,
      'normal keyboard run outside target ' + JSON.stringify(stages[i])
    )
  console.log('Victory, normal damage, wall-clock RAF, 0 errors.')
} finally {
  await browser.close()
}
