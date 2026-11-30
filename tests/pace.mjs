import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { duelist } from './duelist.mjs'
import { chapterLines } from '../src/beats.ts'

const channel =
  process.env.CHROME_CHANNEL ||
  (await access('/Applications/Google Chrome.app').then(
    () => 'chrome',
    () => undefined
  ))
const browser = await chromium.launch({
  channel,
  headless: true,
  args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : []
})
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
const errors = []
const audio = new Set()
page.on('response', (response) => {
  const pathname = new URL(response.url()).pathname
  if (response.ok() && /^\/assets\/(?:v2\/)?audio\//.test(pathname))
    audio.add(pathname.split('/').pop().split('.')[0])
})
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
    e: 'KeyF',
    drink: 'KeyR',
    ult: 'KeyV'
  }))
    if (i[k]) await page.keyboard.press(v)
}
try {
  await page.addInitScript(() => {
    let intervals = [], previous = 0
    function measure(t) {
      const battle = !document.hidden && document.querySelector('.story.battle') && !document.querySelector('.pavo-film:not([hidden])')
      if (battle && previous) intervals.push(t - previous)
      previous = battle ? t : 0
      requestAnimationFrame(measure)
    }
    window.takeDuelIntervals = () => {
      const finished = intervals
      intervals = []
      previous = 0
      return finished
    }
    requestAnimationFrame(measure)
  })
  await page.goto(process.env.PREVIEW_URL || 'http://127.0.0.1:4399/')
  await page.getByRole('button', { name: '点击踏入山门' }).click()
  const stages = []
  for (const stage of [1, 2, 3]) {
    await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__.getState().phase === 'battle')
    await page.evaluate(() => window.takeDuelIntervals())
    let state = await get(),
      started = performance.now(),
      clock = started,
      reactions = 0
    const seen = new Set(),
      fps = [],
      p95 = []
    while (
      ['battle', 'draw', 'bridgeIntro', 'bridgeYield'].includes(state.phase) &&
      performance.now() - started < 180000
    ) {
      let move = state.phase === 'battle' && !state.cinematicVideo ? duelist(state) : {}
      if (state.stage === 3 && state.phase === 'draw') seen.add('拔拐')
      if (state.phase === 'battle' && (state.bossEntered || state.stage < 3)) {
        const near = state.enemies.some(
          (e) => e.hp > 0 && Math.hypot(e.x - state.player.x, e.z - state.player.z) < 3.1
        )
        if (near && state.energy > 84 && state.soulCooldowns[2] === 0) move = { ...move, ult: true }
      }
      if (stage === 3) seen.add(state.master.mode)
      if (state.frameTime.samples >= 100) {
        fps.push(state.fps)
        p95.push(state.frameTime.p95Ms)
      }
      await keys(move)
      // Sample incoming tells every ~65 ms, just as a person must decide and press a key.
      clock += 65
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
    const intervals = (await page.evaluate(() => window.takeDuelIntervals())).sort((a, b) => a - b)
    assert.ok(intervals.length > 300)
    const result = {
      stage,
      wallSec: +wall.toFixed(2),
      combatSec: stat.clearTimeSec,
      hp: stat.hpRemainingPct,
      decisions: reactions,
      medianFPS: +median(fps).toFixed(2),
      typicalP95ms: +median(p95).toFixed(2),
      measuredFrames: intervals.length,
      battleP95ms: +intervals[Math.ceil(intervals.length * .95) - 1].toFixed(2),
      medianFrameMs: +intervals[Math.floor(intervals.length / 2)].toFixed(2),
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
    await page.getByRole('button', { name: stage === 1 ? '赴断桥之约' : '赴断刃之约' }).click()
  }
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__.getState().phase === 'victory')
  assert.deepEqual(errors, [])
  for (const stage of stages) {
    assert.ok(stage.combatSec > 7)
    assert.ok(stage.medianFPS >= 59.5, JSON.stringify(stage))
  }
  const hardware = await page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2')
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  })
  if (hardware.includes('Apple M5 Pro') && hardware.includes('Metal'))
    for (const stage of stages) assert.ok(stage.battleP95ms <= 17.5, JSON.stringify(stage))
  const required = [
    'bgm_explore',
    'bgm_combat',
    'bgm_boss',
    'wind_snow_loop',
    'm_phase2_roar',
    'b1_yield',
    'b2_yield',
    'abyss_gate_open',
    'bgm_brothers',
    'loot_chime'
  ]
  for (const name of required) assert.ok(audio.has(name), 'Missing playback resource ' + name)
  const { audioPlayback: playback, presentation } = await get()
  for (const [slot, url] of Object.entries(presentation.cutscenes)) {
    assert.ok(playback.cinema.includes(new URL(url, page.url()).pathname), url)
    for (const id of chapterLines[slot]) {
      assert.ok(!playback.voice.includes(id), 'Duplicated scene voice on the transition into the movie: ' + id)
      assert.ok(!playback.cinema.includes('/assets/audio/voice/' + id + '.mp3'), 'External voice during native movie: ' + id)
    }
  }
  if (!presentation.cutscenes.draw) assert.ok(audio.has('m_phase1_start'))
  for (const key of ['explore', 'combat', 'brothers', 'boss']) assert.ok(playback.music.includes(key), key)
  for (const key of ['b1_yield', 'b2_yield', 'm_phase2_roar']) assert.ok(playback.voice.includes(key), key)
  for (const key of ['abyss_gate_open', 'heavy_slash_whoosh', 'hit_flesh_armor', 'parry_clang_heavy'])
    assert.ok(playback.sfx.includes(key), key)
  console.log(JSON.stringify({ hardware, audio: [...audio].sort(), playback, errors }))
  console.log('Victory, normal damage, wall-clock RAF, 0 errors.')
} finally {
  await browser.close()
}
