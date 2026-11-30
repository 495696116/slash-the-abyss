import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import type * as Three from 'three'
import type { Figure } from '../src/figures.ts'
import type { Actor, Kind, World } from '../src/types.ts'

type Attack = 'light' | 'heavy' | 'break' | 'execute'
interface Fixture {
  T: typeof Three
  renderer: Three.WebGLRenderer
  spawn: (kind: Kind) => { figure: Figure; actor: Actor }
  pose: (figure: Figure, actor: Actor, frame: number, observer?: boolean) => void
  delta: (posed: Figure, reference: Figure, bone: string) => Three.Quaternion
  parry: (kind: 'elder' | 'swift') => World
  cut: (kind: Kind, bearing: number, attack: Attack, follow?: number) => {
    figure: Figure; reference: Figure; actor: Actor
    hit: number; emphasis?: string; peak: number; alignment: number; offRadial: number; tipSpeed: number; skinned: boolean; residual: number
  }
}
declare global { interface Window { hitRig: Fixture } }

let server: ViteDevServer, browser: Browser, page: Page, cache: string
const errors: string[] = []
const audit = process.env.HITPHYS_AUDIT_DIR
before(async () => {
  cache = await mkdtemp(join(tmpdir(), 'zhanyuan-hit-rig-'))
  server = await createServer({
    cacheDir: cache, logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null },
    plugins: [{
      name: 'character-hit-fixture',
      resolveId(id) { if (id === '/fixture/three.js') return id },
      load(id) {
        if (id === '/fixture/three.js') return 'export * from "three"'
      },
      configureServer(s) {
        s.middlewares.use('/fixture.html', (_, res) => {
          res.setHeader('content-type', 'text/html')
          res.end('<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><title>斩渊 · 角色实测</title><script type="module" src="/@vite/client"></script>')
        })
      }
    }]
  })
  const http = server.httpServer!
  await new Promise<void>((resolve, reject) => http.once('error', reject).listen(0, '127.0.0.1', resolve))
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
    args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--mute-audio'] : ['--mute-audio']
  })
  page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' || /GL_INVALID|WebGL.*(?:warning|error)/i.test(m.text())) errors.push(m.text()) })
  await page.goto('http://127.0.0.1:' + (http.address() as AddressInfo).port + '/fixture.html')
  await page.evaluate(async () => {
    const T: typeof Three = await import('/fixture/three.js')
    const { AssetRegistry } = await import('/src/assets.ts'), { Figure } = await import('/src/figures.ts')
    const { Combat } = await import('/src/combat.ts'), { skinContact } = await import('/src/impact.ts')
    const registry = new AssetRegistry(), world = new Combat().reset({ stage: 1 })
    await registry.discover()
    const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
    if (!(renderer.getContext() instanceof WebGL2RenderingContext) || !renderer.extensions.has('EXT_color_buffer_float'))
      throw Error('WebGL2 floating-point color buffer required')
    const spawn: Fixture['spawn'] = kind => {
      const figure = new Figure(kind)
      registry.register(figure)
      const actor = { ...structuredClone(kind === 'student' ? world.player : world.enemies[0]),
        kind, id: kind, x: 0, y: 0, z: 0, facing: 0, mode: 'idle' as const, age: 0, stop: 0, stride: 0, parryWindow: 0 }
      return { figure, actor }
    }
    const pose: Fixture['pose'] = (figure, actor, frame, observer = false) =>
      figure.pose(actor, frame / 60, observer, false, false, frame)
    const delta: Fixture['delta'] = (posed, reference, name) => {
      const rotation = (f: Figure) => f.external!.getObjectByName(name)!.getWorldQuaternion(new T.Quaternion()).normalize()
      return rotation(posed).multiply(rotation(reference).invert()).normalize()
    }
    const parry: Fixture['parry'] = kind => {
      const game = new Combat(), w: World = game.reset({ stage: 1 })
      w.enemies.length = 1
      Object.assign(w.player, { x: 3, z: 37, facing: Math.PI })
      Object.assign(w.enemies[0], { kind, x: 3, z: 35.5, facing: 0, mode: 'strike', duration: 36,
        age: kind === 'elder' ? 6 : 4, burst: 0, tactic: 0 })
      game.advance(1, { parryPressed: true })
      if (w.stats.parrySuccessCount !== 1 || w.enemies[0].parryWindow !== 58) throw Error('Expected live parry on ' + kind)
      return w
    }
    const cut: Fixture['cut'] = (kind, bearing, attack, follow = 21) => {
      const game = new Combat(), w: World = game.reset({ stage: 1 })
      w.enemies.length = 1
      const foe = w.enemies[0], p = w.player
      Object.assign(foe, { kind, x: 3, z: 35.5, facing: 0, mode: 'recover', age: 18, duration: 200,
        hp: 500, maxHp: 500, posture: attack === 'break' ? 1 : 160, maxPosture: 160,
        parryWindow: attack === 'execute' ? 55 : 0 })
      Object.assign(p, { x: foe.x - 1.5 * Math.sin(bearing), z: foe.z - 1.5 * Math.cos(bearing), facing: bearing })
      const hero = spawn('student').figure, f = spawn(kind).figure, ref = spawn(kind).figure
      const figures = new Map([[p.id, hero], [foe.id, f]])
      let hit = -1, alignment = 0, peak = 0, offRadial = 0, tipSpeed = 0, skinned = false, emphasis
      const drive = new T.Vector3(), radial = new T.Vector3()
      for (let i = 0; hit < 0 ? i < 54 : w.frame < hit + follow; i++) {
        game.advance(1, i === 0 ? { [attack === 'heavy' ? 'heavy' : 'light']: true, aimX: foe.x, aimZ: foe.z } : {})
        hero.pose(p, w.frame / 60, false, false, false, w.frame, true)
        pose(f, foe, w.frame)
        pose(ref, { ...foe, struckFrame: undefined, parryWindow: 0 }, w.frame)
        const e = w.effects.find(e => e.type === 'bladeImpact' && e.owner === foe.id && e.age === 0)
        if (e) {
          hit = w.frame
          emphasis = e.emphasis ?? 'light'
          const sweep = hero.bladeTravel
          tipSpeed = sweep.length()
          radial.set(Math.sin(e.angle), 0, Math.cos(e.angle))
          drive.copy(sweep).setY(0).addScaledVector(radial, Math.abs(sweep.y)).normalize()
          offRadial = drive.angleTo(radial)
          skinned = !!skinContact(e, figures)?.skinned
        }
        if (hit >= 0 && w.frame > hit) {
          const up = new T.Vector3(0, 1, 0).applyQuaternion(delta(f, ref, 'Head'))
          const angle = T.MathUtils.radToDeg(Math.acos(T.MathUtils.clamp(up.y, -1, 1)))
          if (angle > peak) { peak = angle; alignment = up.setY(0).normalize().dot(drive) }
        }
      }
      const residual = Math.max(...['Spine', 'Head', 'RightArm'].map(b =>
        T.MathUtils.radToDeg(delta(f, ref, b).angleTo(new T.Quaternion()))))
      return { figure: f, reference: ref, actor: foe, hit, emphasis, peak, alignment, offRadial, tipSpeed, skinned, residual }
    }
    window.hitRig = { T, renderer, spawn, pose, delta, parry, cut }
  })
})
after(async () => {
  try { await browser?.close() } finally {
    await server?.close()
    if (cache) await rm(cache, { recursive: true, force: true })
  }
  assert.deepEqual(errors, [])
})

test('unstruck C01 and C06 separate both rim colors from the dark center in one PBR pass', async t => {
  const rows = await page.evaluate(() => {
    const { T, renderer, spawn, pose } = window.hitRig
    const w = 320, h = 384, rt = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType })
    renderer.setClearColor(new T.Color(.006, .009, .012), 0)
    const camera = new T.OrthographicCamera(-.90, .90, 1.08, -1.08, .01, 10), scene = new T.Scene()
    const ambient = new T.AmbientLight(0xbecbd1, .07)
    scene.add(ambient)
    const pixels = () => {
      renderer.setRenderTarget(rt)
      renderer.render(scene, camera)
      const half = new Uint16Array(w * h * 4)
      renderer.readRenderTargetPixels(rt, 0, 0, w, h, half)
      return Float32Array.from(half, T.DataUtils.fromHalfFloat)
    }
    const luminance = (p: Float32Array, i: number) => .2126 * p[i] + .7152 * p[i + 1] + .0722 * p[i + 2]
    const result = []
    for (const kind of ['student', 'sentinel'] as const) {
      const { figure: f, actor } = spawn(kind)
      scene.add(f.root)
      pose(f, actor, 0)
      for (const child of f.root.children) child.visible = child === f.external
      f.blade.visible = false
      const y = f.root.position.y + 1.00
      camera.position.set(.12, y + .37, 4)
      camera.lookAt(0, y, 0)
      const pairs: { mesh: Three.Mesh; coat: Three.Material; plain: Three.Material }[] = []
      f.external!.traverse(o => {
        if ((o as Three.SkinnedMesh).isSkinnedMesh) {
          const m = o as Three.SkinnedMesh
          pairs.push({ mesh: m, coat: m.material, plain: (m.material as Three.Material).clone() })
        }
      })
      const idle = pixels(), coatCalls = renderer.info.render.calls
      for (const p of pairs) p.mesh.material = p.plain
      const bare = pixels(), bareCalls = renderer.info.render.calls
      for (const p of pairs) { p.mesh.material = p.coat; p.plain.dispose() }
      f.flash.value = 1
      f.strikeSide.value.set(1, .18, 0)
      const right = pixels()
      f.strikeSide.value.x = -1
      const left = pixels()
      let edges = 0, core = 0, edgeLight = 0, baseEdge = 0, coreLight = 0, cool = 0, warm = 0
      let rightGain = 0, leftGain = 0, rightX = 0, leftX = 0, peak = 0
      for (let y = 6; y < h - 6; y++) for (let x = 6; x < w - 6; x++) {
        const i = 4 * (y * w + x)
        if (Math.min(idle[i + 3], bare[i + 3]) < .99) continue
        peak = Math.max(peak, left[i], right[i], idle[i], idle[i + 1], idle[i + 2])
        const foreground = (d: number) => [-d, d, -w * d, w * d].every(k => idle[i + 4 * k + 3] > .99)
        if (!foreground(2)) {
          edges++
          edgeLight += luminance(idle, i)
          baseEdge += luminance(bare, i)
          const r = idle[i] - bare[i], b = idle[i + 2] - bare[i + 2]
          if (b > 1.35 * r && b > .035) cool++
          if (r > 1.6 * b && r > .025) warm++
        } else if (foreground(6)) {
          core++
          coreLight += luminance(idle, i)
        }
        const dr = Math.max(0, luminance(right, i) - luminance(idle, i))
        const dl = Math.max(0, luminance(left, i) - luminance(idle, i))
        rightGain += dr; leftGain += dl; rightX += x * dr; leftX += x * dl
      }
      ambient.intensity = 200
      const stress = pixels()
      ambient.intensity = .07
      let stressPeak = 0
      for (let i = 0; i < stress.length; i += 4) stressPeak = Math.max(stressPeak, stress[i], stress[i + 1], stress[i + 2])
      result.push({ kind, edges, core, edge: edgeLight / edges, base: baseEdge / edges, center: coreLight / core,
        cool, warm, peak, stressPeak, centroidGap: rightX / rightGain - leftX / leftGain, coatCalls, bareCalls })
      scene.remove(f.root)
    }
    renderer.setRenderTarget(null)
    rt.dispose()
    return result
  })
  for (const r of rows) {
    t.diagnostic(JSON.stringify(r))
    assert.ok(r.edges > 500 && r.core > 1800)
    assert.ok(r.edge > Math.max(2 * r.base, 1.45 * r.center, r.center + .022))
    assert.ok(r.cool > .10 * r.edges && r.warm > .08 * r.edges)
    assert.ok(r.peak > 1.4 && r.peak <= 2.25 && r.stressPeak >= 2.24 && r.stressPeak <= 2.25)
    assert.ok(r.centroidGap > 15)
    assert.equal(r.coatCalls, r.bareCalls)
  }
})

test('side and frontal impacts bend the shipped spines along the impulse, rebound, and return the grip with the wrist', async t => {
  const rows = await page.evaluate(() => {
    const { T, spawn, pose, delta } = window.hitRig
    const rows = []
    for (const kind of ['sentinel', 'elder', 'swift', 'master', 'claw', 'storm_brute', 'shield_guard', 'caster'] as const) {
      const { figure: f, actor: a } = spawn(kind), reference = spawn(kind).figure
      const mount = new T.Group()
      mount.rotation.y = .36
      mount.add(f.root, reference.root)
      let frame = 0
      for (const bearing of [-Math.PI / 2, Math.PI / 2, Math.PI]) for (const heavy of [false, true]) {
        a.facing = .81
        a.recoil = { angle: mount.rotation.y + a.facing + bearing, remaining: (heavy ? .72 : .23) * (kind === 'master' ? .26 : 1) }
        a.struckFrame = a.freezeFrame = frame
        const axis = new T.Vector3(Math.cos(a.recoil.angle), 0, -Math.sin(a.recoil.angle))
        let peak = 0, chest = 0, lower = 0, lag = 0, overshoot = 0, tail = 0, settled = 0, offAxis = 0, slip = 0
        for (let i = 0; i <= 23; i++) {
          a.stop = Math.max(0, (heavy ? .11 : .065) - i / 60)
          a.age = Math.max(0, i - 6)
          pose(f, a, frame + i)
          pose(reference, { ...a, struckFrame: undefined }, frame + i)
          const signed = (bone: string) => {
            const q = delta(f, reference, bone), v = new T.Vector3(q.x, q.y, q.z)
            const along = v.dot(axis)
            offAxis = Math.max(offAxis, v.addScaledVector(axis, -along).length())
            return T.MathUtils.radToDeg(2 * Math.atan2(along, q.w))
          }
          const head = signed('Head'), trunk = signed('Spine'), lumbar = signed('Spine01')
          peak = Math.max(peak, head); chest = Math.max(chest, trunk); lower = Math.max(lower, lumbar)
          if (i === 1) lag = (head - trunk) / (.25 * trunk)
          overshoot = Math.min(overshoot, head)
          if (i === 13) tail = Math.abs(head)
          if (i >= 21) settled = Math.max(settled, Math.abs(head), Math.abs(trunk), Math.abs(lumbar))
          const grip = f.gripMeasurement(), neutral = reference.gripMeasurement()
          if (grip && neutral) {
            if (grip.parent !== 'RightHand' || grip.distance > .076) throw Error('Detached ' + kind)
            const inWrist = (fig: Figure, p: number[]) => fig.externalMount!.worldToLocal(new T.Vector3(...p))
            slip = Math.max(slip, inWrist(f, grip.grip).distanceTo(inWrist(reference, neutral.grip)) *
              f.externalMount!.getWorldScale(new T.Vector3()).y)
          } else if (['sentinel', 'elder', 'swift', 'master', 'shield_guard'].includes(kind)) throw Error('Missing weapon ' + kind)
        }
        rows.push({ kind, heavy, bearing, peak, chest, lower, lag, overshoot, tail, settled, offAxis, slip })
        frame += 24
      }
    }
    return rows
  })
  for (const r of rows) {
    const info = JSON.stringify(r)
    assert.ok(r.peak > (r.heavy ? 14 : 8) && r.peak < (r.heavy ? 19 : 11), info)
    assert.ok(r.lower / r.chest > .42 && r.lower / r.chest < .45 && r.chest / r.peak > .78 && r.chest / r.peak < .84, info)
    assert.ok(r.lag > 0 && r.lag < .5 && r.overshoot < -1, info)
    assert.ok(r.tail < .05 && r.settled < .05 && r.offAxis < 1e-5 && r.slip < .0001, info)
  }
  t.diagnostic(`${rows.length} strikes; head ${Math.min(...rows.map(r => r.peak)).toFixed(2)}–${Math.max(...rows.map(r => r.peak)).toFixed(2)}°, ` +
    `largest residual ${Math.max(...rows.map(r => r.settled)).toFixed(5)}°, grip slip ${(1000 * Math.max(...rows.map(r => r.slip))).toFixed(4)} mm`)
})

test('combat inputs and the animated W01 cutting edge steer live light, heavy, armor-break and execution contacts', async t => {
  const rows = await page.evaluate(() => {
    const { cut } = window.hitRig
    const rows = []
    for (const kind of ['sentinel', 'elder', 'swift', 'master'] as const) {
      for (const bearing of [-Math.PI / 2, Math.PI / 2, Math.PI]) {
        const strikes: Attack[] = ['light', 'heavy']
        if (kind === 'sentinel' && bearing === Math.PI) strikes.push('break', 'execute')
        for (const attack of strikes) {
          const { hit, emphasis, peak, alignment, offRadial, tipSpeed, skinned, residual } = cut(kind, bearing, attack)
          rows.push({ kind, bearing, attack, hit, emphasis, peak, alignment, offRadial, tipSpeed, skinned, residual })
        }
      }
    }
    return rows
  })
  for (const r of rows) {
    const info = JSON.stringify(r)
    assert.ok(r.hit > 0 && r.skinned && r.tipSpeed > .001, info)
    assert.equal(r.emphasis, r.attack, info)
    assert.ok(r.alignment > .96 && r.residual < .05, info)
    assert.ok(r.peak > (r.attack === 'light' ? 8 : 14) && r.peak < (r.attack === 'light' ? 11 : 19), info)
  }
  const divergent = rows.filter(r => r.offRadial > Math.PI / 6)
  assert.ok(divergent.length >= 8)
  t.diagnostic(`${rows.length} live contacts; the measured cut diverged from radial knockback by over 30° in ${divergent.length}`)
})

test('a skipped contact tick, overlapping impulses and a pooled rig retain the same sampled reaction', async () => {
  const result = await page.evaluate(() => {
    const { T, spawn, pose, delta } = window.hitRig
    const { figure: full, actor: a } = spawn('sentinel')
    const sparse = spawn('sentinel').figure, ref = spawn('sentinel').figure
    a.age = 8; a.stop = .11; a.recoil = { angle: 0, remaining: .72 }
    const error = (f: Figure, other: Figure, bone: string) =>
      T.MathUtils.radToDeg(delta(f, other, bone).angleTo(new T.Quaternion()))
    let renderError = 0, tipError = 0, peak = 0, rest = 0
    let previousTip: Three.Vector3 | undefined
    for (let i = 0; i <= 29; i++) {
      const contact = i === 5 || i === 8
      if (contact) a.struckFrame = a.freezeFrame = i
      const hit = a.struckFrame ?? -1000
      const e = { type: 'bladeImpact', id: hit, owner: a.id, emphasis: 'heavy' as const, angle: 0,
        age: i - hit, life: 38, x: a.x, z: a.z, size: 1.35, hue: 36 }
      const tip = new T.Vector3(hit === 5 ? .13 : -.15, -.02, .01)
      pose(full, a, i)
      if (contact) full.resolveBladeImpact(e, tip)
      pose(ref, { ...a, struckFrame: undefined }, i)
      peak = Math.max(peak, error(full, ref, 'Head'))
      if (contact) continue
      pose(sparse, a, i)
      if (i === hit + 1) sparse.resolveBladeImpact(e, tip)
      const displayedTip = new T.Vector3(...sparse.gripMeasurement()!.tip).sub(sparse.root.position)
      if (previousTip)
        tipError = Math.max(tipError, displayedTip.clone().sub(previousTip).distanceTo(sparse.bladeTravel))
      previousTip = displayedTip
      for (const joint of ['Spine', 'Head', 'RightHand'])
        renderError = Math.max(renderError, error(sparse, full, joint))
      // A second draw of the same frozen tick must not inject another impulse.
      pose(sparse, a, i)
      renderError = Math.max(renderError, error(sparse, full, 'Head'))
      if (i === 29) rest = error(full, ref, 'Head')
    }
    a.struckFrame = 30
    pose(full, a, 33)
    const beforeReuse = error(full, ref, 'Head')
    a.id = 'new-sentinel'
    delete a.struckFrame
    pose(full, a, 34); pose(ref, a, 34)
    return { renderError, tipError, peak, rest, beforeReuse, recycled: error(full, ref, 'Head') }
  })
  assert.ok(result.peak > 13 && result.peak <= 18 && result.beforeReuse > 14, JSON.stringify(result))
  assert.ok(result.renderError < .00001 && result.tipError < .000001 && result.rest < .00001 && result.recycled < .00001, JSON.stringify(result))
})

test('both parried brothers open the sword shoulder while the student, observers and yielding brothers keep their sampled bones', async t => {
  const rows = await page.evaluate(() => {
    const { T, spawn, pose, delta, parry } = window.hitRig
    const rows = []
    for (const kind of ['elder', 'swift'] as const) {
      const w = parry(kind), a = w.enemies[0], f = spawn(kind).figure, ref = spawn(kind).figure
      let arch = 0, shoulder = 0, arm = 0, settled = 0, slip = 0
      for (let i = 0; i <= 22; i++) {
        pose(f, a, w.frame + i)
        pose(ref, { ...a, parryWindow: 0 }, w.frame + i)
        const torso = new T.Vector3(0, 1, 0).applyQuaternion(delta(f, ref, 'Spine'))
        const angle = (name: string) => T.MathUtils.radToDeg(delta(f, ref, name).angleTo(new T.Quaternion()))
        arch = Math.max(arch, T.MathUtils.radToDeg(Math.atan2(-torso.z, torso.y)))
        shoulder = Math.max(shoulder, angle('RightShoulder') - angle('Spine'))
        arm = Math.max(arm, angle('RightArm') - angle('Spine'))
        const grip = f.gripMeasurement()!, neutral = ref.gripMeasurement()!
        slip = Math.max(slip, Math.abs(grip.distance - neutral.distance))
        if (i >= 21) settled = Math.max(settled, angle('RightArm'), angle('Head'))
        a.parryWindow--
      }
      rows.push({ kind, arch, shoulder, arm, settled, slip })
    }
    const isolated = []
    for (const state of ['student', 'observer', 'yield'] as const) {
      const kind = state === 'student' ? 'student' : 'elder'
      const { figure: f, actor: a } = spawn(kind), ref = spawn(kind).figure
      const bones = (fig: Figure) => (fig.external!.getObjectByProperty('isSkinnedMesh', true) as Three.SkinnedMesh).skeleton.bones
      const posed = bones(f), native = bones(ref)
      let error = 0
      for (let i = 0; i < 45; i++) {
        // Switch out of an active hit to test restoration on the very first excluded pose.
        const excluded = state === 'student' || i >= 3
        a.mode = excluded && state === 'yield' ? 'yield' : 'idle'
        a.age = i; a.stop = .065; a.parryWindow = 58 - i
        a.struckFrame = i < 12 ? 0 : 12
        a.freezeFrame = a.struckFrame
        a.recoil = { angle: 1.2, remaining: .72 }
        const observer = excluded && state === 'observer'
        pose(f, a, i, observer)
        pose(ref, { ...a, parryWindow: 0, struckFrame: undefined }, i, observer)
        if (excluded) for (let j = 0; j < posed.length; j++) {
          const q = posed[j].quaternion.clone().normalize(), r = native[j].quaternion.clone().normalize()
          error = Math.max(error, T.MathUtils.radToDeg(q.angleTo(r)))
        }
      }
      isolated.push({ state, count: posed.length, error })
    }
    return { rows, isolated }
  })
  for (const r of rows.rows) {
    t.diagnostic(JSON.stringify(r))
    assert.ok(r.arch > 10 && r.shoulder > 5 && r.arm > 15 && r.settled < .05 && r.slip < .0001)
  }
  for (const r of rows.isolated) {
    assert.equal(r.count, 24)
    assert.ok(r.error < .00001, JSON.stringify(r))
  }
})

test('capture the character close-ups and matched reaction poses', { skip: !audit }, async () => {
  await page.evaluate(async () => {
    const { T, renderer, spawn, pose, parry, cut, delta } = window.hitRig
    const { RoomEnvironment } = await import('/fixture/three.js')
    const { Effects } = await import('/src/effects.ts'), { catalog } = await import('/src/library.ts')
    const fx = new Effects()
    await fx.load((await catalog).textures, new Map())
    const scene = new T.Scene()
    const room = new RoomEnvironment(), pmrem = new T.PMREMGenerator(renderer), env = pmrem.fromScene(room, .04)
    scene.environment = env.texture
    scene.environmentIntensity = .20
    const sky = new T.HemisphereLight(0xc0d3df, 0x886143, .85)
    const key = new T.DirectionalLight(0xf5e8d7, .65)
    scene.add(sky, key, key.target)
    renderer.toneMapping = T.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.02
    renderer.setClearColor(0, 0)
    renderer.setSize(1008, 616)
    const camera = new T.PerspectiveCamera(28, 1008 / 616, .03, 100)

    document.body.innerHTML = `<style>
      *{box-sizing:border-box}body{margin:0;background:#10191d;color:#edeae1;font-family:"PingFang SC",sans-serif}
      main{height:1080px;padding:30px 38px 28px;display:flex;flex-direction:column}
      header{display:flex;align-items:baseline;gap:24px;border-bottom:1px solid #526068;padding:0 0 20px}
      h1,h2,h3,p{margin:0;font-weight:500}h1{font:600 42px "Songti SC",serif;letter-spacing:.065em}
      header p{font:19px "Songti SC",serif;color:#b8c5c8;letter-spacing:.1em}
      .columns{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px;flex:1;min-height:0}
      section{display:grid;grid-template-rows:auto 1fr 1fr;gap:13px;min-width:0;min-height:0}
      h2{font:600 25px "Songti SC",serif;letter-spacing:.075em;padding:21px 0 1px}
      article{border:1px solid #35434a;display:flex;flex-direction:column;min-height:0;overflow:hidden;background:#182327}
      .shot{flex:1;min-height:0;position:relative;background:radial-gradient(ellipse at 54% 37%,#314148 0,#202d33 45%,#151f24 83%)}
      .trace{position:absolute;right:14px;bottom:10px;width:94px;height:112px}
      img{display:block;width:100%;height:100%;object-fit:cover}footer{height:50px;flex:none;display:flex;align-items:center;
        justify-content:space-between;padding:0 18px;border-top:1px solid #435057;background:#1b272b;gap:10px}
      h3{font:600 23px "Songti SC",serif;color:#ebe5d7}footer span{font:15px "PingFang SC",sans-serif;color:#bac7c7}
    </style><main><header><h1>斩渊</h1><p>角色光影与受击姿态</p></header><div class="columns"></div></main>`
    const columns = document.querySelector('.columns')!
    for (const title of ['暗场轮廓光', '铜傀左右受击', '完美弹反']) {
      const section = document.createElement('section')
      const heading = document.createElement('h2')
      heading.textContent = title
      section.append(heading)
      columns.append(section)
    }
    let cutEye: Three.Vector3 | undefined
    for (const [column, kind, name, direction] of [
      [0, 'student', '关门弟子', 0], [0, 'master', '萧断岳', 0],
      [1, 'sentinel', '左侧来刀', 1], [1, 'sentinel', '右侧来刀', -1],
      [2, 'elder', '沈重山', 0], [2, 'swift', '陆惊鸿', 0]
    ] as const) {
      const struck = column === 1 ? cut(kind, direction * Math.PI / 2, 'heavy', 4) : undefined
      const { figure: f, actor } = struck ?? spawn(kind)
      const w = kind === 'elder' || kind === 'swift' ? parry(kind) : null
      const a = w?.enemies[0] ?? actor
      const neutral = struck?.reference ?? spawn(kind).figure
      const last = column === 1 ? 4 : 5
      scene.add(f.root)
      for (let i = 0; !struck && i <= last; i++) {
        pose(f, a, (w?.frame ?? 0) + i)
        pose(neutral, { ...a, parryWindow: 0, struckFrame: undefined }, (w?.frame ?? 0) + i)
        if (w) a.parryWindow--
      }
      f.hideNameplate()
      // The matched hit cameras use the neutral skeleton, so the upper-body displacement stays in frame.
      const joint = (n: string) => neutral.external!.getObjectByName(n)!.getWorldPosition(new T.Vector3())
      const target = column === 0 ? joint('Spine').lerp(joint('Head'), .60) : joint('Hips').lerp(joint('Head'), .60)
      if (column === 0) target.y += .08
      if (struck && !cutEye) {
        const lean = new T.Vector3(0, 1, 0).applyQuaternion(delta(f, neutral, 'Head')).setY(0).normalize()
        cutEye = new T.Vector3(-lean.z, .18, lean.x).normalize()
        if (cutEye.z < 0) { cutEye.x *= -1; cutEye.z *= -1 }
        cutEye.lerp(new T.Vector3(.09, .18, 1).normalize(), .36).normalize()
      }
      const eye = struck ? cutEye! : new T.Vector3(column === 0 ? -.40 : -.55, column === 0 ? .13 : .20, 1).normalize()
      const height = column === 0 ? .66 : column === 1 ? 1.26 : 1.29
      camera.position.copy(target).addScaledVector(eye, height / (2 * Math.tan(T.MathUtils.degToRad(14))))
      camera.lookAt(target)
      camera.updateMatrixWorld()
      key.target.position.copy(target)
      key.position.copy(target).add(new T.Vector3(-2, 3.3, 2.7))
      if (w) {
        const figures = new Map([[a.id, f]])
        w.effects = []
        fx.update(w, w.frame / 60, camera, figures)
        w.frame += last
        fx.update(w, w.frame / 60, camera, figures)
        fx.root.getObjectByName('execution-ground')!.visible = false
        scene.add(fx.root)
      }
      renderer.render(scene, camera)
      const card = document.createElement('article'), shot = document.createElement('div'), img = document.createElement('img')
      shot.className = 'shot'; img.alt = name; img.src = renderer.domElement.toDataURL('image/png')
      shot.append(img); card.append(shot)
      if (struck) {
        const trace = document.createElement('canvas')
        trace.className = 'trace'; trace.width = 188; trace.height = 224
        const ctx = trace.getContext('2d')!
        ctx.scale(2, 2)
        const chain = (fig: Figure) => ['Hips', 'Spine02', 'Spine01', 'Spine', 'neck', 'Head', 'head_end'].map(b =>
          fig.external!.getObjectByName(b)!.getWorldPosition(new T.Vector3()).project(camera))
        const rest = chain(neutral), posed = chain(f)
        const scale = 80 / (rest.at(-1)!.y - rest[0].y)
        for (const [points, ink, dash] of [[rest, '#9daaaa', [3, 3]], [posed, '#f0c18a', []]] as const) {
          ctx.strokeStyle = ink; ctx.lineWidth = 1.6; ctx.setLineDash([...dash]); ctx.beginPath()
          for (const [j, p] of points.entries()) {
            const x = 47 + (p.x - points[0].x) * camera.aspect * scale, y = 86 - (p.y - points[0].y) * scale
            if (j === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
          ctx.stroke()
        }
        ctx.textAlign = 'center'; ctx.font = '13px "PingFang SC", sans-serif'
        ctx.fillStyle = '#a8b5b7'; ctx.fillText('原姿', 27, 106)
        ctx.fillStyle = '#f0c18a'; ctx.fillText('受击', 66, 106)
        shot.append(trace)
      }
      const caption = document.createElement('footer'), label = document.createElement('h3'), detail = document.createElement('span')
      label.textContent = name
      const angle = T.MathUtils.radToDeg(delta(f, neutral, 'Head').angleTo(new T.Quaternion()))
      detail.textContent = column === 0 ? '常态 · 冷银与暖金' : column === 1 ? `重劈后 67 毫秒 · ${angle.toFixed(1)}°` : '震开后 83 毫秒 · 可处决'
      caption.append(label, detail); card.append(caption); columns.children[column].append(card)
      if (w) { scene.remove(fx.root); fx.clear() }
      scene.remove(f.root)
    }
    await Promise.all(Array.from(document.images, img => img.decode()))
    await document.fonts.ready
    pmrem.dispose(); room.dispose(); env.dispose(); fx.clear()
  })
  await mkdir(audit!, { recursive: true })
  await page.screenshot({ path: join(audit!, 'character-hitphys-sheet.png') })
})
