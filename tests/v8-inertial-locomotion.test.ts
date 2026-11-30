import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import { animationsOnly } from '../scripts/glb.mjs'
import type { Actor } from '../src/types.ts'
import type { Figure } from '../src/figures.ts'

let server: ViteDevServer, browser: Browser, page: Page
let cache: string
const errors: string[] = []
before(async () => {
  // Exercise the shipped delivery by default. An unmerged artist delivery can
  // be mounted read-only, with its original sampler data, on the same C01 rig.
  const extra = process.env.C01_V8_MOCAP ? animationsOnly(await readFile(process.env.C01_V8_MOCAP)) : null
  const manifest = JSON.parse(await readFile('public/assets/v2/manifest.json', 'utf8'))
  const additions = { sheathed_idle: 'Idle', casual_walk: 'Casual_Walk_inplace', sprint_lean: 'Lean_Forward_Sprint_inplace',
    combat_walk: 'Walk_Fight_Forward_inplace', stand_dodge: 'Stand_Dodge', two_hand_parry: 'Two_Handed_Parry' }
  if (extra) {
    const files = Object.fromEntries(Object.keys(manifest.mocap.C01).map(k => [k, manifest.mocapPacks.C01]))
    for (const k of Object.keys(additions)) files[k] = '/fixture/motion.glb'
    Object.assign(manifest.mocap.C01, additions)
    manifest.motionFiles = { C01: files }
  }
  manifest.mocapPacks = { C01: manifest.mocapPacks.C01 }
  cache = await mkdtemp(join(tmpdir(), 'v8-motion-vite-'))
  server = await createServer({
    configFile: false, logLevel: 'error', appType: 'custom', cacheDir: cache,
    define: { __PACKAGED_MODELS__: JSON.stringify(['C01', 'C01-walk', 'C01-run', 'W01']) },
    server: { host: '127.0.0.1', port: Number(process.env.V8_TEST_PORT || 14823), strictPort: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: ['three', 'three/addons/loaders/GLTFLoader.js', 'three/addons/utils/SkeletonUtils.js'] },
    plugins: [{ name: 'character-fixture', configureServer(s) {
      s.middlewares.use((req, res, next) => {
        if (req.url === '/fixture') {
          res.setHeader('Content-Type', 'text/html')
          res.end('<!doctype html><title>C01 motion fixture</title><script type="module" src="/@vite/client"></script>')
        } else if (req.url === '/assets/v2/manifest.json') {
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(manifest))
        } else if (req.url === '/fixture/motion.glb' && extra) res.end(extra)
        else next()
      })
    } }]
  })
  await server.listen()
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined) })
  page = await browser.newPage()
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(new URL('fixture', server.resolvedUrls!.local[0]).href)
  await page.evaluate(async () => {
    const { AssetRegistry } = await import('/src/assets.ts'), { Figure } = await import('/src/figures.ts')
    const { Combat } = await import('/src/combat.ts')
    const registry = new AssetRegistry()
    await registry.discover()
    Reflect.set(window, 'spawnHero', () => {
      const figure = new Figure('student'), game = new Combat()
      registry.register(figure)
      const world = game.reset({ stage: 1 })
      return { figure, game, actor: world.player, native: Reflect.get(registry, 'clips').get('C01') }
    })
  })
})
after(async () => {
  try { await browser?.close() } finally { await server?.close() }
  if (cache) await rm(cache, { recursive: true, force: true })
  assert.deepEqual(errors, [])
})

test('stage-one frame zero, combat draws, guard hold, timed shoulder handoff and interruption', async () => {
  const result = await page.evaluate(() => {
    const { figure: f, game, actor: p } = Reflect.get(window, 'spawnHero')() as {
      figure: Figure, game: import('../src/combat.ts').Combat, actor: Actor }
    let frame = 0
    const pose = (held = false) => {
      f.pose(p, frame / 60, false, false, false, frame++, false, held)
      const h = f.animator!.hero!
      return { back: f.sheathed, parent: f.blade.parent!.name, time: h.resheathePhase,
        clip: f.animator!.current, grip: f.gripMeasurement()!.distance,
        fingers: f.graspMeshes[0].morphTargetInfluences![f.graspMeshes[0].morphTargetDictionary!.graspRight] }
    }
    const spawn = pose()
    game.advance(1, { light: true })
    const draw = pose()
    const poses = []
    for (const mode of ['heavy', 'counter', 'execute', 'cast', 'guard'] as const) {
      p.mode = mode; p.age = 0; poses.push(pose())
    }
    p.mode = 'idle'
    for (let i = 0; i < 150; i++) pose(true)
    const hold = pose(true), samples = Array.from({ length: 150 }, () => pose())
    const gripStep = Math.max(...samples.slice(1).map((s, i) => Math.abs(s.fingers - samples[i].fingers)))
    const half = samples.findIndex(s => s.back)
    p.mode = 'light'; pose(); p.mode = 'idle'
    for (let i = 0; i < 137; i++) pose()
    const reaching = pose()
    p.mode = 'guard'
    const interrupted = pose()
    p.mode = 'dodge'
    const dodge = pose()
    return { spawn, draw, poses, hold, samples, half, gripStep, reaching, interrupted, dodge,
      clips: [...f.animator!.actions.keys()] }
  })
  assert.ok(result.spawn.back)
  assert.equal(result.spawn.parent, 'backSocket')
  assert.equal(result.spawn.clip, result.clips.includes('sheathed_idle') ? 'sheathed_idle' : 'idle')
  for (const s of [result.draw, result.hold, ...result.poses]) {
    assert.equal(s.back, false)
    assert.equal(s.parent, 'weaponSocket')
    assert.ok(s.grip < .076)
  }
  assert.equal(result.samples[130].time, -1)
  assert.ok(result.samples[131].time >= 0)
  assert.equal(result.half, 139)
  assert.equal(result.samples[139].parent, 'backSocket')
  assert.ok(result.samples.at(-1)!.back && result.samples.at(-1)!.time < 0)
  assert.ok(result.gripStep > 0 && result.gripStep < .19)
  assert.ok(result.reaching.time > 0 && !result.interrupted.back && result.interrupted.time < 0)
  assert.equal(result.dodge.clip, result.clips.includes('stand_dodge') ? 'stand_dodge' : 'roll_dodge')
})

test('360 rendered poses on the delivered skin through hitstop, WASD cancel, two banks, brake and resheathe', async () => {
  const sample = await page.evaluate(() => {
    const { figure: f, game, actor: p } = Reflect.get(window, 'spawnHero')() as {
      figure: Figure, game: import('../src/combat.ts').Combat, actor: Actor }
    const foe = game.state.enemies[0]
    Object.assign(foe, { x: p.x, z: p.z - 1.7, mode: 'stun', duration: 999, hp: 1800 })
    for (const e of game.state.enemies.slice(1)) Object.assign(e, { mode: 'stun', duration: 999 })
    const joints = f.external!.getObjectsByProperty('isBone', true)
    const reference: Figure = Reflect.get(window, 'spawnHero')().figure
    reference.pose(p, 0)
    let previous: import('three').Quaternion[] = [], maximum = 0, worst = '', worstFrame = 0
    let cancelled = false, hitstop = 0, switchedWhileRunning = false, resheathedAtRest = false
    let both = false, residual = 0, lo = 0, hi = 0, heldMotion = 0, contactError = -1
    const held = new Map<number, import('three').Quaternion[]>()
    for (let i = 0; i < 360; i++) {
      const first = i < 118
      if (first && p.mode === 'light' && p.age === 12) cancelled = true
      const turn = .94 * Math.sin((i - 22) * .105)
      const input = i === 1 || i === 139 ? { light: true, aimDX: 0, aimDZ: -1 }
        : first && cancelled ? { x: Math.sin(turn), z: -Math.cos(turn) } : {}
      if (i) game.advance(1, input)
      f.pose(p, i / 60, false, false, false, i)
      if (contactError < 0 && p.mode === 'light' && p.age === 9) {
        reference.root.position.copy(f.root.position)
        reference.root.rotation.copy(f.root.rotation)
        reference.animator!.mixer.stopAllAction()
        const clip = reference.animator!.actions.get('slash_right')!
        clip.reset().play()
        clip.time = clip.getClip().duration * .402
        clip.paused = true
        reference.animator!.mixer.update(0)
        reference.socket!.pose(reference.blade, 'W01', false, undefined, true)
        const measured = f.gripMeasurement()!.tip, expected = reference.gripMeasurement()!.tip
        contactError = Math.hypot(...measured.map((v, k) => v - expected[k]))
      }
      const h = f.animator!.hero!, w = h.weights
      residual = Math.max(residual, Math.abs(w.idle + w.walk + w.run - 1))
      both ||= w.walk > .05 && w.run > .05
      lo = Math.min(lo, h.bankRoll); hi = Math.max(hi, h.bankRoll)
      switchedWhileRunning ||= cancelled && i < 118 && f.sheathed && w.run > .9
      resheathedAtRest ||= i > 200 && p.stride === 0 && f.sheathed
      const qs = joints.map(b => b.quaternion.clone().normalize())
      if (p.stop > 0 && p.mode === 'light') {
        hitstop++
        if (held.has(p.age)) qs.forEach((q, j) => { heldMotion = Math.max(heldMotion, q.angleTo(held.get(p.age)![j])) })
        held.set(p.age, qs)
      } else held.clear()
      if (previous.length) qs.forEach((q, j) => {
        const degrees = q.angleTo(previous[j]) * 180 / Math.PI
        if (degrees > maximum) { maximum = degrees; worst = joints[j].name; worstFrame = i }
      })
      previous = qs
    }
    return { bones: joints.length, maximum, worst, worstFrame, cancelled, hitstop, heldMotion,
      switchedWhileRunning, resheathedAtRest, both, residual, lo, hi, health: foe.hp, contactError }
  })
  assert.equal(sample.bones, 24)
  assert.ok(sample.hitstop >= 2 && sample.heldMotion < 1e-6 && sample.health < 1800, JSON.stringify(sample))
  assert.ok(sample.cancelled && sample.switchedWhileRunning && sample.resheathedAtRest, JSON.stringify(sample))
  assert.ok(sample.lo < -.02 && sample.hi > .02 && sample.both && sample.residual < 1e-10)
  assert.ok(sample.maximum < 16 && sample.maximum > 5, JSON.stringify(sample))
  assert.ok(sample.contactError >= 0 && sample.contactError < .005, JSON.stringify(sample))
  console.log('360 frames × 24 bones, largest angular step', sample.maximum.toFixed(4), 'degrees,', sample.worst, 'frame', sample.worstFrame)
})

test('each strike accelerates into its exact damage sample and leaves it with the same derivative', async () => {
  const errors = await page.evaluate(async () => {
    const { strikeSample } = await import('/src/animator.ts'), { strikeBeat } = await import('/src/beats.ts')
    const { figure: f, actor: p } = Reflect.get(window, 'spawnHero')() as { figure: Figure, actor: Actor }
    const reference: Figure = Reflect.get(window, 'spawnHero')().figure
    reference.pose(p, 0)
    let frame = 0
    const result = []
    for (const [mode, combo, impact] of [
      ['light', 1, .402], ['light', 2, .428], ['light', 3, .382], ['heavy', 1, .56],
      ['counter', 1, .396], ['execute', 1, .226]
    ] as const) {
      p.mode = 'idle'; f.animator!.resetHero(); f.pose(p, frame++ / 60)
      p.mode = mode; p.combo = combo
      const beat = strikeBeat(p), c = beat.impact / beat.frames, e = 1e-5
      p.duration = beat.frames
      for (p.age = 0; p.age <= beat.impact; p.age++) f.pose(p, frame++ / 60)
      const expected = reference.animator!.actions.get(f.animator!.current)!
      reference.animator!.mixer.stopAllAction()
      expected.reset().play()
      expected.time = expected.getClip().duration * impact
      expected.paused = true
      reference.animator!.mixer.update(0)
      reference.socket!.pose(reference.blade, 'W01', false, undefined, true)
      const end = f.gripMeasurement()!.tip, authored = reference.gripMeasurement()!.tip
      const tipError = Math.hypot(...end.map((v, i) => v - authored[i]))
      const left = (impact - strikeSample(c - e, c, impact)) / e
      const right = (strikeSample(c + e, c, impact) - impact) / e
      const samples = Array.from({ length: 101 }, (_, i) => strikeSample(i / 100, c, impact))
      result.push({ error: Math.abs(f.animator!.clipPhase - impact), knot: strikeSample(c, c, impact),
        impact, derivative: Math.abs(left - right), tipError, start: samples[0], end: samples.at(-1),
        monotone: samples.every((x, i) => !i || samples[i - 1] <= x),
        buildup: strikeSample(c * .5, c, impact) < .5 * impact })
    }
    return result
  })
  for (const r of errors) {
    assert.equal(r.knot, r.impact)
    assert.ok(r.error < 1e-7 && r.tipError < .005 && r.derivative < .001 && r.monotone && r.buildup, JSON.stringify(r))
    assert.equal(r.start, 0)
    assert.equal(r.end, 1)
  }
})

test('sheathed walk and sprint retain the delivered local rotations throughout a full stride', async () => {
  const data = await page.evaluate(() => {
    const { figure: f, actor: p, native } = Reflect.get(window, 'spawnHero')() as {
      figure: Figure, actor: Actor, native: Map<string, import('three').AnimationClip> }
    const other: Figure = Reflect.get(window, 'spawnHero')().figure
    const joints = f.external!.getObjectsByProperty('isBone', true)
    const reference = joints.map(j => other.external!.getObjectByName(j.name)!)
    const results = []
    let frame = 0
    for (const stride of [.094 * .38, .094]) {
      p.stride = stride
      const key = stride < .04 ? (native.has('casual_walk') ? 'casual_walk' : 'walk') :
        (native.has('sprint_lean') ? 'sprint_lean' : 'run')
      const clip = native.get(key)!, mixer = other.animator!.mixer
      mixer.stopAllAction()
      const action = mixer.clipAction(clip).reset().play()
      action.paused = true
      mixer.update(0)
      const first = reference.map(j => j.quaternion.clone().normalize())
      action.time = clip.duration - 1e-7
      mixer.update(0)
      const last = reference.map(j => j.quaternion.clone().normalize())
      const loop = f.animator!.actions.get(key)!.getClip().duration
      let max = 0, joint = '', phase = 0
      for (let i = 0; i < 360; i++) {
        f.animator!.update(p, frame++ / 60)
        if (i < 150) continue
        const t = loop * f.animator!.clipPhase
        action.time = Math.min(t, clip.duration - 1e-7)
        mixer.update(0)
        joints.forEach((j, k) => {
          const q = t > clip.duration ? last[k].clone().slerp(first[k], (t - clip.duration) / (loop - clip.duration)) :
            reference[k].quaternion.clone().normalize()
          const error = j.quaternion.angleTo(q) * 180 / Math.PI
          if (error > max) { max = error; joint = j.name; phase = f.animator!.clipPhase }
        })
      }
      results.push({ key, playing: f.animator!.current, max, joint, phase, seam: loop - clip.duration })
    }
    return results
  })
  for (const r of data) {
    assert.equal(r.playing, r.key)
    assert.ok(r.seam >= 0 && r.seam <= 1 / 30 + 1e-6)
    assert.ok(r.max < .08, JSON.stringify(r))
  }
})

test('the held idle keeps the blade outside the silhouette and above the ground as the capture breathes', async () => {
  const range = await page.evaluate(async () => {
    const { groundY } = await import('/src/route.ts')
    const { figure: f, actor: p } = Reflect.get(window, 'spawnHero')() as { figure: Figure, actor: Actor }
    const point = f.root.position.clone()
    const at = (n: string) => f.root.worldToLocal(f.external!.getObjectByName(n)!.getWorldPosition(point.clone()))
    p.mode = 'guard'; f.pose(p, 0)
    p.mode = 'idle'
    const rows = []
    for (let i = 1; i <= 380; i++) {
      const ready = i >= 190
      f.pose(p, i / 60, false, false, false, i, ready, true)
      if (i < 80 || (ready && i < 270)) continue
      const grip = f.gripMeasurement()!, tip = grip.tip
      const direction = at('tipPoint').sub(at('gripPoint')), torso = at('neck').sub(at('Hips'))
      rows.push({ yaw: Math.atan2(-direction.x, direction.z) * 180 / Math.PI,
        clearance: tip[1] - groundY(tip[0], tip[2]), lean: Math.atan2(torso.z, torso.y) * 180 / Math.PI,
        wrist: grip.distance, lateral: at('RightForeArm').x - at('RightArm').x })
    }
    const bounds = (v: number[]) => [Math.min(...v), Math.max(...v)]
    return Object.fromEntries((['yaw', 'clearance', 'lean', 'wrist', 'lateral'] as const).map(k => [k, bounds(rows.map(r => r[k]))]))
  })
  assert.ok(range.yaw[0] >= 24 && range.yaw[1] <= 32, JSON.stringify(range))
  assert.ok(range.clearance[0] >= .22 && range.clearance[1] <= .34, JSON.stringify(range))
  assert.ok(range.lean[0] >= 6 && range.lean[1] <= 9, JSON.stringify(range))
  assert.ok(range.wrist[1] < .076 && range.lateral[0] > -.16)
  console.log('Held W01 tip clearance (m)', range.clearance.map(n => +n.toFixed(3)), 'outward yaw (degrees)', range.yaw.map(n => +n.toFixed(2)))
})

test('the fast-run timer counts only time above threshold at 30, 60 and 120 Hz', async () => {
  const samples = await page.evaluate(async () => {
    const { HeroBladeState } = await import('/src/animator.ts')
    const { actor } = Reflect.get(window, 'spawnHero')() as { actor: Actor }
    return [30, 60, 120].map(fps => {
      const h = new HeroBladeState()
      actor.mode = 'light'; h.advance(actor, 0, false, false)
      actor.mode = 'idle'; actor.stride = .094
      let start = 0
      for (let i = 1; i <= fps; i++) {
        h.advance(actor, 1 / fps, false, false)
        if (!start && h.resheathePhase >= 0) start = i / fps - h.resheathePhase
        if (h.sheathed) {
          actor.mode = 'counter'
          h.advance(actor, 0, false, false)
          return { start, handoff: i / fps, redrawn: !h.sheathed && h.drawAge === 0, fps }
        }
      }
      throw Error('Missing sprint handoff')
    })
  })
  const start = .052 * Math.log2(.094 / (.094 - .068)) + .32
  for (const s of samples) {
    assert.ok(Math.abs(s.start - start) < 1e-8 && s.redrawn)
    assert.ok(s.handoff >= start + .12 && s.handoff < start + .12 + 1 / s.fps)
  }
})
