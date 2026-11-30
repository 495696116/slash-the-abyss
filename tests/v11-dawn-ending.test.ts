import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import type * as Three from 'three'
import type { Figure } from '../src/figures.ts'
import type { View } from '../src/view.ts'
import type { Input, Replay } from '../src/types.ts'
import { localJudge, localSoul } from '../shared/rules.mjs'
import { duelist } from './duelist.mjs'

let vite: ViteDevServer, browser: Browser, page: Page, cache: string
const errors: string[] = []
const output = process.env.DAWN_AUDIT_DIR
let lastFight: Replay, finalInput: Input
before(async () => {
  cache = await mkdtemp(join(tmpdir(), 'zhanyuan-dawn-'))
  vite = await createServer({
    cacheDir: cache, logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null },
    plugins: [{
      name: 'dawn-fixture',
      resolveId(id) { if (id === '/dawn-fixture.js') return id },
      load(id) {
        if (id === '/dawn-fixture.js') return 'export * as T from "three";export {View} from "/src/view.ts";' +
          'export {Figure} from "/src/figures.ts";export {groundY} from "/src/route.ts";'
      }
    }]
  })
  const http = vite.httpServer!
  await new Promise<void>((resolve, reject) => http.once('error', reject).listen(0, '127.0.0.1', resolve))
  // Record ordinary inputs through all three trials. Stop the replay one tick
  // before the master yields, with the student's actual finishing blade drawn.
  const { Combat } = await vite.ssrLoadModule('/src/combat.ts') as typeof import('../src/combat.ts')
  const game = new Combat(), world = game.reset({ seed: 7319 })
  while (world.phase !== 'ending' && world.phase !== 'defeat' && world.frame < 24000) {
    if (world.phase === 'interlude') {
      const verdict = localJudge({ stage: world.stage, stats: world.stats, history: world.history.slice(0, -1),
        mind: world.ai.mind, brothers: world.brothers })
      game.advance(1, { command: 'judge', verdict })
      game.advance(1, { command: 'forge', soul: localSoul(world.stage === 1 ? '三道绯红剑气波' : '九霄连锁雷霆') })
      game.advance(1, { command: 'continue' })
    } else {
      finalInput = world.phase === 'battle' ? duelist(world) : {}
      game.advance(world.phase === 'battle' ? 1 : 10, finalInput)
    }
  }
  assert.equal(world.phase, 'ending')
  lastFight = game.export()
  if (--lastFight.actions.at(-1)!.frames === 0) lastFight.actions.pop()
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
    args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--mute-audio'] : ['--mute-audio']
  })
  page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto('http://127.0.0.1:' + (http.address() as AddressInfo).port)
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__?.getState().ready, undefined, { timeout: 90000 })
  if (output) await mkdir(output, { recursive: true })
})
after(async () => {
  try { await browser?.close() } finally {
    await vite?.close()
    if (cache) await rm(cache, { recursive: true, force: true })
  }
  assert.deepEqual(errors, [])
})

async function frame() {
  return page.evaluate(async () => {
    const { T, View, Figure, groundY } = await import(new URL('/dawn-fixture.js', location.href).href) as {
      T: typeof Three; View: typeof import('../src/view.ts').View; Figure: typeof import('../src/figures.ts').Figure
      groundY: (x: number, z: number) => number
    }
    const game = window.__ZHANYUAN_DEBUG__, modes = new Map<string, [string, boolean]>()
    let view!: View
    const draw = View.prototype.draw, pose = Figure.prototype.pose
    View.prototype.draw = function (...args) { view = this; return draw.apply(this, args) }
    Figure.prototype.pose = function (actor, time, observer, ...rest) {
      modes.set(actor.id, [actor.mode, !!observer])
      return pose.call(this, actor, time, observer, ...rest)
    }
    try { game.renderFrame() } finally { View.prototype.draw = draw; Figure.prototype.pose = pose }
    const s = game.getState(), rig = s.gateRig, base = new T.Vector3(...rig.position)
    const project = (p: Three.Vector3) => {
      p = p.clone().project(view.camera)
      return { x: (1 + p.x) / 2, y: (1 - p.y) / 2 }
    }
    const door = (x: number, y: number, z = 0) => project(base.clone().add(new T.Vector3(x, y, z)))
    const crown = view.scene.getObjectByName('镇渊盘龙门楼')!
    const bounds = new T.Box3().setFromObject(crown)
    const treads = view.scene.getObjectsByProperty('name', '镇渊石阶').map(step => new T.Box3().setFromObject(step))
    const eaves = [bounds.min.x, bounds.max.x].flatMap(x =>
      [bounds.min.z, bounds.max.z].map(z => project(new T.Vector3(x, bounds.max.y, z))))
    const hall = view.scene.getObjectByName('P03')!
    const hallBox = new T.Box3().setFromObject(hall.getObjectByName('output_unwrapped') ?? hall)
    const hallLeft = Math.min(...[hallBox.min.x, hallBox.max.x].flatMap(x =>
      [hallBox.min.y, hallBox.max.y].flatMap(y =>
        [hallBox.min.z, hallBox.max.z].map(z => project(new T.Vector3(x, y, z)).x))))
    const cast = [...(Reflect.get(view, 'figures') as Map<string, Figure>)].map(([id, f]) => {
      const p = f.root.position, floor = groundY(p.x, p.z), tip = f.blade.getObjectByName('tipPoint')!
      const grip = f.blade.getObjectByName('gripPoint')!.getWorldPosition(new T.Vector3())
      const target = Math.atan2(base.x - p.x, base.z - p.z)
      const turn = target - f.root.rotation.y
      const tread = treads.filter(b => p.z >= b.min.z && p.z <= b.max.z).sort((a, b) => b.max.y - a.max.y)[0]
      // Include the actual posed skin (boots and robe), as well as its planted origin.
      let bottom = project(p).y
      const point = new T.Vector3()
      for (const mesh of f.external!.getObjectsByProperty('isSkinnedMesh', true) as Three.SkinnedMesh[]) {
        for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++) {
          mesh.getVertexPosition(i, point)
          point.applyMatrix4(mesh.matrixWorld).project(view.camera)
          bottom = Math.max(bottom, (1 - point.y) / 2)
        }
      }
      return { id, mode: modes.get(id)?.[0], observer: modes.get(id)?.[1], visible: f.root.visible,
        clip: f.animator!.current, back: f.sheathed, socket: f.blade.parent!.name, weapon: f.currentWeapon,
        clipWeight: f.animator!.actions.get(f.animator!.current)?.getEffectiveWeight(),
        root: project(p), bottom, angle: Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * 180 / Math.PI,
        x: p.x, y: p.y - floor, z: p.z, tip: tip.getWorldPosition(point).y - floor, grip: grip.y - floor,
        leftHandGap: f.leftHand!.getWorldPosition(point).distanceTo(grip),
        tread: tread ? { offCenter: p.x - (tread.min.x + tread.max.x) / 2, elevation: p.y - Math.max(floor, tread.max.y) } : null }
    })
    const gl = view.renderer.getContext() as WebGL2RenderingContext
    const pixels = { warm: 0, teal: 0, red: 0, white: 0, count: 0, peak: 0, center: [0, 0, 0] }
    if (s.gateOpen === 1) {
      // Read the finished film and its linear HDR source at the very same opening.
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
      const patch = [-1.5, 1.5].flatMap(x => [2.1, 18.4].map(y => door(x, y)))
      const xs = patch.map(p => p.x * w), ys = patch.map(p => (1 - p.y) * h)
      const x0 = Math.floor(Math.min(...xs)), y0 = Math.floor(Math.min(...ys))
      const width = Math.ceil(Math.max(...xs)) - x0 + 1, height = Math.ceil(Math.max(...ys)) - y0 + 1
      const rgb = new Uint8Array(width * height * 4), linear = new Uint16Array(rgb.length)
      gl.readPixels(x0, y0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgb)
      view.renderer.readRenderTargetPixels(Reflect.get(Reflect.get(view, 'film'), 'source'), x0, y0, width, height, linear)
      for (let j = 0; j <= 72; j++) for (let i = -14; i <= 14; i++) {
        const uv = door(i * .10, 2.3 + j * .22)
        const offset = 4 * ((Math.floor((1 - uv.y) * h) - y0) * width + Math.floor(uv.x * w) - x0)
        const [r, g, b] = rgb.subarray(offset, offset + 3)
        if (i === 0 && j === 36) pixels.center = [r, g, b]
        pixels.warm += Number(r > g && g > b + 5 && g > 110)
        pixels.teal += Number(g > r && b > r && g > 45)
        pixels.red += Number(r > 2.5 * g)
        pixels.white += Number(Math.min(r, g, b) >= 245)
        for (let c = 0; c < 3; c++) pixels.peak = Math.max(pixels.peak, T.DataUtils.fromHalfFloat(linear[offset + c]))
        pixels.count++
      }
    }
    const panel = document.querySelector('article.scroll.victory')?.getBoundingClientRect()
    return { phase: s.phase, tick: s.sceneTick, webgl2: gl instanceof WebGL2RenderingContext,
      resolution: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      depths: rig.cloudDepths, eaves, hallLeft, crown: door(0, rig.crownTopMeters), sill: [door(-7.65, 0), door(7.65, 0)],
      cast, pixels, cardLeft: panel ? panel.left / innerWidth : 1,
      bars: parseFloat(getComputedStyle(document.getElementById('interface')!, '::before').height) / innerHeight }
  })
}

for (const [width, height] of [[1280, 720], [1920, 1080]]) {
  test(`the sheathed procession, dawn exposure and film safe area at ${width}×${height}`, async () => {
    await page.setViewportSize({ width, height })
    const initial = await page.evaluate(({ tape, input }) => {
      const d = window.__ZHANYUAN_DEBUG__
      d.setCaptureResolution()
      d.loadReplayBundle(tape)
      d.renderFrame()
      const before = d.getState().assetDetails.student
      return { drawn: !before.sheathed, phase: d.step(1, input).phase }
    }, { tape: lastFight, input: finalInput })
    assert.deepEqual(initial, { drawn: true, phase: 'ending' })
    await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__.getState().lastVerdict?.title === '照胆鸣金')
    const shots = []
    for (const tick of [0, 134, 270, 312, 431, 540, 574]) {
      if (tick) await page.evaluate(n => window.__ZHANYUAN_DEBUG__.step(n), tick - shots.at(-1)!.tick)
      if (tick === 312) await page.waitForFunction(() => document.querySelector('.is-film .cinema h2')?.textContent === '镇渊门开' &&
        Math.abs(parseFloat(getComputedStyle(document.querySelector('#interface')!, '::before').height) -
          (innerHeight - innerWidth / 2.35) / 2) < 1)
      if (tick === 574) {
        await page.locator('.victory h2', { hasText: '照胆鸣金' }).waitFor()
        await page.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('#interface')!, '::before').height) < 1)
      }
      const shot = await frame()
      if (width === 1920 && output && (tick === 312 || tick === 574))
        await page.screenshot({ path: join(output, shot.phase + '.png') })
      shots.push(shot)
    }
    for (const shot of shots) {
      const context = JSON.stringify({ phase: shot.phase, tick: shot.tick, crown: shot.crown, pixels: shot.pixels })
      assert.ok(shot.webgl2)
      assert.deepEqual(shot.resolution, [width, height])
      assert.deepEqual(shot.depths, [-8, -18, -35])
      for (const point of [shot.crown, ...shot.eaves]) assert.ok(point.y >= .14 && point.y <= .42, context)
      assert.ok(shot.sill.every(p => p.y <= .86), context)
      assert.deepEqual(shot.cast.map(f => f.id).sort(), ['elder', 'master', 'student', 'swift'])
      for (const f of shot.cast) {
        assert.ok(f.visible && f.bottom <= .86 && f.root.x > 0 && f.root.x < shot.cardLeft, JSON.stringify(f))
        assert.equal(f.mode, 'idle')
        assert.ok(f.angle < 18, JSON.stringify(f))
        if (f.id === 'student') {
          assert.ok(f.back && f.socket === 'backSocket')
          assert.equal(f.clip, shot.phase === 'ending' && [270, 312].includes(shot.tick) ? 'casual_walk' : 'sheathed_idle')
          if (shot.tick >= 270 || shot.phase === 'victory')
            assert.ok(f.tread && Math.abs(f.tread.offCenter) < .26 && f.tread.elevation >= -.005 && f.tread.elevation <= .20, JSON.stringify(f))
        } else {
          assert.ok(f.observer && Math.abs(f.y) < .001)
          assert.equal(f.clipWeight, 1)
          assert.ok(f.tip < f.grip && Math.abs(f.tip) < .14, JSON.stringify(f))
          if (f.id === 'master') assert.ok(f.weapon === 'W02' && f.socket === 'leftCrutchSocket' && f.leftHandGap < .10)
        }
      }
      if (shot.pixels.count) {
        const { center: [r, g, b], warm, teal, red, white, count, peak } = shot.pixels
        assert.ok(r > b + 10 && g > 120 && r < 250, context)
        assert.ok(warm > .32 * count && teal > .035 * count, context)
        assert.ok(red === 0 && white === 0 && peak > .4 && peak <= 2.2, context)
      }
    }
    const ending = shots[3], victory = shots.at(-1)!
    assert.ok(ending.pixels.count > 0 && victory.pixels.count > 0)
    const studentZ = shots.map(s => s.cast.find(f => f.id === 'student')!.z)
    assert.ok(studentZ[0] > studentZ[2] && studentZ[2] > studentZ[3] && studentZ[3] > studentZ[4])
    const observers = ending.cast.filter(f => f.observer)
    for (const f of observers) for (const other of observers)
      if (f.id !== other.id) assert.ok(Math.hypot(f.x - other.x, f.z - other.z) > 1)
    assert.ok(Math.abs(ending.bars - (1 - width / height / 2.35) / 2) < .002)
    assert.ok(ending.hallLeft > Math.max(...ending.eaves.map(p => p.x)) + .10)
    assert.ok(victory.crown.x < .43 && victory.crown.x > .22)
    assert.ok(victory.eaves.every(p => p.x < victory.cardLeft))
    if (output) {
      const sky = shots.flatMap(s => s.eaves.map(p => p.y)), feet = shots.flatMap(s => s.cast.map(f => f.bottom))
      console.log(width + '×' + height, JSON.stringify({ crown: [Math.min(...sky), Math.max(...sky)],
        lowestFoot: Math.max(...feet), dawn: ending.pixels.center, peak: Math.max(...shots.map(s => s.pixels.peak)),
        headingError: Math.max(...shots.flatMap(s => s.cast.map(f => f.angle))), victoryGateX: victory.crown.x, cardLeft: victory.cardLeft }))
    }
  })
}
