import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { createServer as createHttpServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, afterEach, before, beforeEach, test } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import type { UI } from '../src/ui.ts'
import type { World } from '../src/types.ts'
import type { localSoul } from '../shared/rules.mjs'

declare global {
  interface Window {
    fixture: { ui: UI; s: World; soul: typeof localSoul; openForge(stage: 1 | 2): void }
  }
}

let server: ViteDevServer, http: Server, browser: Browser, page: Page, origin: string, cache: string
before(async () => {
  cache = await mkdtemp(path.join(tmpdir(), 'zhanyuan-ui-'))
  server = await createServer({
    cacheDir: cache, logLevel: 'error',
    server: { middlewareMode: true, ws: false, hmr: false, watch: null,
      fs: { allow: [process.cwd(), await realpath('node_modules'), cache] } }
  })
  http = createHttpServer(server.middlewares)
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve))
  origin = 'http://127.0.0.1:' + (http.address() as AddressInfo).port
  browser = await chromium.launch()
})
after(async () => {
  await browser?.close()
  if (http?.listening) await new Promise<void>(resolve => http.close(() => resolve()))
  await server?.close()
  if (cache) await rm(cache, { recursive: true, force: true })
})

// Mount the production UI and stylesheet with a real World, without starting a WebGL render loop.
beforeEach(async () => {
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.route('**/ui-fixture', route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><script type="module" src="/@vite/client"></script><link rel="stylesheet" href="/src/style.css"><main id="app"><div id="interface"></div></main></html>' }))
  await page.goto(new URL('ui-fixture', origin).href)
  await page.evaluate(async () => {
    const [{ UI }, { Combat }, { localSoul, localJudge }] = await Promise.all([
      import('/src/ui.ts'), import('/src/combat.ts'), import('/shared/rules.mjs')
    ])
    let s = new Combat().reset()
    const noop = () => {}
    const ui = new UI({ start: noop, listen: noop, command: noop, mute: noop, muted: () => true,
      replay: noop, camera: noop, hold: noop, forge(intent: string) { s.pendingSoul = localSoul(intent); ui.draw(s) } })
    window.fixture = { ui, s, soul: localSoul, openForge(stage) {
      window.fixture.s = s = new Combat().reset({ stage })
      s.phase = 'interlude'
      s.souls = [localSoul('三道绯红刀气')]
      s.ai = s.lastVerdict = localJudge({ stage, brothers: s.brothers, stats: s.stats })
      ui.draw(s)
    } }
    ui.draw(s)
  })
})
afterEach(async () => { await page?.close() })

test('观招只读增量，轻语 2.6 秒，间隔 4.2 秒，不补报旧动作', async () => {
  const lines = await page.evaluate(() => {
    const { ui, s } = window.fixture, note = document.querySelector<HTMLElement>('.watcher-whisper')!
    let now = 0
    Object.defineProperty(performance, 'now', { value: () => now })
    const sample = (ms: number, delta: Partial<World['stats']> = {}) => {
      now = ms
      Object.assign(s.stats, delta)
      ui.draw(s)
      return note.hidden ? '' : note.textContent
    }
    const observations = [
      sample(0, { dodgeLeft: 1 }), sample(10, { dodgeLeft: 2 }),
      sample(2609, { backHits: 1 }), sample(2610),
      sample(4209, { greedyHitTaken: 1 }), sample(4210),
      sample(4211, { parrySuccessCount: 1, backHits: 2 }),
      sample(8411, { dodgeRight: 2 }), sample(8412, { dodgeRight: 3 }),
      sample(12612, { backHits: 3 }), sample(16812, { greedyHitTaken: 2 })
    ]
    ui.invalidate()
    observations.push(sample(16813), sample(16814, { parrySuccessCount: 2 }))
    return observations
  })
  const left = '宗师观招 · 察你惯向左侧踏隙，殿前将截你左路'
  const parry = '宗师观招 · 听刃辨势，已记下你架刀火候'
  assert.deepEqual(lines, ['', left, left, '', '', '', parry, '', '宗师观招 · 察你惯向右侧踏隙，殿前将截你右路',
    '宗师观招 · 身法绕后取隙，暗记你滑步刀路', '宗师观招 · 见你贪刀忘守，护犊执念微增', '', parry])
})

test('宗师印记辨别回包来源，过场起播、淡出及游戏内过场同时收起 HUD', async () => {
  const status = page.locator('.ai-status')
  assert.equal(await status.textContent(), '● 守关宗师 · 实时观招推演中')
  const labels = await page.evaluate(() => {
    const { s, ui, soul } = window.fixture
    s.lastVerdict = { ...s.ai, provider: 'modelscope-qwen' }
    const read = () => { ui.draw(s); return document.querySelector('.watcher-label')!.textContent }
    const judged = read()
    s.ai = s.lastVerdict
    s.lastVerdict = null
    const nextBattle = read()
    s.ai = { ...s.ai, provider: 'zhanyuan-semantic-engine' }
    s.souls[0] = { ...soul('雷影分身'), provider: 'modelscope-qwen' }
    return [judged, nextBattle, read()]
  })
  assert.deepEqual(labels, Array(3).fill('Qwen3-32B · 宗师观招已连线'))
  const leaks = await page.evaluate(() => {
    const { s, ui } = window.fixture
    const surfaces = '.hud, .ability, .tools, .ai-status, .watcher-whisper, .probe'
    const visible = () => Array.from(document.querySelectorAll(surfaces)).filter(el => el.checkVisibility()).map(el => el.className)
    s.stats.parrySuccessCount++
    ui.draw(s)
    ui.debug = true
    ui.drawProbe(s, { fps: 60, p95Ms: 16 }, {})
    const film = document.createElement('div')
    film.className = 'pavo-film'
    document.body.append(film)
    const start = visible()
    film.classList.add('dissolve')
    const dissolve = visible()
    film.hidden = true
    ui.draw(s, true)
    const playing = visible()
    s.phase = 'draw'
    ui.draw(s, false)
    const scene = visible()
    s.phase = 'battle'
    ui.draw(s, false)
    return [start, dissolve, playing, scene, document.querySelector<HTMLElement>('.watcher-whisper')!.hidden]
  })
  assert.deepEqual(leaks, [[], [], [], [], true])
  assert.ok(await status.isVisible())
})

test('五张刀意笺经过铸造入口，卷轴展示六维引擎值并将铭文与输入按纯文字渲染', async () => {
  await page.evaluate(() => window.fixture.openForge(1))
  const mint = page.locator('.soul-mint'), presets = page.locator('[data-act=preset]')
  assert.match(await page.locator('label[for=intent]').innerText(), /升阶铭刻 Q 键本命刀魂/)
  assert.ok(await mint.isVisible())
  assert.equal(await page.locator('[data-act=continue]').isEnabled(), false)
  assert.deepEqual(await presets.allTextContents(), ['绯红三叠破空浪', '踏影留雷分身斩', '幽冥黑洞聚群魔', '九天玄冰锁敌喉', '大漠天星碎重盾'])
  const shapes = ['三叠刀气', '雷影残身', '玄涡聚敌', '霜阵禁足', '陨火重劈']
  for (const [index, shape] of shapes.entries()) {
    await presets.nth(index).click()
    assert.equal(await mint.locator('dd').nth(1).textContent(), shape)
    assert.equal(await mint.locator('.mint-source').innerText(), '本地语义引擎编译')
  }
  assert.ok(await page.locator('[data-act=continue]').isEnabled())
  const intent = '踏雪 <ink-probe> & "静听"'
  await page.locator('#intent').fill(intent)
  await page.locator('#intent').press('Enter')
  assert.equal(await page.locator('#intent').inputValue(), intent)
  await page.evaluate(() => {
    const { s, ui } = window.fixture
    s.pendingSoul = { ...s.pendingSoul!, name: '玄霜 <ink-probe>', inscription: '雪中 <ink-probe> & 架刀', shape: 'vortex_pull',
      trigger: 'on_parry', hue: 233, secondaryHue: 42, radius: 6.36, pull: 3.7, knockback: .2, provider: 'modelscope-qwen' }
    ui.draw(s)
  })
  assert.equal(await mint.locator('b').textContent(), '玄霜 <ink-probe>')
  assert.equal(await mint.locator('.inscription').textContent(), '雪中 <ink-probe> & 架刀')
  assert.equal(await page.locator('ink-probe').count(), 0)
  assert.deepEqual(await mint.locator('dd').allTextContents(), ['', '玄涡聚敌', '弹反时觉醒', '6.4m', '3.7', '0.2'])
  assert.ok(await mint.getByRole('img', { name: '主魂色 233°，副魂色 42°' }).isVisible())
  assert.equal(await mint.locator('.mint-source').innerText(), 'Qwen3-32B 实时编译')
})

test('实战刀魂光色、扇形冷却、秒数与八成魂力的破阵边界', async () => {
  const states = await page.evaluate(() => {
    const { ui, s, soul } = window.fixture
    s.souls = [soul('红色刀气'), soul('雪中分身')]
    s.souls[1].hue = 213
    const read = (energy: number, q: number, v: number) => {
      s.energy = energy
      s.soulCooldowns = [q, 0, v]
      ui.draw(s)
      const slot = (action: string) => document.querySelector<HTMLElement>(`[data-hold="${action}"]`)!
      return [slot('q').classList.contains('soul-ready'), slot('q').style.getPropertyValue('--cool'),
        slot('q').querySelector<HTMLElement>('.slot-time')!.hidden ? '' : slot('q').querySelector('.slot-time')!.textContent,
        slot('e').style.getPropertyValue('--soul-hue'), slot('ult').classList.contains('array-ready'),
        !slot('ult').querySelector<HTMLElement>('.ult-call')!.hidden]
    }
    return [read(79.99, 265, 0), read(80, 0, 0), read(100, 0, 1)]
  })
  assert.deepEqual(states, [[false, '100%', '4.5s', '213', false, false], [true, '0%', '', '213', true, true],
    [true, '0%', '', '213', false, false]])
})

test('观招印记和手札避开弟子、敌人及两位师兄的血条', async () => {
  for (const [width, height] of [[1440, 810], [1280, 720], [1024, 576], [844, 390], [667, 375], [390, 844], [360, 640]]) {
    await page.setViewportSize({ width, height })
    for (const stage of [1, 2] as const) {
      const collisions = await page.evaluate(stage => {
        window.fixture.openForge(stage)
        const { s, ui } = window.fixture
        s.phase = 'battle'
        ui.draw(s)
        s.stats.dodgeLeft = 2
        ui.draw(s)
        const hits: string[] = []
        for (const note of document.querySelectorAll<HTMLElement>('.ai-status,.watcher-whisper')) {
          const a = note.getBoundingClientRect()
          if (!a.width || a.left < 0 || a.right > innerWidth || (note.tagName === 'ASIDE' && a.width > 280)) hits.push(note.className)
          for (const bar of document.querySelectorAll<HTMLElement>('.hud .bar')) {
            const b = bar.getBoundingClientRect()
            if (b.width && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
              hits.push(note.className + ' / ' + bar.className)
          }
        }
        return hits
      }, stage)
      assert.deepEqual(collisions, [], `${width}×${height} 第 ${stage} 境: ${collisions.join(', ')}`)
    }
  }
})

test('古道与断桥卷轴在桌面、短横屏与竖屏一屏内可读，无嵌套滚动或越界', async () => {
  for (const [width, height, long] of [[1280, 720, true], [1024, 576, true], [844, 390, false], [667, 375, false],
    [390, 844, false], [360, 640, false]] as const) {
    await page.setViewportSize({ width, height })
    for (const stage of [1, 2] as const) {
      await page.evaluate(({ stage, long }) => {
        window.fixture.openForge(stage)
        const { s, soul, ui } = window.fixture
        s.pendingSoul = soul('第三次出刀时在寒潭聚拢四周群敌')
        if (long) {
          const prose = '寒松断桥霜满刃。'.repeat(28)
          s.lastVerdict!.dialogue = prose.slice(0, 190)
          if (s.lastVerdict!.brothers) s.lastVerdict!.brothers = { elder: prose.slice(0, 118), swift: prose.slice(0, 118) }
          s.ai.mind.memory = [prose.slice(0, 100), prose.slice(0, 100)]
          s.pendingSoul.inscription = prose.slice(0, 90)
        }
        ui.draw(s)
      }, { stage, long })
      const bad = await page.locator('.interlude').evaluate(panel => {
        const problems: string[] = []
        for (const el of [panel, ...panel.querySelectorAll<HTMLElement>('article, article *')]) {
          if (!(el instanceof HTMLElement) || el instanceof HTMLInputElement) continue
          const r = el.getBoundingClientRect()
          if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1 ||
              el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
            problems.push(`${el.className || el.tagName} (${el.textContent?.slice(0, 10)}) ${el.scrollWidth}×${el.scrollHeight} / ${el.clientWidth}×${el.clientHeight}`)
        }
        return problems
      })
      assert.deepEqual(bad, [], `${width}×${height} 第 ${stage} 境: ${bad.join(', ')}`)
      if (stage === 2) assert.match(await page.locator('label[for=intent]').innerText(), /铭刻 F 键第二刀魂/)
    }
  }
})
