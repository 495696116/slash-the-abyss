import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import type * as Three from 'three'
import type { Film } from '../src/film.ts'
import type { Scenery } from '../src/scenery.ts'
import type { View } from '../src/view.ts'
import type { Figure } from '../src/figures.ts'
import type { Terrain } from '../src/terrain.ts'
import type { centerX, grassClearance, roadWidth } from '../src/route.ts'

declare global {
  interface Window {
    verge: { T: typeof Three; view: View; grassClearance: typeof grassClearance; centerX: typeof centerX; roadWidth: typeof roadWidth }
  }
}

let vite: ViteDevServer, browser: Browser, page: Page, cache: string
const errors: string[] = []
before(async () => {
  cache = await mkdtemp(join(tmpdir(), 'zhanyuan-world-'))
  vite = await createServer({
    cacheDir: cache, logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null },
    plugins: [{
      name: 'world-fixture',
      resolveId(id) { if (id === '/world-fixture.js') return id },
      load(id) {
        if (id === '/world-fixture.js') return 'export * as T from "three";export {View} from "/src/view.ts";' +
          'export {centerX,grassClearance,roadWidth} from "/src/route.ts";'
      }
    }]
  })
  const http = vite.httpServer!
  await new Promise<void>((resolve, reject) => http.once('error', reject).listen(0, '127.0.0.1', resolve))
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
    args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--mute-audio'] : ['--mute-audio']
  })
  page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto('http://127.0.0.1:' + (http.address() as AddressInfo).port)
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__?.getState().ready, undefined, { timeout: 90000 })
  await page.evaluate(async () => {
    const { T, View, centerX, grassClearance, roadWidth } = await import(new URL('/world-fixture.js', location.href).href)
    const game = window.__ZHANYUAN_DEBUG__
    game.reset({ stage: 1 })
    game.setReviewHUD(false)
    game.setCaptureResolution()
    let view!: View
    const draw = View.prototype.draw
    View.prototype.draw = function (...args: Parameters<View['draw']>) { view = this; return draw.apply(this, args) }
    try { game.renderFrame() } finally { View.prototype.draw = draw }
    window.verge = { T, view, centerX, grassClearance, roadWidth }
  })
})
after(async () => {
  try { await browser?.close() } finally {
    await vite?.close()
    if (cache) await rm(cache, { recursive: true, force: true })
  }
  assert.deepEqual(errors, [])
})

test('all planted reed fans and broken rock faces clear the road, bridge and gate approach', async () => {
  const r = await page.evaluate(() => {
    const { T, view, centerX, grassClearance, roadWidth } = window.verge
    const m = new T.Matrix4(), p = new T.Vector3(), scale = new T.Vector3()
    let minimum = Infinity, blades = 0, stones = 0, shortest = Infinity, tallest = 0, minLean = Infinity, maxLean = 0
    let minOffset = Infinity, maxOffset = 0, tipRatio = 0
    const shoulders = new Set<string>()
    for (const child of view.grass.root.children) {
      const mesh = child as Three.InstancedMesh, reed = mesh.name === '卧雪寒苇'
      const vertices = mesh.geometry.getAttribute('position')
      mesh.geometry.computeBoundingBox()
      const crest = mesh.geometry.boundingBox!.max.y
      if (reed) {
        const uv = mesh.geometry.getAttribute('uv')
        for (let j = 0; j < vertices.count; j++)
          if (uv.getY(j) === 1) tipRatio = Math.max(tipRatio, vertices.getY(j) / crest)
      }
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m)
        if (reed) {
          blades++
          scale.setFromMatrixScale(m)
          shortest = Math.min(shortest, scale.y * crest)
          tallest = Math.max(tallest, scale.y * crest)
          minLean = Math.min(minLean, scale.x)
          maxLean = Math.max(maxLean, scale.x)
        } else {
          stones++
          p.setFromMatrixPosition(m)
          const side = p.x - centerX(p.z), offset = Math.abs(side) - roadWidth(p.z)
          minOffset = Math.min(minOffset, offset)
          maxOffset = Math.max(maxOffset, offset)
          shoulders.add(Math.sign(side) + '/' + Math.sign(p.z))
        }
        // Include every corner of every stone and the wind envelope of the full leaf.
        for (let j = 0; j < vertices.count; j++) {
          p.fromBufferAttribute(vertices, j).applyMatrix4(m)
          minimum = Math.min(minimum, grassClearance(p.x, p.z))
          if (reed) for (const side of [-1, 1])
            minimum = Math.min(minimum, grassClearance(p.x + side * .085, p.z + side * .045))
        }
      }
    }
    return { webgl: view.renderer.getContext() instanceof WebGL2RenderingContext, placement: view.grass.placement,
      expected: view.grass.count, blades, stones, minimum, shortest, tallest, minLean, maxLean,
      minOffset, maxOffset, tipRatio, shoulders: shoulders.size }
  })
  console.log('Shoulder clearance', { blades: r.blades, stones: r.stones, minimum: r.minimum, placement: r.placement })
  assert.ok(r.webgl)
  assert.equal(r.placement.checked, r.expected)
  assert.equal(r.blades, r.expected)
  assert.equal(r.placement.violations, 0)
  assert.ok(r.stones > 80 && r.minimum >= .6 && r.placement.minimumMargin >= .6, JSON.stringify(r))
  assert.ok(r.minOffset >= .85 && r.maxOffset <= 6.5 && r.shoulders === 4, JSON.stringify(r))
  assert.ok(r.tipRatio > .35 && r.tipRatio < .80, JSON.stringify(r))
  assert.ok(r.shortest >= .219 && r.tallest <= .581 && r.tallest - r.shortest > .28)
  assert.ok(r.minLean >= .419 && r.maxLean <= .751 && r.maxLean - r.minLean > .24)
})

test('the finished film keeps sedge below road and fighter, and pine and rock snow below dead white', async () => {
  for (const stage of [1, 3] as const) {
    const stats = await page.evaluate(stage => {
      const { T, view } = window.verge, game = window.__ZHANYUAN_DEBUG__
      const s = game.reset({ stage }), z = stage === 1 ? 39 : -32
      game.reset({ stage, initialState: { frame: 182, enemies: [], player: { ...s.player, x: stage === 1 ? 2 : 0, z } } })
      game.setCameraPreset('overview')
      game.renderFrame()
      const renderer = view.renderer, gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
      const film = new Uint8Array(w * h * 4)
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, film)

      const target = new T.WebGLRenderTarget(w, h), camera = view.camera.clone()
      const previous = renderer.getRenderTarget(), auto = renderer.autoClear
      const clear = renderer.getClearColor(new T.Color()), alpha = renderer.getClearAlpha()
      const originals = new Map<Three.Material, [Three.Material['onBeforeCompile'], Three.Material['customProgramCacheKey']]>()
      const layers = new Map<Three.Object3D, number>()
      // Prime actual occluder depths, then tag the visible surfaces. Keep each
      // material's skinning, wind, alpha cutouts and the terrain's own road mask.
      renderer.setRenderTarget(target)
      renderer.render(view.scene, camera)
      const tag = (root: Three.Object3D, rgb: string) => root.traverse(obj => {
        const mesh = obj as Three.Mesh
        if (!mesh.isMesh) return
        layers.set(mesh, mesh.layers.mask)
        mesh.layers.enable(28)
        for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          if (originals.has(mat)) continue
          const compile = mat.onBeforeCompile
          originals.set(mat, [compile, mat.customProgramCacheKey])
          mat.onBeforeCompile = function (shader, r) {
            compile.call(this, shader, r)
            shader.fragmentShader = shader.fragmentShader.replace(/}\s*$/,
              'if(gl_FragColor.a<.6)discard;gl_FragColor=vec4(' + rgb + ',1.);}')
          }
          mat.customProgramCacheKey = () => 'world-material-pixel-id-' + rgb
          mat.needsUpdate = true
        }
      })
      try {
        for (const plant of view.grass.root.children)
          tag(plant, plant.name === '卧雪寒苇' ? '1.,0.,0.' : '1.,0.,1.')
        const ground: Terrain = Reflect.get(view, 'terrain')
        tag(ground.root, '0.,step(.98,roadV.y)*step(distance(worldP,cameraPosition),22.),0.')
        const hero: Figure = Reflect.get(view, 'figures').get('student')
        tag(hero.external!, '0.,0.,1.')
        for (const pine of view.scene.getObjectsByProperty('name', 'P04')) tag(pine, '0.,1.,1.')
        renderer.setClearColor(0)
        renderer.autoClear = false
        renderer.clear(true, false, false)
        camera.layers.set(28)
        renderer.render(view.scene, camera)
        const ids = new Uint8Array(film.length)
        renderer.readRenderTargetPixels(target, 0, 0, w, h, ids)
        const stats = Array.from({ length: 7 }, () => ({ pixels: 0, luma: 0, deadWhite: 0 }))
        for (let i = 0; i < ids.length; i += 4) {
          const id = Number(ids[i] === 255) + 2 * Number(ids[i+1] === 255) + 4 * Number(ids[i+2] === 255)
          if (!id || id === 7) continue
          const hit = stats[id]
          hit.pixels++
          hit.luma += .2126 * film[i] + .7152 * film[i+1] + .0722 * film[i+2]
          hit.deadWhite += Number(Math.min(film[i], film[i+1], film[i+2]) >= 232)
        }
        for (const hit of stats) if (hit.pixels) hit.luma /= hit.pixels
        return { reed: stats[1], road: stats[2], hero: stats[4], stone: stats[5], pine: stats[6] }
      } finally {
        renderer.setRenderTarget(previous)
        renderer.setClearColor(clear, alpha)
        renderer.autoClear = auto
        target.dispose()
        for (const [obj, bits] of layers) obj.layers.mask = bits
        for (const [m, [compile, key]] of originals) {
          m.onBeforeCompile = compile
          m.customProgramCacheKey = key
          m.needsUpdate = true
        }
      }
    }, stage)
    console.log('Stage', stage, stats)
    for (const hit of Object.values(stats)) assert.ok(hit.pixels > 200, JSON.stringify(stats))
    assert.ok(stats.reed.luma < stats.road.luma && stats.reed.luma < stats.hero.luma, JSON.stringify(stats))
    assert.ok(stats.stone.luma < stats.road.luma, JSON.stringify(stats))
    assert.equal(stats.stone.deadWhite, 0)
    assert.equal(stats.pine.deadWhite, 0)
  }
})

test('paper transmits amber candlelight between visibly darker hall mullions', async () => {
  const measured = await page.evaluate(() => {
    const { T, view } = window.verge, game = window.__ZHANYUAN_DEBUG__
    const state = game.reset({ stage: 3 })
    game.reset({ stage: 3, initialState: { frame: 350, enemies: [], player: { ...state.player, x: 0, z: -32 } } })
    game.setCameraPreset('overview')
    game.renderFrame()
    const renderer = view.renderer, film: Film = Reflect.get(view, 'film'), scenery: Scenery = Reflect.get(view, 'scenery')
    const facade = view.scene.getObjectByName('P03')!.getObjectByName('output_unwrapped')!
    const point = (x: number, y: number, z: number) => facade.localToWorld(new T.Vector3(x,y,z))
    const camera = view.camera.clone()
    camera.position.copy(point(.86,-.28,1.46))
    camera.lookAt(point(.36,-.32,.33))
    camera.fov = 32
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    film.render(renderer, view.scene, camera, scenery.lamps, 350/60, new T.Vector4(), false, 0)
    const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
    const rgb = new Uint8Array(w*h*4), values: number[] = []
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgb)
    let amber = 0
    for (const [x0,x1] of [[.327,.461],[.541,.668]]) for (let i=0; i<60; i++) for (let j=0; j<70; j++) {
      const q = point(x0+(x1-x0)*i/59, -.466+.251*j/69, .34).project(camera)
      const k = 4*(Math.floor((q.y+1)*.5*h)*w + Math.floor((q.x+1)*.5*w))
      const r = rgb[k], g = rgb[k+1], b = rgb[k+2]
      values.push(.2126*r + .7152*g + .0722*b)
      amber += Number(r > g + 8 && g > b + 6)
    }
    values.sort((a,b) => a-b)
    return { mean: values.reduce((a,b) => a+b) / values.length, amber: amber / values.length,
      contrast: values[Math.floor(.9*values.length)] - values[Math.floor(.1*values.length)] }
  })
  console.log('Hall window display luma', measured)
  // The same two bays, lens and 8,400 projected samples averaged 160.46 in V11.
  assert.ok(measured.mean > 76 && measured.mean < 110 && measured.contrast > 50 && measured.amber > .24, JSON.stringify(measured))
})

test('the night horizon stays cold and moving cloud filters the lunar surface, limb and two halos', async () => {
  const r = await page.evaluate(() => {
    const { T, view } = window.verge, renderer = view.renderer
    const sky = view.scene.getObjectByName('层云晕月') as Three.Mesh<Three.BufferGeometry, Three.ShaderMaterial>
    const w = 641, h = 401, camera = new T.PerspectiveCamera(14, w / h, .1, 240)
    const scene = new T.Scene(), moon = sky.material.uniforms.moonAxis.value.clone().normalize()
    scene.add(new T.Mesh(sky.geometry, sky.material))
    const target = new T.WebGLRenderTarget(w, h), previous = renderer.getRenderTarget()
    const clock = sky.material.uniforms.clock, time = clock.value
    function sample(axis: Three.Vector3, seconds: number) {
      clock.value = seconds
      camera.lookAt(axis)
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      const buf = new Uint8Array(w * h * 4)
      renderer.readRenderTargetPixels(target, 0, 0, w, h, buf)
      return buf
    }
    const luma = (buf: Uint8Array, i: number) => .2126*buf[i] + .7152*buf[i+1] + .0722*buf[i+2]
    const focal = (h / 2) / Math.tan(T.MathUtils.degToRad(camera.fov / 2))
    try {
      const prior = sample(new T.Vector3(-.33,.09,-1), 0)
      let warm = 0
      for (let i = 0; i < prior.length; i += 4) if (prior[i] > prior[i+2] + 3) warm++
      const a = sample(moon, 0), b = sample(moon, 22)
      const sums = new Float64Array(320), counts = new Uint32Array(320)
      let changed = 0, low = 255, high = 0
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const radius = Math.floor(Math.hypot(x-(w-1)/2,y-(h-1)/2)), i = 4*(y*w+x)
        if (radius >= sums.length) continue
        const l = luma(a, i)
        sums[radius] += l
        counts[radius]++
        if (radius < .012*focal) { changed += Math.abs(l-luma(b,i)); low=Math.min(low,l); high=Math.max(high,l) }
      }
      const mean = (lo: number, hi: number) => {
        let l = 0, n = 0
        for (let i = Math.ceil(lo*focal); i < hi*focal; i++) { l += sums[i]; n += counts[i] }
        return l/n
      }
      let maxStep = 0
      for (let p = Math.floor(.013*focal); p < .048*focal; p++)
        maxStep = Math.max(maxStep, Math.abs(sums[p]/counts[p]-sums[p+1]/counts[p+1]))
      return { warm, core: mean(0,.012), limb: mean(.020,.024), inner: mean(.031,.044),
        outer: mean(.067,.085), beyond: mean(.155,.177), maxStep, texture: high-low,
        change: changed / counts.slice(0,Math.ceil(.012*focal)).reduce((a,b) => a+b) }
    } finally {
      clock.value = time
      renderer.setRenderTarget(previous)
      target.dispose()
    }
  })
  console.log('Lunar photometry', r)
  assert.equal(r.warm, 0)
  assert.ok(r.core > r.limb + 8 && r.limb > r.inner + 4 && r.inner > r.outer + 3 && r.outer > r.beyond + 2, JSON.stringify(r))
  assert.ok(r.maxStep < (r.core-r.inner)*.18 && r.change > 2 && r.texture > 9, JSON.stringify(r))
})
