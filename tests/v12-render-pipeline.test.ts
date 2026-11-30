import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import type * as Three from 'three'
import type { Film } from '../src/film.ts'
import type { View } from '../src/view.ts'

declare global {
  interface Window {
    renderProbe: { T: typeof Three; view: View; film: Film; centerX: (z: number) => number; pixels: () => Uint8Array }
  }
}

let vite: ViteDevServer, browser: Browser, page: Page, cache: string
const errors: string[] = []
const audit = process.env.RENDER_AUDIT_DIR

before(async () => {
  cache = await mkdtemp(join(tmpdir(), 'zhanyuan-render-'))
  vite = await createServer({
    cacheDir: cache, logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null },
    plugins: [{
      name: 'render-probe',
      resolveId(id) { if (id === '/render-probe.js') return id },
      load(id) {
        if (id === '/render-probe.js')
          return 'export * as T from "three"; export {View} from "/src/view.ts"; export {centerX} from "/src/route.ts"'
      }
    }]
  })
  const http = vite.httpServer!
  await new Promise<void>((resolve, reject) => http.once('error', reject).listen(0, '127.0.0.1', resolve))
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
    args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--mute-audio'] : ['--mute-audio']
  })
  page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 2 })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error' || /framebuffer.*incomplete|incomplete.*framebuffer|GL_INVALID_/i.test(m.text()))
      errors.push(m.text())
  })
  await page.goto('http://127.0.0.1:' + (http.address() as AddressInfo).port)
  await page.waitForFunction(() => window.__ZHANYUAN_DEBUG__?.getState().ready, undefined, { timeout: 90000 })
  await page.evaluate(async () => {
    const { T, View, centerX } = await import(new URL('/render-probe.js', location.href).href)
    const d = window.__ZHANYUAN_DEBUG__
    d.reset({ stage: 1 })
    d.setReviewHUD(false)
    let view!: View
    const draw = View.prototype.draw
    View.prototype.draw = function (...args: Parameters<View['draw']>) { view = this; return draw.apply(this, args) }
    try { d.renderFrame() } finally { View.prototype.draw = draw }
    const gl = view.renderer.getContext()
    window.renderProbe = {
      T, view, film: Reflect.get(view, 'film'), centerX, pixels() {
        const data = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, data)
        return data
      }
    }
  })
  if (audit) await mkdir(audit, { recursive: true })
})

after(async () => {
  try { await browser?.close() } finally {
    await vite?.close()
    if (cache) await rm(cache, { recursive: true, force: true })
  }
  assert.deepEqual(errors, [])
})

test('Retina film resolves at 1.68 DPR and the PMREM lights polished and rough metal from opposite hemispheres', async () => {
  const evidence = await page.evaluate(() => {
    const { T, view } = window.renderProbe, renderer = view.renderer
    const env = view.scene.environment!, scene = new T.Scene()
    scene.environment = env
    scene.environmentIntensity = view.scene.environmentIntensity
    const camera = new T.OrthographicCamera(-2.4, 2.4, 1.2, -1.2, .1, 10)
    camera.position.z = 4
    const w = 480, h = 240, target = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType })
    const geometry = new T.SphereGeometry(1, 96, 64)
    const spheres = [.12, .45].map((roughness, i) => {
      const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ metalness: 1, roughness }))
      mesh.position.x = i ? 1.18 : -1.18
      scene.add(mesh)
      return mesh
    })
    try {
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      const data = new Uint16Array(w * h * 4)
      renderer.readRenderTargetPixels(target, 0, 0, w, h, data)
      const rgb = (x: number, y: number) => [0, 1, 2].map(i => T.DataUtils.fromHalfFloat(data[4 * (y * w + x) + i]))
      const probes = spheres.map(sphere => {
        // For an orthographic camera the half vector projects a known reflection direction onto the sphere.
        const sample = (x: number, y: number, z: number) => {
          const normal = new T.Vector3(x, y, z).normalize().add(new T.Vector3(0, 0, 1)).normalize()
          const u = Math.floor(w / 2 + (sphere.position.x + normal.x) * 100), v = Math.floor(h / 2 + normal.y * 100)
          const taps = [rgb(u, v), rgb(u - 1, v), rgb(u + 1, v), rgb(u, v - 1), rgb(u, v + 1)]
          return [0, 1, 2].map(i => taps.reduce((sum, c) => sum + c[i], 0) / taps.length)
        }
        return {
          moon: sample(.42, .66, -.88), left: sample(-.85, -.32, .38),
          right: sample(.9, -.29, -.2), snow: sample(0, -1, 0)
        }
      })
      let highlights = 0, white = 0
      for (let y = 8; y < h - 8; y += 2) for (let x = 8; x < w - 8; x += 2) {
        const dx = Math.abs((x + .5 - w / 2) / 100) - 1.18, dy = (y + .5 - h / 2) / 100
        if (dx * dx + dy * dy > .99 ** 2) continue
        const c = rgb(x, y), peak = Math.max(...c)
        if (peak < .20) continue
        highlights++
        if (Math.min(...c) > .92 * peak) white++
      }
      const moon: Three.DirectionalLight = Reflect.get(view, 'moon')
      return {
        probes, highlights, white, prefiltered: env.isPMREMTexture && env.type === T.HalfFloatType,
        name: env.name, ratio: renderer.getPixelRatio(), viewport: [innerWidth, innerHeight],
        resolution: [renderer.domElement.width, renderer.domElement.height], shadow: moon.shadow.mapSize.toArray(),
        softPCF: renderer.shadowMap.type === T.PCFShadowMap && moon.shadow.radius > 1
      }
    } finally {
      renderer.setRenderTarget(null)
      target.dispose()
      geometry.dispose()
      spheres.forEach(sphere => sphere.material.dispose())
    }
  })
  console.log(JSON.stringify({ metal: evidence.probes }))
  assert.equal(evidence.ratio, 1.68)
  assert.deepEqual(evidence.resolution, evidence.viewport.map(n => Math.floor(n * 1.68)))
  assert.ok(evidence.prefiltered && evidence.softPCF)
  assert.deepEqual(evidence.shadow, [2048, 2048])
  assert.match(evidence.name, /断刃关/)
  assert.ok(evidence.highlights > 200 && evidence.white / evidence.highlights < .01)
  for (const { moon, left, right, snow } of evidence.probes) {
    assert.ok(moon[2] > moon[0] * 1.45 && moon[2] > snow[2] * 2, JSON.stringify(evidence.probes))
    for (const fire of [left, right])
      assert.ok(fire[0] > fire[1] * 1.2 && fire[1] > fire[2] * 1.12, JSON.stringify(evidence.probes))
  }
})

test('live combat sustains a 60 Hz frame budget at 1080p and in a full-HD Retina viewport', async () => {
  for (const viewport of [{ width: 1143, height: 643 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(viewport)
    for (const stage of [1, 2, 3] as const) {
      const sample = await page.evaluate(async stage => {
        const { view } = window.renderProbe, d = window.__ZHANYUAN_DEBUG__
        d.reset({ stage, seed: 7319 })
        d.renderFrame()
        d.resume()
        let draws = 0
        const rendered = view.scene.onAfterRender
        view.scene.onAfterRender = function (...args) {
          if (args[2] === view.camera) draws++
          rendered.apply(this, args)
        }
        let frames: number[]
        try {
          frames = await new Promise<number[]>(resolve => {
            let last = 0, warmup = 0, stable = 0, lastRatio = view.renderer.getPixelRatio()
            const times: number[] = []
            const frame = (now: number) => {
              if (warmup < 180 || (stable < 90 && warmup < 300 && !times.length)) {
                const ratio = view.renderer.getPixelRatio()
                stable = ratio === lastRatio ? stable + 1 : 0
                lastRatio = ratio
                warmup++
                draws = 0
              } else times.push(now - last)
              last = now
              if (times.length === 360) resolve(times)
              else requestAnimationFrame(frame)
            }
            requestAnimationFrame(frame)
          })
        } finally { view.scene.onAfterRender = rendered }
        const ms = frames.reduce((sum, v) => sum + v, 0) / frames.length
        frames.sort((a, b) => a - b)
        const gl = view.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info')
        return {
          stage, draws, fps: 1000 / ms, median: frames[180], p95: frames[342], renderer: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
          ratio: view.renderer.getPixelRatio(), size: [gl.drawingBufferWidth, gl.drawingBufferHeight], phase: d.getState().phase
        }
      }, stage)
      console.log({ combatCadence: sample })
      if (viewport.width === 1143) assert.deepEqual(sample.size, [1920, 1080])
      else assert.ok(sample.ratio >= 1 && sample.ratio <= 1.68, JSON.stringify(sample))
      assert.deepEqual(sample.size, [Math.floor(viewport.width * sample.ratio), Math.floor(viewport.height * sample.ratio)])
      assert.equal(sample.phase, 'battle')
      assert.equal(sample.draws, 360)
      assert.ok(sample.fps >= 58 && sample.median <= 16.9 && sample.p95 < 19, JSON.stringify(sample))
    }
  }
})

test('paired depth rays leave a receding plane clean and darken a stone plinth at its right-angle contact', async () => {
  await page.setViewportSize({ width: 512, height: 384 })
  const r = await page.evaluate(() => {
    const { T, view, film, pixels } = window.renderProbe
    window.__ZHANYUAN_DEBUG__.setCaptureResolution()
    const w = 512, h = 384, scene = new T.Scene(), camera = new T.PerspectiveCamera(45, w / h, .09, 320)
    // Lift the fixture above the ground fog to isolate the depth response in the displayed sRGB frame.
    camera.position.set(0, 82.6, 5.1)
    camera.lookAt(0, 80.25, 0)
    camera.updateMatrixWorld()
    const mat = new T.MeshBasicMaterial({ color: new T.Color().setRGB(.125, .135, .15) })
    const floor = new T.Mesh(new T.PlaneGeometry(25, 30), mat)
    floor.rotation.x = -Math.PI / 2
    floor.position.y = 80
    const block = new T.Mesh(new T.BoxGeometry(1.6, 1.5, 1.6), mat)
    block.position.y = 80.75
    scene.add(floor, block)
    const shot = () => {
      film.render(view.renderer, scene, camera, [], 2, new T.Vector4(), false, 0)
      return pixels()
    }
    const luma = (a: Uint8Array, i: number) => a[i] * .2126 + a[i + 1] * .7152 + a[i + 2] * .0722
    const change = (reference: Uint8Array, shaded: Uint8Array, x: number, y: number) => {
      const i = 4 * (y * w + x)
      return 1 - luma(shaded, i) / luma(reference, i)
    }
    const seam = new T.Vector3(0, 80, .8).project(camera)
    const row = Math.floor((seam.y + 1) * h / 2 - .5)
    const strip = (ref: Uint8Array, shot: Uint8Array, offset: number) => {
      let sum = 0, n = 0
      for (let x = 232; x <= 280; x++) for (let dy = 0; dy < 2; dy++) { sum += change(ref, shot, x, row - offset - dy); n++ }
      return sum / n
    }
    try {
      block.visible = false
      mat.depthWrite = false
      const reference = shot()
      mat.depthWrite = true
      const flat = shot(), ramp: number[] = []
      for (let y = 18; y < 230; y += 3) for (let x = 24; x < w - 24; x += 4) ramp.push(Math.abs(change(reference, flat, x, y)))
      ramp.sort((a, b) => a - b)
      block.visible = true
      const stone = shot()
      mat.color.setRGB(1.5, 1.2, .85)
      const bright = shot()
      mat.depthWrite = false
      const brightReference = shot()
      return {
        flatP99: ramp[Math.floor(ramp.length * .99)], seam: strip(flat, stone, 0),
        away: strip(flat, stone, 18), emissive: strip(brightReference, bright, 0)
      }
    } finally { floor.geometry.dispose(); block.geometry.dispose(); mat.dispose() }
  })
  console.log({ contact: r })
  assert.ok(r.flatP99 < .02 && Math.abs(r.away) < .02, JSON.stringify(r))
  assert.ok(r.seam >= .14 && Math.abs(r.emissive) < .01, JSON.stringify(r))
})

test('directional AA reduces diagonal edge-position variance and CAS retains mid-frequency relief', async () => {
  await page.setViewportSize({ width: 384, height: 256 })
  const r = await page.evaluate(() => {
    const { T, view, film, pixels } = window.renderProbe, renderer = view.renderer
    window.__ZHANYUAN_DEBUG__.setCaptureResolution()
    const w = 384, h = 256, scene = new T.Scene(), cam = new T.PerspectiveCamera(45, w / h, .09, 320)
    const chart = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
      uniforms: { slope: { value: 0 }, mode: { value: 0 } }, depthWrite: false,
      vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `uniform float slope,mode;
        void main() {
          float edge=128.37+slope*(gl_FragCoord.x-192.);
          float c=mix(.045,.59,step(edge,gl_FragCoord.y));
          if(mode==1.) c=.22+.025*cos((gl_FragCoord.x-.5)*1.5707963);
          if(mode==2.) c=.245;
          if(mode==3.) c=.195;
          gl_FragColor=vec4(vec3(c),1.);
        }`
    }))
    chart.frustumCulled = false
    scene.add(chart)
    const shot = (mode: number) => {
      chart.material.uniforms.mode.value = mode
      film.render(renderer, scene, cam, [], 0, new T.Vector4(), false, 0)
      return pixels()
    }
    const variance = (slope: number, green: (x: number, y: number) => number) => {
      const residual: number[] = []
      for (let x = 16; x < w - 16; x++) {
        const line = 128.37 + slope * (x + .5 - 192), y0 = Math.floor(line) - 5
        const threshold = (green(x, y0) + green(x, y0 + 10)) * .5
        for (let y = y0 + 1; y <= y0 + 10; y++) {
          const a = green(x, y - 1), b = green(x, y)
          if (b >= threshold && a < threshold) {
            residual.push(y - .5 + (threshold - a) / (b - a) - line)
            break
          }
        }
      }
      if (residual.length !== w - 32) throw new Error('Diagonal edge left the probe')
      const mean = residual.reduce((a, b) => a + b) / residual.length
      return residual.reduce((sum, x) => sum + (x - mean) ** 2, 0) / residual.length
    }
    try {
      const source: Three.WebGLRenderTarget = Reflect.get(film, 'source')
      const edges = [.127, .314, -.437].map(slope => {
        chart.material.uniforms.slope.value = slope
        const resolved = shot(0), raw = new Uint16Array(w * h * 4)
        renderer.readRenderTargetPixels(source, 0, 0, w, h, raw)
        return {
          slope, raw: variance(slope, (x, y) => T.DataUtils.fromHalfFloat(raw[4 * (y * w + x) + 1])),
          resolved: variance(slope, (x, y) => resolved[4 * (y * w + x) + 1])
        }
      })
      const relief = shot(1), peak = shot(2), trough = shot(3)
      let detail = 0, reference = 0
      for (let y = 64; y < 192; y += 3) for (let x = 32; x < w - 32; x += 4) {
        const i = 4 * (y * w + x) + 1
        detail += relief[i] - relief[i + 8]
        reference += peak[i] - trough[i + 8]
      }
      return { edges, microcontrast: detail / reference }
    } finally { chart.geometry.dispose(); chart.material.dispose() }
  })
  console.log(JSON.stringify({ diagonal: r }))
  for (const edge of r.edges)
    assert.ok(edge.raw > .07 && edge.resolved < .65 * edge.raw, JSON.stringify(r))
  assert.ok(r.microcontrast > 1.005 && r.microcontrast < 1.16, JSON.stringify(r))
})

test('the unshadowed rim follows the actor and smoothly turns from moon silver to dawn gold', async () => {
  const states = await page.evaluate(() => {
    const { view } = window.renderProbe, d = window.__ZHANYUAN_DEBUG__
    const rim: Three.DirectionalLight = Reflect.get(view, 'rimLight')
    return [0, 80, 140, 200, 310, 574].map(tick => {
      d.reset({ stage: 3, initialState: { phase: tick === 574 ? 'victory' : 'ending', sceneTick: tick, frame: tick } })
      d.renderFrame()
      const hero = view.frameSubjects().student.world, target = rim.target.position
      const ray = rim.position.clone().sub(target), eye = view.camera.position.clone().sub(target)
      return {
        colour: rim.color.toArray(), tracking: Math.hypot(target.x - hero[0], target.z - hero[2]),
        rear: ray.x * eye.x + ray.z * eye.z < 0 && ray.y > 0, shadow: rim.castShadow
      }
    })
  })
  assert.ok(states.every(s => s.rear && !s.shadow && s.tracking < .001))
  const warmth = states.map(s => s.colour[0] - s.colour[2])
  assert.ok(warmth[0] < 0 && warmth[4] > 0 && warmth[4] === warmth[5])
  for (let i = 1; i <= 4; i++) assert.ok(warmth[i] > warmth[i - 1] && warmth[i] - warmth[i - 1] < .5)
})

test('the road, broken bridge, hall and opened gate render into complete single-sample 1080p framebuffers', async () => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.evaluate(() => window.__ZHANYUAN_DEBUG__.setCaptureResolution())
  for (const shot of ['road', 'bridge', 'hall', 'dawn'] as const) {
    const r = await page.evaluate(({ shot, capture }) => {
      const { view, film, centerX } = window.renderProbe, d = window.__ZHANYUAN_DEBUG__
      const stage = shot === 'road' ? 1 : shot === 'bridge' ? 2 : 3
      const z = [0, 37.8, 4.2, -34.5][stage], s = d.reset({ stage, seed: 7319 })
      const player = { ...s.player, x: centerX(z) - (shot === 'road' ? 2.2 : .65), z, facing: Math.PI }
      const enemies = shot === 'road' ? [{ ...s.enemies[0], x: centerX(36) - 3.65, z: 35.4 }] :
        s.enemies.map((e, i) => ({ ...e, x: centerX(z - 4) + .6 + i * 1.1, z: z - 4.3 - i * 1.5 }))
      d.reset({
        stage, initialState: {
          player, enemies, frame: 431, seed: 7319, ...(shot === 'dawn'
            ? { phase: 'ending', sceneTick: 431, gateOpen: 1 } : {})
        }
      })
      d.setCameraPreset(shot === 'bridge' ? 'bridge' : shot === 'dawn' ? 'auto' : 'overview')
      d.renderFrame()
      // Draw the same production camera and time with the game's cinematic sprite suppression.
      view.scene.userData.hideCombatHUD = true
      view.draw(d.getState(), 431 / 60, true)
      const renderer = view.renderer, gl = renderer.getContext() as WebGL2RenderingContext
      const source: Three.WebGLRenderTarget = Reflect.get(film, 'source')
      const center = new Uint8Array(4)
      gl.readPixels(960, 540, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, center)
      const image = capture ? renderer.domElement.toDataURL('image/png').split(',')[1] : undefined
      const complete = [source, ...Reflect.get(film, 'bloom')].every(target => {
        renderer.setRenderTarget(target)
        return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
      })
      renderer.setRenderTarget(null)
      return {
        image, complete, error: gl.getError(), webgl2: gl instanceof WebGL2RenderingContext,
        samples: source.samples, depth: !!source.depthTexture, size: [gl.drawingBufferWidth, gl.drawingBufferHeight],
        drawn: Math.max(...center.subarray(0, 3))
      }
    }, { shot, capture: !!audit })
    assert.ok(r.webgl2 && r.complete && r.depth && r.drawn > 8, shot)
    assert.equal(r.error, 0, shot)
    assert.equal(r.samples, 0)
    assert.deepEqual(r.size, [1920, 1080])
    if (audit && r.image) await writeFile(join(audit, shot + '.png'), r.image, 'base64')
  }
})
