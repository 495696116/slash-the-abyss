import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import type * as Three from 'three'
import type { Film } from '../src/film.ts'
import type { View } from '../src/view.ts'
import type { Terrain } from '../src/terrain.ts'

declare global {
  interface Window {
    cinema: {
      T: typeof Three
      view: View
      film: Film
      terrain: Terrain
      uniforms: Record<string, Three.IUniform>
      groundY: (x: number, z: number) => number
      centerX: (z: number) => number
      pixels: () => Uint8Array
    }
  }
}

let server: ViteDevServer, browser: Browser, page: Page, cache: string
const errors: string[] = []
before(async () => {
  cache = await mkdtemp(join(tmpdir(), 'zhanyuan-cinema-'))
  server = await createServer({
    cacheDir: cache,
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null },
    plugins: [
      {
        name: 'cinema-fixture',
        resolveId(id) {
          if (id === '/cinema-fixture.js') return id
        },
        load(id) {
          if (id === '/cinema-fixture.js')
            return 'export * as T from "three";export {View} from "/src/view.ts";export {centerX,groundY} from "/src/route.ts"'
        }
      }
    ]
  })
  await server.listen()
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
    args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--mute-audio'] : ['--mute-audio']
  })
  page = await browser.newPage({ viewport: { width: 896, height: 504 } })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await page.goto(server.resolvedUrls!.local[0])
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__?.getState().ready, undefined, { timeout: 90000 })
  await page.evaluate(async () => {
    const { T, View, centerX, groundY } = await import(new URL('/cinema-fixture.js', location.href).href)
    const game = window.__ZHANYUAN_DEBUG__
    game.reset({ stage: 1 })
    game.setReviewHUD(false)
    game.setCaptureResolution()
    let view!: View
    const draw = View.prototype.draw
    View.prototype.draw = function (...args: Parameters<View['draw']>) {
      view = this
      return draw.apply(this, args)
    }
    try {
      game.renderFrame()
    } finally {
      View.prototype.draw = draw
    }
    const film = Reflect.get(view, 'film') as Film
    const gl = view.renderer.getContext()
    window.cinema = {
      T,
      view,
      film,
      terrain: Reflect.get(view, 'terrain'),
      uniforms: Reflect.get(film, 'finish').uniforms,
      centerX,
      groundY,
      pixels() {
        const bytes = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, bytes)
        return bytes
      }
    }
  })
})
after(async () => {
  try {
    await browser?.close()
  } finally {
    await server?.close()
    if (cache) await rm(cache, { recursive: true, force: true })
  }
  assert.deepEqual(errors, [])
})

test('the loaded snow road, bridge mist and rainy hall render through the half-float WebGL2 film', async () => {
  const result = await page.evaluate(() => {
    const game = window.__ZHANYUAN_DEBUG__,
      { T, view, film, pixels } = window.cinema
    const gl = view.renderer.getContext(),
      source: Three.WebGLRenderTarget = Reflect.get(film, 'source')
    const chapters = ([1, 2, 3] as const).map((stage) => {
      game.reset({ stage })
      game.setCameraPreset(stage === 2 ? 'bridge' : 'overview')
      game.renderFrame()
      const bytes = pixels()
      return { drawn: bytes.some((v, i) => i % 4 === 1 && v > 32), error: gl.getError() }
    })
    return {
      chapters,
      webgl2: gl instanceof WebGL2RenderingContext,
      hdr: source.texture.type === T.HalfFloatType && !!source.depthTexture,
      broken: view.renderer.info.programs?.filter(
        (p) => !gl.getProgramParameter(p.program as WebGLProgram, gl.LINK_STATUS)
      ).length
    }
  })
  assert.ok(result.webgl2 && result.hdr)
  assert.equal(result.broken, 0)
  assert.deepEqual(result.chapters, Array(3).fill({ drawn: true, error: 0 }))
})

test('the 20% HP grade eases to one half, heals to exact zero and pulses only at the border', async () => {
  const r = await page.evaluate(() => {
    const { view, uniforms, film, T, pixels } = window.cinema
    const s = window.__ZHANYUAN_DEBUG__.reset({ stage: 1 })
    const draw = (frame: number, hp: number, snap = false) => {
      s.frame = frame
      s.player.hp = hp * s.player.maxHp
      view.draw(s, frame / 60, snap)
      return uniforms.lowHp.value as number
    }
    const full = draw(0, 1, true),
      first = draw(1, 0.2),
      settling = draw(5, 0.2),
      settled = draw(95, 0.2)
    const healed = draw(96, 1),
      threshold = draw(97, 0.35, true)
    const gray = new T.Scene()
    gray.background = new T.Color().setRGB(0.16, 0.16, 0.16)
    const still = new T.Vector4(),
      w = view.renderer.domElement.width,
      h = view.renderer.domElement.height
    const samples = (t: number, lowHp: number) => {
      film.render(view.renderer, gray, view.camera, [], t, still, false, 0, lowHp)
      const screen = pixels()
      const rgb = (x: number, y: number) => Array.from(screen.slice(4 * (x + w * y), 4 * (x + w * y) + 3))
      return [rgb(w >> 1, h >> 1), rgb(14, 14)]
    }
    return {
      full,
      first,
      settling,
      settled,
      healed,
      threshold,
      healthy: samples(0, 0),
      beat: samples(0, 0.5),
      rest: samples(0.5 / 1.3, 0.5),
      secondBeat: samples(1 / 1.3, 0.5)
    }
  })
  assert.equal(r.full, 0)
  assert.ok(r.first > 0 && r.first < r.settling && r.settling < 0.5)
  assert.ok(Math.abs(r.settled - 0.5) < 0.00001)
  assert.equal(r.healed, 0)
  assert.equal(r.threshold, 0)
  assert.deepEqual(r.beat[0], r.healthy[0])
  const redness = ([r, g]: number[]) => r - g
  assert.ok(redness(r.beat[1]) > redness(r.healthy[1]) + 7)
  assert.ok(redness(r.beat[1]) > redness(r.rest[1]) + 3)
  assert.ok(Math.abs(redness(r.beat[1]) - redness(r.secondBeat[1])) <= 2)
})

test('execution dollies and narrows to contact, recoils by 0.32s and parry gives a single 0.12s push', async () => {
  const take = await page.evaluate(() => {
    const { view, uniforms } = window.cinema,
      game = window.__ZHANYUAN_DEBUG__
    return (['idle', 'execute', 'parry', 'final', 'light'] as const).map((mode) => {
      const s = game.reset({ stage: 1 }),
        p = s.player
      Object.assign(p, { x: 3, z: 37, stride: 0 })
      s.enemies = [{ ...s.enemies[0], x: 3.2, z: 35.7 }]
      const light: Three.PointLight = Reflect.get(view, 'lanternKey')
      const frames = []
      const executing = mode === 'execute' || mode === 'final'
      for (let i = -1; i <= 36; i++) {
        s.frame = 120 + i
        p.mode = executing && i >= 0 && i < 35 ? 'execute' : mode === 'light' && i >= 0 && i < 27 ? 'light' : 'idle'
        p.duration = p.mode === 'execute' ? 35 : p.mode === 'light' ? 27 : 0
        p.age = Math.max(0, i)
        const cue = executing ? 6 : 0
        if (i === cue && mode !== 'idle' && mode !== 'light')
          s.highlight = { kind: mode, frame: s.frame, x: 3.2, z: 35.7 }
        const linger = mode === 'final' && i >= cue && i <= 24 ? 1 - (i - cue) / 20 : 0
        view.draw(s, s.frame / 60, i === -1, linger)
        const sample = () => ({
          fov: view.camera.fov,
          pos: view.camera.position.toArray(),
          fill: light.intensity,
          pulse: (uniforms.impact.value as Three.Vector4).toArray()
        })
        frames.push(sample())
        if (mode === 'execute' && i === 6) {
          const fov = view.camera.fov
          view.draw(s, s.frame / 60)
          if (Math.abs(view.camera.fov - fov) > 1e-7) throw Error('Repeated frame accumulated lens shift')
        }
      }
      return frames
    })
  })
  const [base, cut, parry, final, light] = take
  const distance = (a: number[], b: number[]) => Math.hypot(...a.map((k, i) => k - b[i]))
  const stop = cut.map((s, i) => base[i].fov - s.fov)
  assert.ok(Math.abs(Math.max(...stop) - 3.4) < 0.01)
  assert.ok(stop[1] === 0 && stop[20] < 0.01 && Math.abs(stop[21]) < 1e-7 && Math.abs(stop.at(-1)!) < 1e-7)
  assert.ok(stop.every((f, i) => !i || Math.abs(f - stop[i - 1]) < 0.85))
  const travel = cut.map((s, i) => distance(s.pos, base[i].pos))
  assert.ok(Math.max(...travel) > 0.51 && Math.max(...travel) < 0.6)
  assert.ok(travel.every((d, i) => !i || Math.abs(d - travel[i - 1]) < 0.21) && travel[21] < 0.01)
  assert.ok(final.slice(21).every((s, i) => distance(s.pos, base[i + 21].pos) < 0.01))
  assert.ok(light.every((s, i) => s.fov === base[i].fov && distance(s.pos, base[i].pos) < 1e-6))
  assert.ok(cut[6].fill === 0 && cut[7].fill > 8 && cut[15].fill === 0)
  const jab = parry.map((s, i) => distance(s.pos, base[i].pos))
  assert.ok(Math.max(...jab) > 0.15 && Math.max(...jab) <= 0.171 && jab.slice(9).every((d) => d < 0.001))
  for (const [frames, start] of [
    [cut, 7],
    [parry, 1]
  ] as const) {
    const pulses = frames.slice(start, start + 12).map((f) => f.pulse)
    assert.ok(pulses[0][3] > 0.99 && pulses[10][3] > 0 && pulses[11][3] === 0)
    assert.ok(pulses.slice(1, 11).every((p, i) => p[2] > pulses[i][2] && p[3] < pulses[i][3]))
  }
})

test('a live blade hit and an execution cue both center the shock on the posed skin contact', async () => {
  const cases = await page.evaluate(() => {
    const game = window.__ZHANYUAN_DEBUG__,
      { T, view, uniforms } = window.cinema
    return [false, true].map((execute) => {
      const s = game.reset({ stage: 1 })
      const player = { ...s.player, x: 3, z: 37, facing: Math.PI }
      const foe = {
        ...s.enemies[0],
        x: 3,
        z: 35.8,
        mode: 'stun' as const,
        duration: 300,
        hp: 500,
        maxHp: 500,
        parryWindow: execute ? 90 : 0
      }
      game.reset({ stage: 1, initialState: { player, enemies: [foe], token: foe.id } })
      game.renderFrame()
      for (let i = 0; i < 18; i++) {
        const step = game.step(1, { light: i === 0 })
        game.renderFrame()
        const hit = step.effects.find((e) => e.type === 'bladeImpact')
        if (!hit) continue
        const contact = game.impactEvidence(hit.id)!
        const projected = new T.Vector3().fromArray(contact.point).project(view.camera)
        const pulse: Three.Vector4 = uniforms.impact.value
        return {
          cue: step.highlight?.kind,
          skinned: contact.skinned,
          power: pulse.w,
          error: Math.hypot(pulse.x - (0.5 + 0.5 * projected.x), pulse.y - (0.5 + 0.5 * projected.y))
        }
      }
      throw Error('No blade contact during the strike')
    })
  })
  assert.deepEqual(
    cases.map((c) => c.cue),
    [undefined, 'execute']
  )
  for (const c of cases) assert.ok(c.skinned && c.power > 0.5 && c.error < 1e-6, JSON.stringify(c))
})

test('the judgment landing refracts the ring and separates edge colours while the focus stays pixel-identical', async () => {
  const r = await page.evaluate(() => {
    const { T, view, uniforms, film, pixels } = window.cinema
    const state = window.__ZHANYUAN_DEBUG__.reset({ stage: 3 })
    const p = state.player
    const spell = {
      type: 'sword_judgment',
      id: 24,
      x: p.x,
      z: p.z - 2,
      angle: 0,
      size: 4.1,
      life: 95,
      hue: 43,
      owner: p.id,
      age: 0
    }
    state.effects = [spell]
    const landing = [37, 38, 41, 49].map((age) => {
      spell.age = age
      state.frame = 200 + age
      view.draw(state, state.frame / 60, true)
      return (uniforms.impact.value as Three.Vector4).toArray()
    })
    const chart = new T.Scene(),
      quad = new T.Mesh(
        new T.PlaneGeometry(2, 2),
        new T.ShaderMaterial({
          vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
          fragmentShader:
            'void main(){float bar=.26+.23*sin(gl_FragCoord.x*.87+gl_FragCoord.y*.21);gl_FragColor=vec4(vec3(bar),1.);}'
        })
      )
    quad.frustumCulled = false
    chart.add(quad)
    const gl = view.renderer.getContext(),
      w = gl.drawingBufferWidth,
      h = gl.drawingBufferHeight
    const shot = (power: number) => {
      film.render(view.renderer, chart, view.camera, [], 4, new T.Vector4(0.5, 0.52, 0.24, power), false, 0)
      return pixels()
    }
    const rest = shot(0),
      hit = shot(1)
    let center = 0,
      centerDiff = 0,
      ring = 0,
      rim = 0
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = 4 * (y * w + x),
          nx = (x + 0.5) / w - 0.5,
          ny = (y + 0.5) / h - 0.52,
          radius = Math.hypot((nx * w) / h, ny)
        const dr = hit[i] - rest[i],
          dg = hit[i + 1] - rest[i + 1],
          db = hit[i + 2] - rest[i + 2]
        if (radius < 0.05) {
          center++
          centerDiff += Math.abs(dr) + Math.abs(dg) + Math.abs(db)
        }
        if (Math.abs(radius - 0.24) < 0.012 && Math.abs(dg) > 5) ring++
        if (radius > 0.6 && Math.abs(dr - db) > 5 && dg === 0) rim++
      }
    quad.material.dispose()
    quad.geometry.dispose()
    return { landing, center, centerDiff, ring, rim }
  })
  assert.equal(r.landing[0][3], 0)
  assert.ok(r.landing[1][3] > 0.99 && r.landing[2][2] > r.landing[1][2])
  assert.equal(r.landing[3][3], 0)
  assert.ok(r.center > 1200 && r.centerDiff === 0 && r.ring > 300 && r.rim > 1000, JSON.stringify(r))
})

test('an actual road lantern draws an elongated amber specular gradient across wet, snow-free flagstones', async () => {
  const r = await page.evaluate(() => {
    const { T, view, terrain, groundY } = window.cinema
    const lamp = (
      view.scene.children.find((o) => o instanceof T.PointLight && o.position.z === 36) as Three.PointLight
    ).clone()
    const isolated = new T.Scene(),
      ground = terrain.root.children[0].clone() as Three.Mesh
    const mat = ground.material as Three.MeshPhysicalMaterial
    isolated.add(ground, lamp)
    const w = 384,
      h = 256,
      target = new T.WebGLRenderTarget(w, h),
      renderer = view.renderer
    const camera = new T.PerspectiveCamera(49, w / h, 0.09, 80)
    const { x, z } = lamp.position
    camera.position.set(x + 1.7, groundY(x + 1.7, z + 6.8) + 2.55, z + 6.8)
    camera.lookAt(x + 0.7, groundY(x + 0.7, z + 2) + 0.2, z + 2)
    const compile = mat.onBeforeCompile,
      key = mat.customProgramCacheKey,
      previous = renderer.getRenderTarget()
    const probe = (rgb: string) => {
      mat.onBeforeCompile = function (sh, r) {
        compile.call(this, sh, r)
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <dithering_fragment>',
          '#include <dithering_fragment>\ngl_FragColor=vec4(' + rgb + ',1.);'
        )
      }
      mat.customProgramCacheKey = () => 'cinema-material-probe-' + rgb
      mat.needsUpdate = true
      renderer.setRenderTarget(target)
      renderer.render(isolated, camera)
      const data = new Uint8Array(w * h * 4)
      renderer.readRenderTargetPixels(target, 0, 0, w, h, data)
      return data
    }
    try {
      const mask = probe('vec3(wet,roughnessFactor,snow)')
      const specular = '1.-exp(-reflectedLight.directSpecular)'
      const lit = probe(specular)
      lamp.intensity = 0
      const unlit = probe(specular)
      camera.position.set(1, 56, 10)
      camera.lookAt(1, 0, 0)
      const slopes = probe('vec3(slope,wet,snow)')
      let steep = 0,
        snowOnSteep = 0
      for (let i = 0; i < slopes.length; i += 4) {
        if (slopes[i] < 130) continue
        steep++
        if (slopes[i + 2] > 1) snowOnSteep++
      }
      let pooled = 0,
        snowy = 0,
        minRough = 1,
        peak = 0,
        warmRows = 0,
        halfWidths = 0,
        variation = 0
      for (let y = 0; y < h; y++) {
        let rowPeak = 0,
          best = 0
        for (let x = 0; x < w; x++) {
          const i = 4 * (y * w + x)
          if (mask[i] < 235) continue
          pooled++
          if (mask[i + 2] > 1) snowy++
          minRough = Math.min(minRough, mask[i + 1] / 255)
          const warm = lit[i] - unlit[i] - (lit[i + 2] - unlit[i + 2])
          if (warm > rowPeak) {
            rowPeak = warm
            best = x
          }
        }
        peak = Math.max(peak, rowPeak)
        if (rowPeak < 35 || best < 28 || best >= w - 28) continue
        const row = (x: number) => lit[4 * (y * w + x)] - lit[4 * (y * w + x) + 2]
        const side = (row(best - 28) + row(best + 28)) * 0.5
        if (side >= rowPeak * 0.65) continue
        warmRows++
        variation += rowPeak - side
        let width = 0
        for (let x = 0; x < w; x++) if (row(x) >= rowPeak * 0.5) width++
        halfWidths += width
      }
      return {
        pooled,
        snowy,
        steep,
        snowOnSteep,
        minRough,
        peak,
        warmRows,
        meanWidth: halfWidths / warmRows,
        gradient: variation / warmRows
      }
    } finally {
      mat.onBeforeCompile = compile
      mat.customProgramCacheKey = key
      mat.needsUpdate = true
      renderer.setRenderTarget(previous)
      target.dispose()
    }
  })
  console.log({ lanternSpecular: r })
  assert.ok(r.pooled > 2000 && r.snowy === 0 && r.minRough >= 0.175 && r.minRough <= 0.26, JSON.stringify(r))
  assert.ok(r.steep > 500 && r.snowOnSteep === 0, JSON.stringify(r))
  assert.ok(r.peak > 50 && r.warmRows > 20 && r.warmRows > 1.5 * r.meanWidth && r.gradient > 20, JSON.stringify(r))
})

test('visible snowy terrain and pine pixels stay below the dead-white threshold in the finished film', async () => {
  const counts = await page.evaluate(() => {
    const { T, view, film, terrain, centerX, pixels } = window.cinema,
      game = window.__ZHANYUAN_DEBUG__
    const s = game.reset({ stage: 1 }),
      z = 39
    game.reset({ stage: 1, initialState: { frame: 182, player: { ...s.player, x: centerX(z), z }, enemies: [] } })
    game.setCameraPreset('overview')
    const normal = pixels()
    const renderer = view.renderer,
      gl = renderer.getContext()
    const pines = view.scene.getObjectsByProperty('name', 'P04')
    const nearest = [...pines].sort(
      (a, b) =>
        a.position.distanceToSquared(view.camera.position) - b.position.distanceToSquared(view.camera.position)
    )[0]
    const height = new T.Box3().setFromObject(nearest).getSize(new T.Vector3()).y
    const below = view.camera.clone()
    below.position.copy(nearest.position).add(new T.Vector3(height * 0.32, 0.52, height * 0.38))
    below.lookAt(nearest.position.x, nearest.position.y + height * 0.52, nearest.position.z)
    below.updateMatrixWorld()
    film.render(
      renderer,
      view.scene,
      below,
      Reflect.get(view, 'scenery').lamps,
      182 / 60,
      new T.Vector4(),
      false,
      0
    )
    const canopy = pixels()
    const target = new T.WebGLRenderTarget(gl.drawingBufferWidth, gl.drawingBufferHeight)
    const previous = renderer.getRenderTarget()
    const originals = new Map<
      Three.Material,
      [Three.Material['onBeforeCompile'], Three.Material['customProgramCacheKey']]
    >()
    const identify = (root: Three.Object3D, color: string) =>
      root.traverse((object) => {
        const mesh = object as Three.Mesh
        if (!mesh.isMesh) return
        for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          if (originals.has(mat)) continue
          const compile = mat.onBeforeCompile
          originals.set(mat, [compile, mat.customProgramCacheKey])
          mat.onBeforeCompile = function (sh, r) {
            compile.call(this, sh, r)
            sh.fragmentShader = sh.fragmentShader.replace(
              '#include <dithering_fragment>',
              '#include <dithering_fragment>\ngl_FragColor=vec4(' + color + ',1.);'
            )
          }
          mat.customProgramCacheKey = () => 'cinema-surface-id-' + color
          mat.needsUpdate = true
        }
      })
    try {
      pines.forEach((g) => identify(g, 'vec3(1.,0.,1.)'))
      identify(terrain.root, 'vec3(0.,1.,0.)')
      renderer.setRenderTarget(target)
      const mask = new Uint8Array(normal.length)
      const pine = { covered: 0, deadWhite: 0 },
        ground = { covered: 0, deadWhite: 0 },
        underside = { covered: 0, deadWhite: 0 }
      for (const [camera, image, branches] of [
        [view.camera, normal, pine],
        [below, canopy, underside]
      ] as const) {
        renderer.render(view.scene, camera)
        renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, mask)
        for (let i = 0; i < mask.length; i += 4) {
          const r = mask[i],
            g = mask[i + 1],
            b = mask[i + 2]
          const face = r > 230 && b > 230 && g < 24 ? branches : g > 230 && r < 24 && b < 24 ? ground : null
          if (!face) continue
          face.covered++
          if (Math.min(image[i], image[i + 1], image[i + 2]) >= 232) face.deadWhite++
        }
      }
      return { pine, ground, underside }
    } finally {
      renderer.setRenderTarget(previous)
      target.dispose()
      for (const [mat, [compile, key]] of originals) {
        mat.onBeforeCompile = compile
        mat.customProgramCacheKey = key
        mat.needsUpdate = true
      }
      game.renderFrame()
    }
  })
  console.log({ exposedPixels: counts })
  for (const surface of [counts.pine, counts.ground, counts.underside]) {
    assert.ok(surface.covered > 5000)
    assert.equal(surface.deadWhite, 0)
  }
})
