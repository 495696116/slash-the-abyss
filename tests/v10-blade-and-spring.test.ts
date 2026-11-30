import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import type * as Three from 'three'
import type { Effects } from '../src/effects.ts'
import type { Figure } from '../src/figures.ts'
import type { Effect, World } from '../src/types.ts'

type Surface = Three.Mesh<Three.BufferGeometry, Three.ShaderMaterial>
interface Fixture {
  T: typeof Three
  fx: Effects
  hero: Figure
  partner: Figure
  world: World
  scene: Three.Scene
  cam: Three.PerspectiveCamera
  renderer: Three.WebGLRenderer
  groundY: (x: number, z: number) => number
  attack: (type: string, cut?: number, id?: number) => Effect
  draw: () => void
  pixels: (camera?: Three.Camera) => Float32Array
  dispose: () => void
}
declare global {
  interface Window {
    bladeSpring: Fixture
  }
}
let server: ViteDevServer, browser: Browser, page: Page, cache: string
const errors: string[] = []

before(async () => {
  cache = await mkdtemp(join(tmpdir(), 'v10-blade-spring-'))
  server = await createServer({
    configFile: false,
    appType: 'custom',
    logLevel: 'error',
    cacheDir: cache,
    define: { __PACKAGED_MODELS__: JSON.stringify(['C01', 'C01-walk', 'C01-run', 'W01']) },
    server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null },
    optimizeDeps: {
      noDiscovery: true,
      include: ['three', 'three/addons/loaders/GLTFLoader.js', 'three/addons/utils/SkeletonUtils.js']
    },
    plugins: [
      {
        name: 'blade-spring-fixture',
        resolveId(id) {
          if (id === '/fixture/three.js') return id
        },
        load(id) {
          if (id === '/fixture/three.js') return 'export * from "three"'
        },
        configureServer(s) {
          s.middlewares.use('/fixture.html', (_, res) => {
            res.setHeader('Content-Type', 'text/html')
            res.end(
              '<!doctype html><link rel="icon" href="data:,"><title>Blade and skin GPU measurements</title><script type="module" src="/@vite/client"></script>'
            )
          })
        }
      }
    ]
  })
  const http = server.httpServer!
  await new Promise<void>((resolve, reject) => http.once('error', reject).listen(0, '127.0.0.1', resolve))
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
    args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : []
  })
  page = await browser.newPage()
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', msg => {
    if (msg.type() === 'error' || /GL_INVALID|WebGL.*(?:warning|error)/i.test(msg.text())) errors.push(msg.text())
  })
  await page.goto('http://127.0.0.1:' + (http.address() as AddressInfo).port + '/fixture.html')
  await page.evaluate(async () => {
    const T: typeof Three = await import('/fixture/three.js')
    const { Effects } = await import('/src/effects.ts'),
      { Figure } = await import('/src/figures.ts')
    const { Combat } = await import('/src/combat.ts'),
      { AssetRegistry } = await import('/src/assets.ts')
    const { catalog } = await import('/src/library.ts'),
      { groundY } = await import('/src/route.ts')
    const fx = new Effects(),
      registry = new AssetRegistry(),
      hero = new Figure('student'),
      partner = new Figure('student')
    await Promise.all([registry.discover(), fx.load((await catalog).textures, new Map())])
    registry.register(hero)
    registry.register(partner)
    const world: World = new Combat().reset({ stage: 1, seed: 73 })
    Object.assign(world.player, { x: 2, z: 25, facing: 0 })
    world.enemies.length = 1
    Object.assign(world.enemies[0], { x: 2, z: 25, facing: 0, mode: 'idle', parryWindow: 0 })
    world.effects = []
    const scene = new T.Scene(),
      cam = new T.PerspectiveCamera(38, 1, 0.05, 60)
    cam.position.set(4.35, groundY(2, 25) + 3.5, 29.2)
    cam.lookAt(2, groundY(2, 25) + 0.9, 25.5)
    cam.updateMatrixWorld()
    scene.add(fx.root)
    const renderer = new T.WebGLRenderer()
    renderer.setSize(256, 256)
    if (!(renderer.getContext() instanceof WebGL2RenderingContext)) throw Error('WebGL2 unavailable')
    if (!renderer.extensions.has('EXT_color_buffer_float')) throw Error('HDR readback unavailable')
    const rt = new T.WebGLRenderTarget(256, 256, { type: T.HalfFloatType })
    const figures = new Map([
      [world.player.id, hero],
      [world.enemies[0].id, partner]
    ])
    const draw = () => {
      fx.update(world, world.frame / 60, cam, figures)
      scene.updateMatrixWorld(true)
    }
    const pixels = (camera: Three.Camera = cam) => {
      renderer.setRenderTarget(rt)
      renderer.render(scene, camera)
      const half = new Uint16Array(256 * 256 * 4)
      renderer.readRenderTargetPixels(rt, 0, 0, 256, 256, half)
      renderer.setRenderTarget(null)
      return Float32Array.from(half, T.DataUtils.fromHalfFloat)
    }
    const attack = (type: string, cut?: number, id = 1): Effect => ({
      id,
      type,
      cut,
      x: 2,
      z: 25,
      angle: 0,
      age: 5,
      life: type === 'enemySlash' ? 19 : 33,
      size: type === 'slash' ? 1.9 : 2.4,
      owner: world.player.id,
      hue: 44
    })
    hero.pose(world.player, 0)
    const dispose = () => {
      fx.clear()
      rt.dispose()
      renderer.dispose()
    }
    window.bladeSpring = { T, fx, hero, partner, world, scene, cam, renderer, groundY, attack, draw, pixels, dispose }
  })
})
after(async () => {
  try {
    await page?.evaluate(() => window.bladeSpring?.dispose())
  } finally {
    try {
      await browser?.close()
    } finally {
      await server?.close()
      if (cache) await rm(cache, { recursive: true, force: true })
    }
  }
  assert.deepEqual(errors, [])
})

test('linear HDR readback resolves steel, ice and gold with a separate 35% longer ink stroke', async t => {
  const rows = await page.evaluate(() => {
    const { T, fx, world, cam, scene, groundY, attack, draw, pixels } = window.bladeSpring
    const grazing = cam.clone()
    grazing.position.set(-1.7, groundY(2, 25) + 1.15, 27.6)
    grazing.lookAt(2, groundY(2, 25) + 0.97, 25.4)
    grazing.updateMatrixWorld()
    const rows = []
    for (const [type, cut] of [
      ['slash', 1],
      ['slash', 2],
      ['slash', 3],
      ['heavySlash', 0],
      ['execute'],
      ['enemySlash']
    ] as const) {
      fx.clear()
      const e = attack(type, cut)
      world.effects = [e]
      draw()
      const root = fx.root.getObjectByName(type + '-1')!
      const ink = root.getObjectByName('blade-ink') as Surface,
        edge = root.getObjectByName('blade-edge') as Surface
      const silk = root.getObjectByName('blade-silk') as Surface
      let peak = 0,
        lit = 0,
        red = 0,
        blue = 0
      for (const age of [1, 3, 6, 10, 14]) {
        e.age = age
        draw()
        for (const camera of [cam, grazing]) {
          const px = pixels(camera)
          for (let i = 0; i < px.length; i += 4) {
            peak = Math.max(peak, px[i], px[i + 1], px[i + 2])
            if (Math.max(px[i], px[i + 2]) > 0.12) {
              lit++
              red += px[i]
              blue += px[i + 2]
            }
          }
        }
      }
      e.age = edge.material.userData.seconds * 60 + 0.5
      draw()
      const background = scene.background
      scene.background = new T.Color(0.55, 0.62, 0.67)
      const afterglow = pixels()
      ink.visible = false
      const bare = pixels()
      ink.visible = true
      scene.background = background
      let inkPixels = 0
      for (let i = 0; i < bare.length; i += 4) if (bare[i] - afterglow[i] > 0.035) inkPixels++
      const vertices = edge.geometry.getAttribute('position')
      let outerRadius = 0
      for (let i = 0; i < vertices.count; i++)
        outerRadius = Math.max(outerRadius, Math.hypot(vertices.getX(i), vertices.getZ(i)))
      rows.push({
        type,
        cut,
        peak,
        lit,
        red,
        blue,
        inkPixels,
        outerRadius,
        seconds: ink.material.userData.seconds / edge.material.userData.seconds,
        layers:
          ink.material.blending === T.NormalBlending &&
          [silk, edge].every(m => m.material.blending === T.AdditiveBlending),
        remaining: [ink.material.uniforms.age.value, edge.material.uniforms.age.value]
      })
    }
    return rows
  })
  t.diagnostic('Maximum linear HDR sample across six cuts: ' + Math.max(...rows.map(r => r.peak)).toFixed(4))
  for (const r of rows) {
    assert.ok(r.layers && Math.abs(r.seconds - 1.35) < 1e-7 && r.remaining[0] < 1 && r.remaining[1] === 1)
    assert.ok(r.peak > 1 && r.peak <= 2.3 && r.lit > 150, JSON.stringify(r))
    assert.ok(r.inkPixels > 12, JSON.stringify(r))
    assert.ok(r.type === 'slash' ? r.blue > r.red : r.red > r.blue, JSON.stringify(r))
  }
  assert.ok(rows[2].outerRadius > rows[0].outerRadius && rows[3].outerRadius > rows[2].outerRadius)
})

test('the cut mark and the spray leave posed skin along the measured world-space W01 tip tangent', async () => {
  const result = await page.evaluate(() => {
    const { T, world, hero, partner, fx, cam, renderer, scene, attack, draw } = window.bladeSpring
    fx.clear()
    const actor = { ...world.player, mode: 'light' as const, combo: 1, duration: 27, facing: 0.74 }
    const defender = {
      ...world.enemies[0],
      kind: 'student' as const,
      mode: 'guard' as const,
      x: actor.x + 0.56,
      z: actor.z + 0.74
    }
    for (let i = 0; i <= 12; i++) {
      actor.age = i
      hero.pose(actor, i / 60, false, false, false, i, true)
      partner.pose(defender, i / 60, false, false, false, i, true)
    }
    const e = attack('bladeImpact', 1, 73)
    Object.assign(e, {
      owner: defender.id,
      source: actor.id,
      angle: actor.facing,
      age: 1,
      damage: 15,
      x: defender.x,
      z: defender.z
    })
    world.effects = [e]
    draw()
    renderer.render(scene, cam)
    const contact = fx.impactEvidence(e.id)!,
      tangent = hero.bladeTravel.clone().normalize()
    const spray = fx.root.getObjectByName('metalSparks') as Surface
    const scar = fx.root.getObjectByName('contact-cut') as Surface
    const velocity = spray.geometry.getAttribute('velocity'),
      v = new T.Vector3()
    const direction = (axis: Three.Vector3) => axis.transformDirection(spray.matrixWorld).dot(tangent)
    let minDot = 1
    for (let i = 0; i < velocity.count; i += 6) minDot = Math.min(minDot, direction(v.fromBufferAttribute(velocity, i)))
    const origin = new T.Vector3().fromArray(contact.point)
    const anchor = scar.getWorldPosition(v).distanceTo(origin)
    partner.root.position.x += 0.36
    e.age++
    draw()
    const sparkDrift = spray.getWorldPosition(v).distanceTo(origin)
    const recoilError = scar.getWorldPosition(v).distanceTo(origin.clone().add(new T.Vector3(0.36, 0, 0)))
    return {
      skinned: contact.skinned,
      sparks: contact.sparks,
      minDot,
      anchor,
      sparkDrift,
      recoilError,
      measured: new T.Vector3().fromArray(contact.tangent).dot(tangent),
      scar: direction(scar.material.uniforms.cutAxis.value.clone())
    }
  })
  assert.ok(
    result.skinned && result.sparks >= 24 && result.minDot > 0.82 && result.anchor < 1e-6,
    JSON.stringify(result)
  )
  assert.ok(result.measured > 0.99999 && result.scar > 0.99999)
  assert.ok(result.sparkDrift < 1e-6 && result.recoilError < 1e-6, JSON.stringify(result))
})

test('terrain-conforming threat ink carries a measurable advancing gold front, the windup flash and the execution window', async () => {
  const read = await page.evaluate(() => {
    const { T, fx, world, draw, pixels, groundY } = window.bladeSpring
    fx.clear()
    world.effects = []
    const a = world.enemies[0]
    Object.assign(a, { mode: 'windup', age: 30, duration: 100, facing: 0.74, x: 4.2, z: 19, y: 0.24 })
    const eye = new T.OrthographicCamera(-3.3, 3.3, 3.3, -3.3, 0.1, 20)
    eye.position.set(a.x, groundY(a.x, a.z) + 9, a.z)
    eye.up.set(0, 0, -1)
    eye.lookAt(a.x, 0, a.z)
    eye.updateMatrixWorld()
    const point = new T.Vector3()
    let terrainError = 0
    const fronts: number[] = []
    for (const progress of [0.3, 0.9, 1]) {
      a.age = progress * a.duration
      draw()
      const floor = fx.root.getObjectByName('charge-ground') as Surface
      const pos = floor.geometry.getAttribute('position')
      for (let i = 0; i < pos.count; i++) {
        floor.localToWorld(point.fromBufferAttribute(pos, i))
        terrainError = Math.max(terrainError, Math.abs(point.y - groundY(point.x, point.z) - 0.084))
      }
      const px = pixels(eye)
      let best = -1,
        radius = 0
      for (let j = 10; j < 100; j++) {
        const r = 0.23 + ((2.67 - 0.23) * j) / 100
        point.set(a.x + r * Math.sin(a.facing), 0, a.z + r * Math.cos(a.facing)).project(eye)
        const at = (Math.floor((point.y + 1) * 128) * 256 + Math.floor((point.x + 1) * 128)) * 4
        // Yellow-green energy separates the progress filament from the cinnabar fill.
        const gold = px[at + 1] * (1 + 0.2 * px[at + 2])
        if (gold > best) {
          best = gold
          radius = j / 100
        }
      }
      fronts.push(radius)
    }
    const glints = (['windup', 'cast'] as const).map(mode => {
      a.mode = mode
      const at = mode === 'cast' ? 32 : 100
      return [0, at - 13.2, at + 1].map(age => {
        a.age = age
        draw()
        return (fx.root.getObjectByName('danger-glint') as Surface).material.uniforms.age.value
      })
    })
    a.duration = 53
    const releasePixels = [32, 44].map(age => {
      a.age = age
      draw()
      const px = pixels(eye),
        r = 0.23 + 0.963 * (4.15 - 0.23)
      point.set(a.x + Math.sin(a.facing) * r, 0, a.z + Math.cos(a.facing) * r).project(eye)
      return px[(Math.floor((point.y + 1) * 128) * 256 + Math.floor((point.x + 1) * 128)) * 4 + 1]
    })
    Object.assign(a, { mode: 'stun', parryWindow: 51 })
    world.frame = 120
    draw()
    const chest = fx.root.getObjectByName('execution-chest') as Surface
    const ground = fx.root.getObjectByName('execution-ground') as Surface
    const opened = chest.material.uniforms.age.value
    world.frame += 8
    a.parryWindow -= 8
    draw()
    const chestAge = chest.material.uniforms.age.value,
      floorAge = ground.material.uniforms.age.value
    const height = chest.position.y - groundY(a.x, a.z) - a.y
    const lockedPixels = pixels(eye).filter((v, i) => i % 4 === 0 && v > 0.5).length
    a.parryWindow = 0
    draw()
    const expired = !fx.root.getObjectByName('execution-chest')
    a.parryWindow = 5
    a.hp = 0
    draw()
    const dead = !fx.root.getObjectByName('execution-ground')
    a.hp = 100
    a.mode = 'windup'
    world.ruleset = '1.1'
    draw()
    const legacy = !(fx.root.getObjectByName('charge-ground') || fx.root.getObjectByName('execution-chest'))
    world.ruleset = '2.0'
    Object.assign(a, { mode: 'idle', parryWindow: 0 })
    return {
      fronts,
      terrainError,
      glints,
      releasePixels,
      opened,
      chestAge,
      floorAge,
      height,
      lockedPixels,
      expired,
      dead,
      legacy
    }
  })
  assert.ok(
    read.terrainError < 1e-5 && read.fronts.every((v, i) => Math.abs(v - [0.315, 0.87, 0.963][i]) < 0.043),
    JSON.stringify(read)
  )
  for (const [before, flash, after] of read.glints) assert.ok(flash > 0.9 && before < 0.25 && after === 0)
  assert.ok(read.releasePixels[0] > 0.25 && read.releasePixels[1] < 0.03, JSON.stringify(read.releasePixels))
  assert.ok(read.opened === 0 && read.chestAge === 8 / 60 && read.chestAge === read.floorAge)
  assert.ok(Math.abs(read.height - 1.15) < 1e-6 && read.lockedPixels > 15 && read.expired && read.dead && read.legacy)
})

test('a live bolt changes owner in place and gains a gold core and cyan lightning without recolouring its neighbour', async () => {
  const result = await page.evaluate(() => {
    const { T, fx, world, draw, pixels, groundY } = window.bladeSpring
    fx.clear()
    world.effects = []
    Object.assign(world.enemies[0], { mode: 'idle', parryWindow: 0 })
    const bolt = { id: 19, owner: 'caster', x: 2, z: 25, dx: 0, dz: 1, age: 0 }
    world.orbs = [bolt, { ...bolt, id: 20, x: 12 }]
    const cam = new T.OrthographicCamera(-0.86, 0.86, 0.86, -0.86, 0.1, 10)
    cam.position.set(5, groundY(2, 25) + 1.3, 24.65)
    cam.lookAt(2, groundY(2, 25) + 0.86, 24.65)
    cam.updateMatrixWorld()
    const sample = () => {
      draw()
      const px = pixels(cam)
      let amber = 0,
        lightning = 0
      for (let i = 0; i < px.length; i += 4) {
        if (px[i] > 0.56 && px[i + 1] > 0.22 && px[i + 2] < px[i + 1] * 0.7) amber++
        if (px[i + 2] > 0.37 && px[i + 2] > px[i] * 1.13) lightning++
      }
      return [amber, lightning]
    }
    const before = sample(),
      original = fx.root.getObjectByName('orb-19')!
    bolt.owner = world.player.id
    bolt.dz = -1
    bolt.z -= 0.69
    const after = sample(),
      sibling = fx.root.getObjectByName('orb-20')!
    const scales = [original.scale.x, sibling.scale.x]
    const same = original === fx.root.getObjectByName('orb-19')
    const returned = original.getObjectByName('parried-lightning')?.visible
    const other = sibling.getObjectByName('hostile-wisp')!.visible && !sibling.getObjectByName('parried-lightning')
    world.orbs = []
    draw()
    return {
      before,
      after,
      scales,
      same,
      other,
      returned,
      released: original.parent === null && sibling.parent === null
    }
  })
  assert.ok(
    result.before[1] === 0 && result.after[1] > 12 && result.after[0] > result.before[0] + 12,
    JSON.stringify(result)
  )
  assert.deepEqual(result.scales, [1.35, 1])
  assert.ok(result.same && result.other && result.returned && result.released)
})

test('the real C01 skin shader displaces the ponytail and hem in world metres, with pinned soles and all 24 bone matrices intact', async () => {
  const read = await page.evaluate(() => {
    const { T, hero, world, cam, scene, renderer } = window.bladeSpring
    const actor = world.player
    Object.assign(actor, { x: 2, z: 25, facing: 0, mode: 'idle', stride: 1 })
    scene.add(hero.root, new T.HemisphereLight(0xe2f2ff, 0x715d49, 2))
    const spring = Reflect.get(hero, 'clothSpring') as {
      offset: { value: Three.Vector2 }
      update: (x: number, z: number, yaw: number, frame: number, t: number) => void
    }
    const offsets: number[] = []
    for (let frame = 1; frame <= 54; frame++) {
      if (frame <= 49) actor.x += 0.11
      actor.stride = frame <= 49 ? 1 : 0
      hero.pose(actor, frame / 60, false, false, false, frame)
      offsets.push(spring.offset.value.x)
    }
    const skin = hero.external!.getObjectByProperty('isSkinnedMesh', true) as Three.SkinnedMesh
    const coat = skin.material as Three.MeshStandardMaterial
    renderer.render(scene, cam)
    const bones = skin.skeleton.bones,
      before = bones.map(b => b.matrix.toArray())

    // Feed sampled vertices of the delivered skin through the coat's installed
    // onBeforeCompile hook. Rasterize the world-space before/after difference into one float texel per vertex.
    const rest = skin.geometry.getAttribute('position'),
      indices = skin.geometry.getAttribute('skinIndex')
    const weights = skin.geometry.getAttribute('skinWeight'),
      source: number[] = []
    for (let i = 0; i < rest.count; i += 23) source.push(i)
    const geometry = new T.BufferGeometry(),
      pos: number[] = [],
      joints: number[] = [],
      influence: number[] = [],
      corners: number[] = []
    source.forEach((i, sample) => {
      for (const [cx, cy] of [
        [0, 0],
        [2, 0],
        [0, 2]
      ]) {
        pos.push(rest.getX(i), rest.getY(i), rest.getZ(i))
        for (let c = 0; c < 4; c++) {
          joints.push(indices.getComponent(i, c))
          influence.push(weights.getComponent(i, c))
        }
        corners.push((2 * (sample + cx)) / source.length - 1, 2 * cy - 1)
      }
    })
    geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(joints, 4))
    geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(influence, 4))
    geometry.setAttribute('sampleClip', new T.Float32BufferAttribute(corners, 2))
    const material = new T.ShaderMaterial({
      blending: T.NoBlending,
      side: T.DoubleSide,
      vertexShader: `#include <common>
        #include <skinning_pars_vertex>
        attribute vec2 sampleClip; varying vec3 delta;
        void main(){
          #include <skinbase_vertex>
          #include <begin_vertex>
          #include <skinning_vertex>
          delta=mat3(modelMatrix)*(transformed-baseline);
          gl_Position=vec4(sampleClip,0.,1.);
        }`,
      fragmentShader: 'varying vec3 delta;void main(){gl_FragColor=vec4(delta,1.);}'
    })
    material.onBeforeCompile = (sh, r) => {
      coat.onBeforeCompile(sh, r)
      sh.vertexShader = sh.vertexShader.replace(
        '#include <skinning_vertex>',
        '#include <skinning_vertex>\n vec3 baseline=transformed;'
      )
    }
    const probe = new T.SkinnedMesh(geometry, material)
    probe.bind(skin.skeleton, skin.bindMatrix)
    probe.matrixAutoUpdate = false
    probe.matrix.copy(skin.matrixWorld)
    probe.frustumCulled = false
    const chart = new T.Scene()
    chart.add(probe)
    const rt = new T.WebGLRenderTarget(source.length, 1, { type: T.FloatType, depthBuffer: false })
    const pixels = new Float32Array(source.length * 4)
    try {
      renderer.setRenderTarget(rt)
      renderer.render(chart, cam)
      renderer.readRenderTargetPixels(rt, 0, 0, source.length, 1, pixels)
    } finally {
      renderer.setRenderTarget(null)
      rt.dispose()
      geometry.dispose()
      material.dispose()
    }
    let hair = 0,
      hem = 0,
      feet = 0,
      face = 0,
      peak = 0,
      covered = 0
    source.forEach((j, i) => {
      const h = rest.getY(j),
        z = rest.getZ(j),
        d = Math.hypot(...pixels.subarray(i * 4, i * 4 + 3))
      if (pixels[i * 4 + 3] === 1) covered++
      if (h > 1.48 && z < -0.09) hair = Math.max(hair, d)
      if (h > 0.35 && h < 0.92) hem = Math.max(hem, d)
      if (h < 0.3) feet = Math.max(feet, d)
      if (h > 1.48 && z > 0.02) face = Math.max(face, d)
      peak = Math.max(peak, d)
    })
    // Once the shoulder stops, inertia continues forward, overshoots and settles.
    for (let frame = 55; frame <= 127; frame++) {
      spring.update(actor.x, actor.z, actor.facing, frame, frame / 60)
      offsets.push(spring.offset.value.x)
    }
    const settled = spring.offset.value.length()
    spring.update(actor.x, actor.z, actor.facing + 0.95, 128, 128 / 60)
    const yaw = spring.offset.value.length()
    spring.update(actor.x + 30, actor.z, actor.facing, 129, 129 / 60)
    const same = bones.every((b, i) => {
      b.updateMatrix()
      return b.matrix.elements.every((n, j) => n === before[i][j])
    })
    hero.root.removeFromParent()
    return {
      hair,
      hem,
      feet,
      face,
      peak,
      same,
      count: bones.length,
      covered,
      samples: source.length,
      settled,
      yaw,
      reset: spring.offset.value.length(),
      offsetRange: [Math.min(...offsets), Math.max(...offsets)],
      running: offsets[48],
      stopping: offsets.slice(49, 60),
      rebound: Math.min(...offsets.slice(69, 95))
    }
  })
  assert.ok(read.count === 24 && read.same && read.samples === read.covered, JSON.stringify(read))
  assert.ok(
    read.hair > 0.035 && read.hem > 0.025 && read.peak <= 0.14001 && read.feet < 1e-6 && read.face < 1e-6,
    JSON.stringify(read)
  )
  assert.ok(read.running < -0.02 && Math.max(...read.stopping) > 0.045 && read.rebound < -0.003, JSON.stringify(read))
  assert.ok(
    read.offsetRange.every(v => Math.abs(v) <= 0.140001) && read.settled < 0.001 && read.yaw > 0.005 && read.reset === 0
  )
})

test('20 live attacks, charge seals, execution rings and returning bolts release each GPU allocation on expiry and on clear', async t => {
  const read = await page.evaluate(() => {
    const { T, fx, world, scene, cam, renderer, attack, draw } = window.bladeSpring
    fx.clear()
    world.effects = []
    world.orbs = []
    const foe = world.enemies[0]
    Object.assign(foe, { x: 2, z: 25, y: 0, hp: 90, mode: 'idle', parryWindow: 0 })
    const resources = () => [
      renderer.info.memory.geometries,
      renderer.info.memory.textures,
      renderer.info.programs!.length
    ]
    const totals: number[][] = [],
      duplicate: number[] = [],
      missed: number[] = []
    for (let i = 0; i <= 20; i++) {
      world.effects = [attack(i % 2 ? 'slash' : 'heavySlash', (i % 3) + 1, 40 + i)]
      world.orbs = [{ id: 60 + i, dx: 1, dz: 0, age: 1, owner: world.player.id, x: 2, z: 25 }]
      Object.assign(foe, { mode: i % 2 ? 'cast' : 'windup', age: 12, duration: 30, parryWindow: 30 })
      world.frame += 2
      draw()
      renderer.render(scene, cam)
      const tracked = new Map<Three.Material | Three.BufferGeometry | Three.Texture, number>()
      const track = (r: Three.Material | Three.BufferGeometry | Three.Texture) => {
        if (tracked.has(r)) return
        tracked.set(r, 0)
        r.addEventListener('dispose', () => tracked.set(r, tracked.get(r)! + 1))
      }
      for (const name of [
        world.effects[0].type + '-' + (40 + i),
        'warning-' + foe.id,
        'execute-' + foe.id,
        'orb-' + (60 + i)
      ]) {
        fx.root.getObjectByName(name)!.traverse(obj => {
          if (!(obj instanceof T.Mesh || obj instanceof T.Points)) return
          track(obj.geometry)
          track(obj.material)
          if (obj.material.uniforms.seals) track(obj.material.uniforms.seals.value)
        })
      }
      if (i % 2 === 0) fx.clear()
      world.effects = []
      world.orbs = []
      Object.assign(foe, { mode: 'idle', parryWindow: 0 })
      draw()
      renderer.render(scene, cam)
      totals.push(resources())
      duplicate.push([...tracked.values()].filter(n => n > 1).length)
      missed.push([...tracked.values()].filter(n => n === 0).length)
    }
    return { totals, duplicate, missed, gl: renderer.getContext().getError() }
  })
  assert.equal(read.gl, 0)
  assert.ok(read.duplicate.every(n => n === 0) && read.missed.every(n => n === 0), JSON.stringify(read))
  for (const row of read.totals) assert.deepEqual(row, read.totals[0])
  t.diagnostic('Geometries / textures / programs after warmup and after 20 cycles: ' + read.totals[0].join(' / '))
})
