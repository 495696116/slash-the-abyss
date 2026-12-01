import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright'
import { blankStats, localJudge, localSoul } from '../shared/rules.mjs'
import { sglangOracleTimeout } from '../server/api.mjs'
import type { World } from '../src/types.ts'

let cache: string, upstream: Server, browser: Browser
const processes: ChildProcess[] = []
const secret = 'test-model-token'
const title = '破执问心 · 出关真传'
const sample = { alias: '雪中留刃', clearSec: 115.2, parries: 3, approval: 76, title, souls: ['檐雪·回雪浮舟'] }
const judge = {
  dialogue: '此劫左身闪过刀锋，下回老夫便从左拦。', analysis: '你能在锋尖收手。出关吧。',
  mind: { concern: 60, approval: 88, summary: '记着你左闪后收腕。' },
  law: { arenaShrinkLightning: false, thornsCounterAura: true, primaryEnemy: 'storm_brute' },
  boss: { dashInterceptSide: 'left', feintParryRate: 2, aggressionTempo: 1.1 },
  title: '照胆鸣金'
}
const forge = { ...localSoul('九天玄冰'), name: '九天玄冰', radius: 99 }
let dev: string, production: string, devFile: string

async function startServer(file: string, args: string[] = [], env: NodeJS.ProcessEnv = {}) {
  const child = spawn(process.execPath, ['server/index.mjs', ...args], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', LEADERBOARD_FILE: file,
      MODELSCOPE_API_KEY: '', DASHSCOPE_API_KEY: '', OPENAI_API_KEY: '', ...env },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  processes.push(child)
  let output = ''
  child.stderr.on('data', chunk => { output += chunk })
  const origin = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(output || 'Server startup timed out')), 15000)
    child.once('error', error => { clearTimeout(timer); reject(error) })
    child.once('exit', code => { clearTimeout(timer); reject(new Error(output || 'Server exited ' + code)) })
    child.stdout.on('data', chunk => {
      const url = /http:\/\/127\.0\.0\.1:\d+/.exec(String(chunk))
      if (url) { clearTimeout(timer); resolve(url[0]) }
    })
  })
  return origin
}

before(async () => {
  cache = await mkdtemp(join(tmpdir(), 'zhanyuan-pass-test-'))
  devFile = join(cache, 'dev-board.json')
  upstream = createServer(async (req, res) => {
    let input = ''
    for await (const chunk of req) input += chunk
    const { messages, chat_template_kwargs } = JSON.parse(input)
    const payload = JSON.parse(messages[1].content)
    const content = payload.intent === '退回规则' ? ''
      : JSON.stringify(payload.intent ? forge : judge)
    const model = payload.intent === '只看校验' ? secret : chat_template_kwargs?.enable_thinking === false
      ? 'Qwen/Qwen3-32B-SGLang' : 'Qwen/Qwen3-32B'
    res.end(JSON.stringify({ model, choices: [{ message: { content } }] }))
  })
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve))
  const upstreamURL = 'http://127.0.0.1:' + (upstream.address() as AddressInfo).port + '/v1'
  dev = await startServer(devFile, ['--dev'], { MODELSCOPE_API_KEY: secret, MODELSCOPE_BASE_URL: upstreamURL })
  production = await startServer(join(cache, 'prod-board.json'), [], {
    OPENAI_API_KEY: secret, OPENAI_BASE_URL: upstreamURL, OPENAI_SGLANG: '1', OPENAI_MODEL: 'Qwen/Qwen3-32B'
  })
  browser = await chromium.launch()
})
after(async () => {
  await browser?.close()
  await Promise.all(processes.map(async child => {
    if (child.exitCode !== null || child.signalCode) return
    const exited = once(child, 'exit')
    child.kill()
    await exited
  }))
  upstream?.closeAllConnections()
  if (upstream?.listening) await new Promise<void>(resolve => upstream.close(() => resolve()))
  if (cache) await rm(cache, { recursive: true, force: true })
})

const post = (url: string, body: unknown) => fetch(url, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
})
const entries = async (url: string) => (await (await fetch(url)).json()).entries

test('development and production serve the same leaderboard, ranked and persisted with bounded input', async () => {
  const board = production + '/api/leaderboard'
  assert.equal((await entries(dev + '/api/leaderboard')).length, 3)
  const elders = await entries(board)
  assert.deepEqual(elders.map(row => [row.alias, row.clearSec, row.benchmark]),
    [['初代守关人', 148, true], ['沈重山', 172.4, true], ['陆惊鸿', 196.8, true]])
  for (const invalid of [
    { clearSec: 14.99 }, { clearSec: 3601 }, { clearSec: '120' }, { parries: 100 },
    { approval: -1 }, { title: '<script>' }, { souls: ['<script>'] }, { souls: ['两字'] }, { alias: ['名字'] }
  ]) assert.equal((await post(board, { ...sample, ...invalid })).status, 400)
  assert.equal((await fetch(board, { method: 'PUT' })).status, 405)
  assert.equal((await fetch(board, { method: 'POST', body: '{' })).status, 400)
  assert.equal((await fetch(board, { method: 'POST', body: 'x'.repeat(16001) })).status, 413)
  const first = await post(board, { ...sample, alias: '\u0001<script>雪山归来\u202e', benchmark: true })
  assert.equal(first.status, 200)
  assert.deepEqual((await first.json()).entries[0], { ...sample, alias: '<script>雪山' })
  await post(board, { ...sample, alias: '\u0000 ', approval: 97 })
  assert.deepEqual((await entries(board)).slice(0, 2).map(row => row.alias), ['关门弟子', '<script>雪山'])
  const concurrent = await Promise.all(Array.from({ length: 25 }, (_, i) =>
    post(board, { ...sample, alias: '山门弟子' + i, clearSec: 60 + i, approval: 70 })
  ))
  assert.ok(concurrent.every(response => response.ok))
  assert.deepEqual((await entries(board)).map(row => row.clearSec), [60, 61, 62, 63, 64, 65, 66, 67])
  const file = join(cache, 'prod-board.json')
  const saved = JSON.parse(await readFile(file, 'utf8'))
  assert.deepEqual(saved.map(row => row.clearSec), Array.from({ length: 20 }, (_, i) => 60 + i))
  const reread = await startServer(file)
  assert.deepEqual(await entries(reread + '/api/leaderboard'), await entries(board))
})

test('both oracle routes return measured, validated metadata and identify local fallback', async () => {
  const localEnv = { OPENAI_API_KEY: secret, OPENAI_SGLANG: '1' }
  assert.equal(sglangOracleTimeout(localEnv), 45000)
  assert.equal(sglangOracleTimeout({ ...localEnv, SGLANG_ORACLE_TIMEOUT_MS: '120000' }), 90000)
  assert.equal(sglangOracleTimeout({ ...localEnv, MODELSCOPE_API_KEY: secret }), null)
  const checked = await (await post(dev + '/api/master-judge', { stage: 1, stats: blankStats() })).json()
  assert.equal(checked.boss.feintParryRate, 0.7)
  assert.equal(checked._audit.source, 'modelscope')
  assert.equal(checked._audit.model, 'Qwen/Qwen3-32B')
  assert.equal(checked._audit.ruleClamped, true)
  assert.ok(Number.isFinite(checked._audit.latencyMs) && checked._audit.latencyMs >= 0)
  const cast = await (await post(production + '/api/forge-soul', { intent: '测试本地推理' })).json()
  assert.equal(cast._audit.source, 'sglang')
  assert.equal(cast._audit.model, 'Qwen/Qwen3-32B-SGLang')
  assert.equal(cast._audit.ruleClamped, true)
  assert.equal(cast.radius, 8)
  const redacted = await (await post(dev + '/api/forge-soul', { intent: '只看校验' })).text()
  assert.ok(!redacted.includes(secret))
  const fallback = await (await post(dev + '/api/forge-soul', { intent: '退回规则' })).json()
  assert.equal(fallback._audit.source, 'local')
  assert.equal(fallback._audit.model, 'zhanyuan-semantic-engine')
  assert.ok(Number.isFinite(fallback._audit.latencyMs) && fallback._audit.latencyMs >= 0)
})

async function gamePage(staticHost = false) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  // The browser test drives the shipping game and networking. The Dawn suite
  // exercises WebGL and its film composition separately.
  await page.addInitScript(() => Object.defineProperty(window, 'WebGL2RenderingContext', { value: undefined }))
  if (staticHost) await page.route(dev + '/', async route => {
    const response = await route.fetch()
    await route.fulfill({
      response, body: (await response.text()).replace('content="fullstack"', 'content="static"')
    })
  })
  await page.goto(dev)
  await page.waitForFunction(() => Boolean(window.__ZHANYUAN_DEBUG__))
  return page
}

function noOverflow(page: Page, selector: string) {
  return page.locator(selector).evaluate(el => {
    const box = el.getBoundingClientRect()
    return (
      box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight + 1 && box.right <= innerWidth + 1 &&
      el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1
    )
  })
}

test('victory displays the seal, inscribes once, refreshes Top 5, and uses plain text and a static board', async () => {
  const soul = localSoul('绯红三道剑气')
  const closing = localJudge({ stage: 3 })
  const second = { ...blankStats(), clearTimeSec: 40.1, parrySuccessCount: 2 }
  const first = { ...second, clearTimeSec: 40 }
  const third = { ...second, clearTimeSec: 40.2, parrySuccessCount: 3 }
  const victory: Partial<World> = { phase: 'victory', ai: closing, lastVerdict: closing,
    history: [first, second, third], souls: [soul] }
  const finish = (page: Page, state = victory) => page.evaluate(initialState =>
    window.__ZHANYUAN_DEBUG__.reset({ stage: 3, initialState }), state
  )
  const page = await gamePage()
  try {
    await finish(page)
    const hall = page.locator('.hall-of-passes')
    assert.equal(await hall.locator('.martial-seal').textContent(), '听刃无双 · 破法宗师')
    assert.match(await hall.locator('.pass-stats').innerText(), /120\.3 s.*弹反 7.*出关认可/s)
    assert.equal(await hall.locator('input').inputValue(), '关门弟子')
    await hall.locator('input').fill('<script>')
    await hall.getByRole('button', { name: '铭刻上榜' }).click()
    await hall.getByRole('status').getByText('题名已铭刻 · 山门共榜').waitFor()
    assert.equal(await hall.locator('li:first-child > span').first().textContent(), '<script>')
    assert.equal(await hall.locator('script').count(), 0)
    assert.equal(await hall.getByRole('button', { name: '已铭刻' }).isEnabled(), false)
    for (const alias of ['望海弟子', '观山弟子', '雪夜归人', '溪声听刃']) {
      const response = await post(dev + '/api/leaderboard', { ...sample, alias })
      assert.equal(response.status, 200)
    }
    await finish(page)
    await hall.locator('li').nth(4).waitFor()
    assert.equal(await hall.locator('li').count(), 5)
    for (const [width, height] of [[1280, 720], [667, 375], [360, 640]]) {
      await page.setViewportSize({ width, height })
      const box = await page.locator('article.victory').evaluate(el => ({
        bounds: el.getBoundingClientRect().toJSON(), scroll: [el.scrollWidth, el.scrollHeight],
        size: [el.clientWidth, el.clientHeight]
      }))
      assert.ok(await noOverflow(page, 'article.victory'), width + '×' + height + ' ' + JSON.stringify(box))
      assert.ok(await noOverflow(page, '.story.victory'), width + '×' + height + ' victory sheet')
    }
    // A failed shared request takes the same local path as a static build.
    await page.route('**/api/leaderboard', route => route.abort())
    await finish(page)
    await hall.getByText('本地石碑', { exact: true }).waitFor()
    await hall.locator('input').fill('断网归人')
    await hall.locator('input').press('Enter')
    await hall.locator('li').getByText('断网归人', { exact: true }).waitFor()
  } finally { await page.close() }

  const offline = await gamePage(true)
  try {
    let requested = false
    offline.on('request', request => { if (request.url().endsWith('/api/leaderboard')) requested = true })
    await finish(offline, { ...victory, history: [first, second, third].map(stats =>
      ({ ...stats, parrySuccessCount: 0, dodgeCount: 2 })) })
    assert.equal(await offline.locator('.martial-seal').textContent(), '踏雾惊鸿 · 绝影刀客')
    await offline.locator('#pass-alias').fill('离线弟子')
    await offline.getByRole('button', { name: '铭刻上榜' }).click()
    await offline.getByRole('status').getByText('题名已铭刻 · 本地石碑').waitFor()
    await offline.reload()
    await finish(offline)
    await offline.locator('.hall-of-passes li').getByText('离线弟子', { exact: true }).waitFor()
    const timeAndStyle = (clearTimeSec: number) => ({
      ...victory, history: [first, second, third].map(stats => (
        { ...stats, clearTimeSec, parrySuccessCount: 1, greedyHitTaken: 1 }
      ))
    })
    await finish(offline, timeAndStyle(44.99))
    assert.equal(await offline.locator('.martial-seal').textContent(), '疾电破关 · 斩渊剑首')
    await finish(offline, timeAndStyle(45))
    assert.equal(await offline.locator('.martial-seal').textContent(), title)
    await finish(offline, { ...victory, freeTrial: true })
    assert.equal(await offline.locator('.hall-of-passes').count(), 0)
    assert.equal(requested, false)
  } finally { await offline.close() }
})

test('interlude drawer opens by default, highlights live AI telemetry records, and stays overflow-free', async () => {
  const page = await gamePage()
  try {
    await page.evaluate(() => {
      const game = window.__ZHANYUAN_DEBUG__
      const ai = game.getState().ai
      const stats = { ...game.getState().stats, dodgeLeft: 4, dodgeRight: 1, parrySuccessCount: 3, greedyHitTaken: 2 }
      game.reset({ initialState: { phase: 'interlude', stats, ai } })
    })
    const drawer = page.locator('.ai-audit-drawer')
    const summary = drawer.locator('summary')
    assert.equal(await drawer.getAttribute('open'), '')
    await page.getByRole('button', { name: '铸造', exact: true }).waitFor()
    assert.match(await page.locator('.watcher-records').innerText(), /本劫录招.*左闪 4 \/ 右闪 1 · 弹反 3 · 贪刀 2/)
    assert.match(await page.locator('.ai-effect-banner').innerText(), /AI 推演已改写战局/)
    for (const [width, height] of [[1440, 900], [1280, 720], [667, 375], [360, 640]]) {
      await page.setViewportSize({ width, height })
      assert.ok(await noOverflow(page, '.story.interlude'), width + '×' + height)
    }
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.locator('#intent').fill('九天玄冰锁敌喉')
    await page.getByRole('button', { name: '铸造', exact: true }).click()
    const grid = drawer.locator('.audit-grid')
    await grid.getByText('刀魂六维边界校验通过').waitFor()
    assert.equal(await drawer.getAttribute('open'), '')
    const proof = await grid.innerText()
    assert.match(proof, /ModelScope API-Inference · Qwen\/Qwen3-32B · (?:<1|\d+)\s*ms · 规则层已修正/)
    assert.match(proof, /左闪 4 \/ 右闪 1 · 弹反成功 3 · 贪刀受击 2/)
    assert.match(proof, /入卷心境 · 执念 85 \/ 认可 12/)
    assert.match(proof, /雾障收紧 止 · 反震 启/)
    assert.match(proof, /雷暴霸体狂魔 \(storm_brute\) · 截击 left/)
    await page.locator('#intent').fill('退回规则')
    await page.locator('#intent').press('Enter')
    await grid.getByText(/铸魂 · 本地确定性语义引擎兜底 · (?:<1|\d+)\s*ms/).waitFor()
    await summary.click()
    assert.equal(await drawer.getAttribute('open'), null)
    await summary.click()
    assert.equal(await drawer.getAttribute('open'), '')
  } finally { await page.close() }
})
