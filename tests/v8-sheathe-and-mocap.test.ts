import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { after, test } from 'node:test'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createServer } from 'vite'
import type { Combat as CombatEngine } from '../src/combat.ts'
import type { Input, World } from '../src/types.ts'

// Load game TypeScript with the same module resolution as the client, without opening a port.
const modules = await createServer({ configFile: false, logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } })
after(() => modules.close())
const { Combat } = await modules.ssrLoadModule('/src/combat.ts') as typeof import('../src/combat.ts')
const { WeaponSocket, fittedWeapon, makeGrasp } = await modules.ssrLoadModule('/src/sockets.ts') as typeof import('../src/sockets.ts')
const { inPlaceClip } = await modules.ssrLoadModule('/src/animator.ts') as typeof import('../src/animator.ts')

const manifest = JSON.parse(await readFile(new URL('../public/assets/v2/manifest.json', import.meta.url), 'utf8'))
const names = {
  combat_idle: 'Armature|Combat_Stance|baselayer', slash_right: 'Right_Hand_Sword_Slash', slash_left: 'Left_Slash',
  combo_triple: 'Triple_Combo_Attack', heavy_slash: 'Charged_Slash', sword_judgment: 'Sword_Judgment',
  sword_parry: 'Sword_Parry', roll_dodge: 'Roll_Dodge', hit_react: 'Hit_Reaction', dead: 'Fall_Dead_from_Abdominal_Injury',
  sheathed_idle: 'Idle', sheathed_idle_alt: 'Idle_02', casual_walk: 'Casual_Walk_inplace',
  sprint_lean: 'Lean_Forward_Sprint_inplace', sprint_charge: 'Standard_Forward_Charge_inplace',
  sprint_fast: 'run_fast_2_inplace', combat_walk: 'Walk_Fight_Forward_inplace', stand_dodge: 'Stand_Dodge',
  two_hand_parry: 'Two_Handed_Parry', thrust_slash: 'Thrust_Slash'
}
// The CPU needs the original skin weights, inverse bind matrices and vertices. Omit only material lookups.
const loader = new GLTFLoader().register(parser => ({ name: 'untextured-geometry', async beforeRoot() {
  if (parser.json.materials) parser.json.materials = parser.json.materials.map(() => ({}))
} }))
async function loadGLB(path: string) {
  const bytes = await readFile(new URL('../public' + path, import.meta.url))
  return loader.parseAsync(new Uint8Array(bytes).buffer, '')
}
const [hero, sword, pack, walk, run] = await Promise.all([
  '/assets/models/C01.glb', '/assets/models/W01.glb', manifest.mocapPacks.C01,
  '/assets/models/C01-walk.glb', '/assets/models/C01-run.glb'
].map(loadGLB))
const body = hero.scene.getObjectByProperty('isSkinnedMesh', true) as T.SkinnedMesh

test('the 20 manifest roles and both gait files bind to the shipped C01-v2 skeleton', () => {
  assert.equal(manifest.mocapPacks.C01, '/assets/v2/mocap/C01/C01-v8-mocap.glb')
  assert.deepEqual(manifest.mocap.C01, names)
  assert.deepEqual(pack.animations.map(c => c.name).sort(), Object.values(names).sort())
  assert.equal(body.skeleton.bones.length, 24)
  for (const file of [pack, walk, run]) {
    for (const key of ['meshes', 'images', 'textures', 'materials', 'skins']) assert.equal(file.parser.json[key], undefined)
    for (const b of body.skeleton.bones) {
      const joint = file.scene.getObjectByName(b.name)!
      assert.equal(joint.parent?.name, b.parent?.name, b.name)
      assert.ok(joint.position.distanceTo(b.position) < .0001, b.name + ' bind translation')
      assert.ok(1 - Math.abs(joint.quaternion.dot(b.quaternion)) < 1e-6, b.name + ' bind rotation')
      assert.ok(joint.scale.distanceTo(b.scale) < 1e-6, b.name + ' bind scale')
    }
    for (const clip of file.animations) {
      assert.ok(clip.duration > .4, clip.name + ' duration ' + clip.duration)
      assert.equal(clip.tracks.length, clip.name === names.combat_idle ? 66 : 72)
      for (const track of clip.tracks) {
        const binding = T.PropertyBinding.parseTrackName(track.name)
        assert.ok(body.skeleton.getBoneByName(binding.nodeName!), track.name)
      }
    }
  }
  for (const [file, name] of [[walk, names.casual_walk], [run, names.sprint_lean]] as const) {
    assert.equal(file.animations.length, 1)
    const [gait] = file.animations
    assert.equal(gait.name, name)
    const reference = pack.animations.find(c => c.name === name)!
    for (const [i, track] of gait.tracks.entries()) {
      assert.equal(track.name, reference.tracks[i].name)
      assert.deepEqual(track.times, reference.tracks[i].times)
      assert.deepEqual(track.values, reference.tracks[i].values)
    }
  }
})

const vec = () => new T.Vector3()
const worldPoint = (node: T.Object3D) => node.getWorldPosition(vec())
function fitHero() {
  // Match AssetRegistry's bind-pose fit, including its shoulder-based heading and ground origin.
  const rig = new T.Group(), wrapper = new T.Group()
  wrapper.add(hero.scene)
  rig.add(wrapper)
  const across = worldPoint(rig.getObjectByName('LeftShoulder')!).sub(worldPoint(rig.getObjectByName('RightShoulder')!))
  wrapper.rotation.y = Math.atan2(across.z, across.x)
  const bounds = new T.Box3().setFromObject(wrapper, true), scale = 1.8 / (bounds.max.y - bounds.min.y)
  wrapper.position.copy(bounds.getCenter(vec())).setY(bounds.min.y).multiplyScalar(-scale)
  wrapper.scale.setScalar(scale)
  rig.updateWorldMatrix(true, true)
  return rig
}

function bladeGeometry(carrier: T.Group) {
  carrier.updateWorldMatrix(true, true)
  const mesh = carrier.getObjectByProperty('isMesh', true) as T.Mesh
  const local = carrier.matrixWorld.clone().invert().multiply(mesh.matrixWorld)
  const positions = mesh.geometry.getAttribute('position')
  const vertices = Array.from({ length: positions.count }, (_, i) => vec().fromBufferAttribute(positions, i).applyMatrix4(local))
  const ix = mesh.geometry.index!, faces = []
  for (let j = 0; j < ix.count; j += 3) {
    const corners = [vertices[ix.getX(j)], vertices[ix.getX(j + 1)], vertices[ix.getX(j + 2)]]
    faces.push({ corners, bounds: new T.Box3().setFromPoints(corners) })
  }
  return {
    // The sculpted crossguard ends at 0.24 m. Keep both sides of the broad blade through the belly.
    blade: vertices.filter(v => v.y >= .24 && v.y <= .8),
    faces, bounds: new T.Box3().setFromPoints(vertices)
  }
}
function bodyRegions(mesh: T.SkinnedMesh) {
  const joints = mesh.geometry.getAttribute('skinIndex'), weights = mesh.geometry.getAttribute('skinWeight')
  const bones = mesh.skeleton.bones.map(b => /^(Spine.*|Hips)$/.test(b.name) ? 'torso'
    : /^(neck|LeftShoulder|RightShoulder)$/.test(b.name) ? 'collar'
    : /^(LeftUpLeg|LeftLeg|LeftFoot)$/.test(b.name) ? 'leg' : '')
  return Array.from({ length: joints.count }, (_, i) => {
    let torso = 0, collar = 0, leg = 0
    for (let j = 0; j < 4; j++) {
      const region = bones[joints.getComponent(i, j)], weight = weights.getComponent(i, j)
      if (region === 'torso') torso += weight
      if (region === 'collar') collar += weight
      if (region === 'leg') leg += weight
    }
    return { armor: torso >= .5, back: torso + collar >= .5, leg: leg >= .5 }
  })
}
function surfaceDistances(carrier: T.Group, steel: ReturnType<typeof bladeGeometry>, regions: ReturnType<typeof bodyRegions>, tip: T.Vector3) {
  const local = carrier.matrixWorld.clone().invert().multiply(body.matrixWorld)
  const vertices = Array.from({ length: regions.length }, (_, i) => body.getVertexPosition(i, vec()).applyMatrix4(local))
  const ix = body.geometry.index!, tri = new T.Triangle(), closest = vec(), bounds = new T.Box3()
  const ray = new T.Ray(), hit = vec()
  function crosses(a: T.Vector3, b: T.Vector3, corners: T.Vector3[]) {
    ray.origin.copy(a)
    ray.direction.subVectors(b, a)
    return ray.intersectTriangle(corners[0], corners[1], corners[2], false, hit) &&
      hit.distanceToSquared(a) <= ray.direction.lengthSq()
  }
  let gap = Infinity, armor = Infinity, leg = Infinity
  for (let j = 0; j < ix.count; j += 3) {
    const i0 = ix.getX(j), i1 = ix.getX(j + 1), i2 = ix.getX(j + 2)
    const a = vertices[i0], b = vertices[i1], c = vertices[i2], corners = [a, b, c]
    if (regions[i0].leg || regions[i1].leg || regions[i2].leg) {
      tri.set(a, b, c).closestPointToPoint(tip, closest)
      leg = Math.min(leg, closest.distanceTo(tip))
    }
    bounds.setFromPoints(corners)
    if (bounds.intersectsBox(steel.bounds)) {
      for (const face of steel.faces) {
        if (!bounds.intersectsBox(face.bounds)) continue
        const [p, q, r] = face.corners
        assert.ok(!(crosses(a, b, face.corners) || crosses(b, c, face.corners) || crosses(c, a, face.corners) ||
          crosses(p, q, corners) || crosses(q, r, corners) || crosses(r, p, corners)), 'W01 crosses body triangle ' + j / 3)
      }
    }
    if (!regions[i0].back || !regions[i1].back || !regions[i2].back ||
      bounds.max.y < .24 || bounds.min.y > .8 || bounds.max.x < steel.bounds.min.x || bounds.min.x > steel.bounds.max.x) continue
    // Cast along the blade normal from outside both surfaces. A body intersection
    // beyond the blade vertex produces negative clearance, even if the vertex is buried.
    const centerBack = regions[i0].armor && regions[i1].armor && regions[i2].armor
    ray.direction.set(0, 0, -1)
    for (const p of steel.blade) {
      if (p.x < bounds.min.x || p.x > bounds.max.x || p.y < bounds.min.y || p.y > bounds.max.y) continue
      ray.origin.set(p.x, p.y, 2)
      if (!ray.intersectTriangle(a, b, c, false, hit)) continue
      const distance = p.z - hit.z
      gap = Math.min(gap, distance)
      if (centerBack) armor = Math.min(armor, distance)
    }
  }
  return { gap, armor, leg }
}

test('W01 clears the animated C01 back, ponytail, arms and left leg over three complete loops', t => {
  const rig = fitHero(), carrier = new T.Group(), mixer = new T.AnimationMixer(rig)
  const joint = (name: string) => worldPoint(rig.getObjectByName(name)!)
  // Survey the actual outer collar and belt in bind pose, before sampling the dressed back in motion.
  const point = vec()
  function backAt(y: number) {
    let z = Infinity
    for (let i = 0; i < body.geometry.getAttribute('position').count; i++) {
      body.getVertexPosition(i, point).applyMatrix4(body.matrixWorld)
      if (Math.abs(point.x) < .06 && Math.abs(point.y - y) < .012) z = Math.min(z, point.z)
    }
    assert.ok(Number.isFinite(z))
    return z
  }
  const rake = (backAt(1.05) - backAt(1.38)) / .33
  makeGrasp(rig, false, true)
  body.morphTargetInfluences![body.morphTargetDictionary!.graspRight] = .36
  body.morphTargetInfluences![body.morphTargetDictionary!.relaxLeft] = 1
  carrier.add(fittedWeapon(sword.scene, 'W01'))
  const steel = bladeGeometry(carrier), regions = bodyRegions(body), socket = new WeaponSocket(rig, false)
  for (const role of ['sheathed_idle', 'casual_walk', 'sprint_lean'] as const) {
    mixer.stopAllAction()
    const clip = inPlaceClip(pack.animations.find(c => c.name === names[role])!, rig)
    mixer.clipAction(clip).reset().play()
    const gaps: number[] = [], legs: number[] = [], heights: number[] = []
    for (let i = 0; i < 16; i++) {
      mixer.setTime(clip.duration * i / 16)
      socket.pose(carrier, 'W01', true)
      const readout = socket.measure(carrier, 'W01')!
      assert.equal(readout.onBack, true)
      assert.equal(readout.parent, 'Spine')
      const grip = new T.Vector3(...readout.grip), tip = new T.Vector3(...readout.tip)
      assert.equal(readout.tipHeightAboveWrist, tip.y - joint('RightHand').y)
      const up = joint('neck').sub(joint('Hips')).normalize(), right = joint('RightArm')
      const across = joint('LeftArm').sub(right).projectOnPlane(up).normalize(), back = vec().crossVectors(up, across)
      const axis = vec().setFromMatrixColumn(carrier.matrixWorld, 1), normal = vec().setFromMatrixColumn(carrier.matrixWorld, 2)
      const rear = vec().crossVectors(up.clone().addScaledVector(back, rake), across).normalize()
      const slant = T.MathUtils.radToDeg(axis.angleTo(up)), sweep = T.MathUtils.radToDeg(Math.asin(axis.dot(rear)))
      assert.ok(slant >= 142 && slant <= 148 && sweep >= 4 && sweep <= 7, role + ' angle ' + [slant, sweep])
      assert.ok(normal.dot(back) > .9 && grip.y > right.y && grip.clone().sub(right).dot(back) > 0)
      const hip = joint('Hips')
      assert.ok(grip.clone().sub(joint('Spine')).dot(across) < 0 && tip.clone().sub(hip).dot(across) > 0 && tip.y < hip.y)
      const { gap, armor, leg } = surfaceDistances(carrier, steel, regions, carrier.worldToLocal(tip.clone()))
      assert.ok(gap >= .030 && armor <= .062, role + ' frame ' + i + ' blade-to-back ' + [gap, armor])
      assert.ok(leg >= .060 && tip.y >= .34, role + ' frame ' + i + ' leg/ground ' + [leg, tip.y])
      gaps.push(gap); legs.push(leg); heights.push(tip.y)
    }
    t.diagnostic(role + ' / metres: back ' + Math.min(...gaps).toFixed(4) + '–' + Math.max(...gaps).toFixed(4) +
      ', leg minimum ' + Math.min(...legs).toFixed(4) + ', tip height minimum ' + Math.min(...heights).toFixed(4))
  }
  socket.pose(carrier, 'W01', false)
  assert.equal(socket.measure(carrier, 'W01')!.onBack, false)
})

function arena(ruleset: World['ruleset'] = '2.0', duelRevision = 7) {
  const game = new Combat()
  const { enemies } = game.reset({ seed: 174 })
  game.reset({ seed: 174, initialState: { ruleset, duelRevision,
    enemies: [{ ...enemies[0], mode: 'stun', duration: 9000, x: 3, z: 24 }] } })
  return game
}
function until(game: CombatEngine, tick: number) {
  game.advance(tick - game.state.frame)
}

test('ten clicks 47 ms apart finish the swing in progress at release', () => {
  for (const firstMs of [0, 47]) for (const aim of [{}, { aimDX: 0, aimDZ: -1 }]) {
    const game = arena()
    for (let i = 0; i < 10; i++) {
      const tick = Math.max(1, Math.ceil((firstMs + i * 47) * 60 / 1000))
      until(game, tick - 1)
      game.advance(1, { light: true, ...aim })
    }
    until(game, Math.ceil(470 * 60 / 1000))
    assert.equal(game.state.player.mode, 'light')
    assert.equal(game.state.player.combo, 2)
    assert.equal(game.state.stats.lightAttackCount, 2)
    assert.equal(game.state.buffer, '')
    game.advance(120)
    assert.equal(game.state.player.mode, 'idle')
    assert.equal(game.state.stats.lightAttackCount, 2)
  }
})

test('two post-impact left clicks link combo 1, 2 and 3 at each tested cadence', () => {
  for (const first of [15, 18, 20]) for (const second of [16, 19, 22]) {
    const game = arena(), { player } = game.state
    game.advance(1, { light: true })
    const combos = [player.combo]
    for (const age of [first, second]) {
      game.advance(age - player.age)
      game.advance(1, { light: true })
      while (player.age > 0 && player.mode === 'light') game.advance(1)
      combos.push(player.combo)
    }
    assert.deepEqual(combos, [1, 2, 3])
    game.advance(100)
    assert.equal(game.state.stats.lightAttackCount, 3)
  }
})

test('the recovery gate keeps one replaceable light or heavy input', () => {
  const game = arena(), { player } = game.state
  game.advance(1, { light: true })
  for (const [combo, opens] of [[1, 15], [2, 16]]) {
    assert.equal(player.combo, combo)
    game.advance(opens - player.age - 1)
    game.advance(1, { light: true, aimDX: 1, aimDZ: 0 })
    assert.equal(game.state.buffer, '')
    game.advance(1, { heavy: true })
    assert.equal(game.state.buffer, 'heavy')
    game.advance(1, { light: true })
    assert.equal(game.state.buffer, 'light')
    assert.equal(game.state.bufferExpires, game.state.frame + 12)
    assert.deepEqual(game.state.inputQueue, [])
    game.advance(player.duration - 6 - player.age)
    assert.equal(player.combo, combo + 1)
    assert.equal(player.age, 0)
  }
  game.advance(60)
  assert.equal(game.state.stats.lightAttackCount, 3)
  assert.equal(game.state.stats.heavyAttackCount, 0)
})

test('a directed heavy recovery input can wait for the current swing and preserves its aim', () => {
  const game = arena(), { player } = game.state
  game.advance(1, { heavy: true })
  game.advance(28)
  game.advance(1, { light: true, aimDX: 0, aimDZ: -1 })
  assert.equal(game.state.buffer, '')
  game.advance(1, { light: true, aimDX: 1, aimDZ: 0 })
  assert.equal(game.state.buffer, 'light')
  assert.equal(game.state.bufferExpires, game.state.frame + player.duration - 29)
  game.advance(player.duration - player.age, { aimDX: -1, aimDZ: 0 })
  assert.equal(player.mode, 'light')
  assert.equal(player.facing, Math.PI / 2)
  game.advance(120)
  assert.equal(game.state.stats.lightAttackCount, 1)
})

test('other player actions keep the twelve-tick ordinary buffer', () => {
  for (const mode of ['idle', 'guard', 'recover', 'counter', 'dodge'] as const) {
    const game = arena()
    Object.assign(game.state.player, { mode, stop: .05, age: 1, duration: 24 })
    game.advance(1, { heavy: true })
    assert.equal(game.state.buffer, 'heavy', mode)
    assert.equal(game.state.bufferExpires, game.state.frame + 12, mode)
    assert.deepEqual(game.state.inputQueue, [])
  }
})

test('archived rulesets and pre-7 duels reproduce their original strike-start frames', async () => {
  for (const ruleset of ['1.0', '1.1', '2.0'] as const) {
    for (const revision of ruleset === '2.0' ? [0, 1, 2, 3, 4, 5, 6] : [7]) {
      const game = arena(ruleset, revision), starts = []
      for (let tick = 1; tick <= 140; tick++) {
        const input: Input = tick <= 28 && tick % 3 === 1 ? { light: true, aimDX: 0, aimDZ: -1 }
          : tick === 37 ? { heavy: true } : {}
        game.advance(1, input)
        const { age, mode, combo } = game.state.player
        if (age === 0 && (mode === 'light' || mode === 'heavy')) starts.push([tick, mode, combo])
      }
      // Golden trajectories from the pre-change engine with the identical seed and input tape.
      const firstTwo = [[1, 'light', 1], [22, 'light', 2]]
      assert.deepEqual(starts, firstTwo.concat(ruleset === '2.0'
        ? [[45, 'light', 3], [74, 'light', 1], [95, 'light', 2], [118, 'light', 3]] : [[45, 'heavy', 0]]))
      assert.deepEqual(new Combat().load(game.export()), game.state)
    }
  }
  const tape = JSON.parse(await readFile(new URL('./fixtures/sample-replay.json', import.meta.url), 'utf8'))
  const state = new Combat().load(tape)
  assert.equal(createHash('sha256').update(JSON.stringify(state)).digest('hex'),
    'ed26fc106d3b9b5342ffbdc7c4724a0eddf3b1cad8c25f2ca590dc6b70e24c9a')
})
