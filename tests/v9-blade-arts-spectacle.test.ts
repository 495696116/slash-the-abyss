import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium, type Page, type Browser } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import type * as Three from 'three'
import type { BladeArts } from '../src/blade-arts.ts'
import type { Effect, World } from '../src/types.ts'

type T = typeof Three
type Rig = {
  T: T
  arts: BladeArts
  renderer: Three.WebGLRenderer
  scene: Three.Scene
  camera: Three.PerspectiveCamera
  world: World
  groundY: (x: number, z: number) => number
  bladeRadiance: string
  spell: (type: string, id?: number) => Effect
  draw: (effects: Effect[]) => void
}

declare global {
  interface Window {
    spectacle: Rig
  }
}
let server: ViteDevServer, browser: Browser, page: Page, cache: string
const errors: string[] = []

before(async () => {
  cache = await mkdtemp(join(tmpdir(), 'zhanyuan-blade-test-'))
  server = await createServer({
    configFile: false,
    cacheDir: cache,
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null },
    optimizeDeps: { include: ['three'], entries: [] },
    plugins: [
      {
        name: 'blade-fixture',
        resolveId(id) {
          if (id === '/blade-fixture.js') return id
        },
        load(id) {
          if (id === '/blade-fixture.js')
            return `
          export * as T from "three"
          export { BladeArts } from "/src/blade-arts.ts"
          export { bladeRadiance } from "/src/judgment-sword.ts"
          export { groundY } from "/src/route.ts"`
        },
        configureServer(s) {
          s.middlewares.use('/fixture', (_, res) => {
            res.setHeader('Content-Type', 'text/html')
            res.end('<!doctype html><title>Blade Arts GPU fixture</title>')
          })
        }
      }
    ]
  })
  await server.listen()
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
    args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : []
  })
  page = await browser.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /shader|webgl/i.test(msg.text())) errors.push(msg.text())
  })
  await page.goto(new URL('fixture', server.resolvedUrls!.local[0]).href)
  await page.evaluate(async () => {
    const { T, BladeArts, groundY, bladeRadiance } = await import('/blade-fixture.js')
    const arts = new BladeArts(new T.ConeGeometry(0.12, 1.8, 4), new T.RingGeometry(0.76, 1, 24))
    // A shared, visible mesh exercises the real ghost material and its compilation hook in the pool.
    const figure = new T.Group()
    figure.add(new T.Mesh(new T.BoxGeometry(0.36, 1.35, 0.19)))
    arts.prepareEchoes({
      external: figure,
      afterimage: () => ({ image: figure.clone(), mat: new T.MeshBasicMaterial() })
    })
    const renderer = new T.WebGLRenderer()
    renderer.setSize(160, 96)
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(52, 160 / 96, 0.1, 70)
    camera.position.set(4, 10, 37)
    camera.lookAt(2, 3, 25)
    scene.add(arts.root, new T.HemisphereLight(0xfff0d0, 0x6b8099, 1.6))
    const world = {
      player: { id: 'hero', x: 2, y: 0, z: 26 },
      enemies: [{ id: 'foe', x: 0.9, y: 0.28, z: 24.4 }],
      effects: []
    } as unknown as World
    const spell = (type: string, id = 1): Effect => ({
      id,
      type,
      x: 2.25,
      z: 25.15,
      angle: 0.74,
      age: 38,
      life: 100,
      size: 4.1,
      owner: 'hero',
      hue: 207,
      secondaryHue: 316,
      source: 'hero',
      target: 'foe'
    })
    const draw = (effects: Effect[]) => {
      world.effects = effects
      arts.begin(world)
      for (const e of effects) arts.draw(e, world)
      arts.end()
      scene.updateMatrixWorld(true)
    }
    window.spectacle = { T, arts, renderer, scene, camera, world, groundY, bladeRadiance, spell, draw }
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

test('the eight legacy PBR swords and the eight outer swords follow their comet axes into individual terrain contacts', async () => {
  const result = await page.evaluate(() => {
    const { T, arts, spell, draw, groundY } = window.spectacle
    const e = spell('sword_judgment'),
      m = new T.Matrix4()
    const root = arts.root.getObjectByName('sword_judgment')!
    const pack = (name: string) => root.getObjectByName(name) as Three.InstancedMesh
    const inner = pack('inner-swords'),
      outer = pack('outer-swords'),
      tails = pack('comet-tails'),
      strikes = pack('sword-strikes')
    const axis = (matrix: Three.Matrix4) => new T.Vector3(0, 1, 0).transformDirection(matrix)
    const tip = (mesh: Three.InstancedMesh, index: number) => {
      mesh.getMatrixAt(index, m)
      return new T.Vector3(0, -1, 0).applyMatrix4(m)
    }
    const contacts = []
    for (let i = 0; i < 16; i++) {
      const index = i % 8,
        swords = i < 8 ? inner : outer
      const land = strikes.instanceColor!.getX(i)
      e.age = (land - 0.095) * e.life
      draw([e])
      const first = tip(swords, index)
      const direction = axis(m)
      tails.getMatrixAt(i, m)
      const tailAxis = axis(m)
      const trailLength = new T.Vector3(0, 3.2, 0)
        .applyMatrix4(m)
        .distanceTo(new T.Vector3().setFromMatrixPosition(m))
      e.age += 0.04 * e.life
      draw([e])
      const flight = first.sub(tip(swords, index)).normalize()
      e.age = land * e.life
      draw([e])
      const hit = tip(swords, index),
        radius = Math.hypot(hit.x, hit.z)
      const world = root.localToWorld(hit)
      strikes.getMatrixAt(i, m)
      const point = root.localToWorld(new T.Vector3().setFromMatrixPosition(m))
      contacts.push({
        tilt: T.MathUtils.radToDeg(direction.angleTo(new T.Vector3(0, 1, 0))),
        tangent: flight.dot(direction),
        comet: tailAxis.dot(direction),
        trailLength,
        land,
        radius,
        depth: groundY(world.x, world.z) - world.y,
        offset: Math.hypot(point.x - world.x, point.z - world.z),
        flashHeight: point.y - groundY(point.x, point.z)
      })
    }
    const field = root.getObjectByName('ground-engraving') as Three.Mesh
    const verts = field.geometry.getAttribute('position'),
      v = new T.Vector3()
    let terrainError = 0
    for (let i = 0; i < verts.count; i++) {
      field.localToWorld(v.fromBufferAttribute(verts, i))
      terrainError = Math.max(terrainError, Math.abs(v.y - 0.087 - groundY(v.x, v.z)))
    }
    const pillar = root.getObjectByName('heaven-pillar') as Three.Mesh
    pillar.geometry.computeBoundingBox()
    return {
      counts: [inner.count, outer.count, tails.count, strikes.count],
      legacy: arts.evidence().swords,
      pbr: (inner.material as Three.MeshStandardMaterial).isMeshStandardMaterial,
      finishes: new Set(inner.geometry.getAttribute('finish').array).size,
      height: pillar.geometry.boundingBox!.max.y,
      layers: new Set(pillar.geometry.getAttribute('layer').array).size,
      terrainError,
      contacts
    }
  })
  assert.deepEqual(result.counts, [8, 8, 16, 16])
  assert.deepEqual([result.legacy, result.pbr, result.finishes, result.height, result.layers], [8, true, 8, 9.5, 3])
  assert.ok(result.terrainError < 1e-5)
  assert.equal(new Set(result.contacts.map((p) => p.land)).size, 16)
  result.contacts.forEach((p, i) => {
    assert.ok(p.tilt >= 23.999 && p.tilt <= 30.001)
    assert.ok(p.tangent > 0.99999 && p.comet > 0.99999 && Math.abs(p.trailLength - 3.2) < 1e-5)
    assert.ok(Math.abs(p.radius - 4.1 * 1.86 * (i < 8 ? 0.56 : 0.88)) < 1e-4)
    assert.ok(Math.abs(p.depth - 0.13) < 0.001 && p.offset < 1e-4 && Math.abs(p.flashHeight - 0.095) < 0.001)
  })
})

test('all six casts retain their two forge colours, a caster seal and a terrain residual, including inherited chain colours', async () => {
  const rows = await page.evaluate(() => {
    const { T, arts, spell, draw } = window.spectacle
    const rows = []
    for (const type of [
      'wave_triple',
      'vortex_pull',
      'phantom_clone',
      'frost_nova',
      'meteor_cleave',
      'thunder_chain'
    ]) {
      const e = spell(type, 2),
        arc = spell('arc', 3)
      delete arc.secondaryHue
      draw(type === 'thunder_chain' ? [e, arc] : [e])
      const root = arts.root.children.find((c) => c.visible && c.name === type)!
      const field = root.getObjectByName('ground-engraving') as Three.Mesh<
        Three.BufferGeometry,
        Three.ShaderMaterial
      >
      const colors = (mat: Three.ShaderMaterial) =>
        Object.values({ tint: mat.uniforms.tint, accent: mat.uniforms.accent }).map((u) =>
          (u.value as Three.Color).getHex()
        )
      const primary = new T.Color().setHSL(207 / 360, 0.78, 0.62, T.SRGBColorSpace)
      const second = new T.Color().setHSL(316 / 360, 0.76, 0.76, T.SRGBColorSpace)
      const expected = [primary.getHex(), second.getHex()]
      const crystals = root.getObjectsByProperty('isInstancedMesh', true) as Three.InstancedMesh[]
      const crystalCount = crystals.reduce((n, obj) => n + obj.count, 0)
      const caster = root.getObjectByName('cast-seal')!.getWorldPosition(new T.Vector3())
      const link = arts.root.children.find((c) => c.visible && c.name === 'arc')?.children[0] as
        | Three.Mesh<Three.BufferGeometry, Three.ShaderMaterial>
        | undefined
      rows.push({
        type,
        colors: colors(field.material),
        expected,
        caster: [caster.x, caster.z],
        crystalCount,
        linked: link && colors(link.material)
      })
      draw([])
    }
    return rows
  })
  for (const r of rows) {
    assert.deepEqual(r.colors, r.expected)
    assert.ok(Math.abs(r.caster[0] - 2) < 1e-5 && Math.abs(r.caster[1] - 26) < 1e-5)
    if (r.type === 'thunder_chain') assert.deepEqual(r.linked, r.expected)
    if (r.type === 'frost_nova') assert.equal(r.crystalCount, 42)
  }
})

test('twenty full overlapping cast cycles keep GPU memory, programs, material IDs and instance buffers steady', async () => {
  const result = await page.evaluate(() => {
    const { T, arts, renderer, scene, camera, spell, draw } = window.spectacle
    const effects = arts.root.children.map((node, i) => spell(node.name, 50 + i))
    const inventory = () => {
      const ids: string[] = []
      arts.root.traverse((o) => {
        const mesh = o as Three.Mesh
        if (mesh.geometry) ids.push(mesh.geometry.uuid, (mesh.material as Three.Material).uuid)
      })
      return ids
    }
    const gpu = () => ({ ...renderer.info.memory, programs: renderer.info.programs!.length })
    const ids = inventory()
    const instances = arts.root.getObjectsByProperty('isInstancedMesh', true) as Three.InstancedMesh[]
    const buffers = instances.map((m) => m.instanceMatrix)
    const cycle = () => {
      for (const u of [0.06, 0.35, 0.58, 0.77, 0.94]) {
        for (const fx of effects) fx.age = fx.life * u
        draw(effects)
        renderer.render(scene, camera)
      }
      const active = arts.evidence().active
      draw([])
      for (const fx of effects) fx.id += 100
      return active
    }
    cycle()
    const before = gpu(),
      geom = new T.BufferGeometry(),
      mat = new T.MeshBasicMaterial()
    let fullSlots = 0
    for (let i = 0; i < 20; i++) fullSlots += cycle() === effects.length ? 1 : 0
    const nextGeom = new T.BufferGeometry(),
      nextMat = new T.MeshBasicMaterial()
    const allocatedGeometries = nextGeom.id - geom.id - 1,
      allocatedMaterials = nextMat.id - mat.id - 1
    for (const obj of [geom, nextGeom, mat, nextMat]) obj.dispose()
    return {
      before,
      after: gpu(),
      allocatedGeometries,
      allocatedMaterials,
      fullSlots,
      retained: inventory().every((id, i) => id === ids[i]) && inventory().length === ids.length,
      buffers: instances.every((m, i) => m.instanceMatrix === buffers[i]),
      active: arts.evidence().active,
      swords: arts.evidence().swords
    }
  })
  assert.ok(result.before.geometries > 10 && result.before.programs > 10)
  assert.deepEqual(result.after, result.before)
  assert.deepEqual(
    [result.allocatedGeometries, result.allocatedMaterials, result.fullSlots, result.active, result.swords],
    [0, 0, 20, 0, 8]
  )
  assert.ok(result.retained && result.buffers)
})

test('each custom and PBR layer uses the HDR shoulder, which preserves ratios and bounds even extreme inputs on the GPU', async () => {
  const sample = await page.evaluate(() => {
    const { T, arts, renderer, bladeRadiance } = window.spectacle
    const missing: string[] = []
    arts.root.traverse((o) => {
      const m = (o as Three.Mesh).material as Three.Material
      if (!m) return
      if ((m as Three.ShaderMaterial).isShaderMaterial) {
        if (!(m as Three.ShaderMaterial).fragmentShader.includes('gl_FragColor.rgb=bladeRadiance('))
          missing.push(o.name)
      } else {
        const shader = {
          uniforms: {},
          vertexShader: T.ShaderLib.standard.vertexShader,
          fragmentShader: T.ShaderLib.standard.fragmentShader
        }
        m.onBeforeCompile(shader as Parameters<typeof m.onBeforeCompile>[0], renderer)
        if (!shader.fragmentShader.includes('outgoingLight=bladeRadiance(')) missing.push(o.name)
      }
    })
    const values = [0, 0.5, 1, 2, 6, 64, 1024]
    const rt = new T.WebGLRenderTarget(1, 1, { type: T.FloatType, depthBuffer: false })
    const scene = new T.Scene(),
      camera = new T.Camera()
    const material = new T.ShaderMaterial({
      uniforms: { level: { value: 0 } },
      vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:
        bladeRadiance +
        'uniform float level;void main(){gl_FragColor=vec4(bladeRadiance(vec3(1.,.5,.25)*level),1.);}'
    })
    const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), material)
    mesh.frustumCulled = false
    scene.add(mesh)
    const pixel = new Float32Array(4),
      colors: number[][] = []
    try {
      renderer.setRenderTarget(rt)
      for (const value of values) {
        material.uniforms.level.value = value
        renderer.render(scene, camera)
        renderer.readRenderTargetPixels(rt, 0, 0, 1, 1, pixel)
        colors.push(Array.from(pixel))
      }
    } finally {
      renderer.setRenderTarget(null)
      mesh.geometry.dispose()
      material.dispose()
      rt.dispose()
    }
    return { missing, colors }
  })
  assert.deepEqual(sample.missing, [])
  assert.deepEqual(
    sample.colors.slice(0, 3).map((c) => c[0]),
    [0, 0.5, 1]
  )
  for (const [i, [r, g, b, a]] of sample.colors.entries()) {
    assert.ok(r < 2.32 && a === 1 && Math.abs(g - r * 0.5) < 1e-5 && Math.abs(b - r * 0.25) < 1e-5)
    if (i) assert.ok(r > sample.colors[i - 1][0])
  }
  assert.ok(sample.colors.at(-1)![0] > 2.3)
})
