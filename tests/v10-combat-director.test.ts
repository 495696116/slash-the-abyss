import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { after, test } from 'node:test'
import { createServer } from 'vite'
import type { Actor, Input, World } from '../src/types.ts'

const modules = await createServer({ configFile: false, logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } })
after(() => modules.close())
const { Combat } = await modules.ssrLoadModule('/src/combat.ts') as typeof import('../src/combat.ts')
const { strikes } = await modules.ssrLoadModule('/src/beats.ts') as typeof import('../src/beats.ts')

function encounter(foes: Partial<Actor>[], player: Partial<Actor> = {}, world: Partial<World> = {}) {
  const game = new Combat(73)
  const base = game.reset({ seed: 73, initialState: { duelRevision: world.duelRevision ?? 9 } })
  game.reset({ seed: 73, initialState: { ...base, energy: 10, effects: [],
    player: { ...base.player, x: 3, z: 37, ...player },
    enemies: foes.map((foe, i) => ({ ...base.enemies[i], x: 3, z: 30.5, facing: 0, ...foe })), ...world } })
  return game
}

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `expected ${expected}, got ${actual}`)
}

function until(game: InstanceType<typeof Combat>, condition: () => boolean, limit = 120) {
  for (let tick = 0; tick < limit && !condition(); tick++) game.advance(1)
  assert.ok(condition(), `condition unmet at frame ${game.state.frame}`)
}

test('the middle gate sentinel charges for 44 ticks and its live shot can be cut or sent back', () => {
  const story = new Combat(73)
  story.advance(1, { command: 'start' })
  assert.equal(story.state.duelRevision, 9)
  const gate = story.state.enemies[1]
  assert.deepEqual([gate.kind, gate.tactic], ['sentinel', 1])
  for (const response of ['cut', 'deflect']) {
    const game = encounter([{ ...gate, x: 3, z: 30.5, cooldown: 0 }])
    const s = game.state, p = s.player, foe = s.enemies[0]
    game.advance(1)
    assert.deepEqual([foe.mode, foe.duration, foe.age], ['cast', 44, 0])
    assert.ok(s.effects.some(fx => fx.type === 'orbCast' && fx.owner === foe.id))
    game.advance(31)
    assert.equal(s.orbs.length, 0)
    game.advance(1)
    assert.equal(s.orbs.length, 1)
    const orb = s.orbs[0], speed = Math.hypot(orb.dx, orb.dz)
    assert.equal(orb.owner, foe.id)
    near(speed, 0.118)
    const gap = () => Math.hypot(p.x - orb.x, p.z - orb.z)
    if (response === 'cut') {
      until(game, () => gap() < 3.5)
      const energy = s.energy, pressed = s.frame
      game.advance(1, { light: true })
      until(game, () => !s.orbs.length, 14)
      assert.ok(Math.abs(p.age - strikes.right.impact) <= 3)
      assert.ok(s.effects.some(fx => fx.type === 'hit' && fx.hue === 198 && fx.size === 1.25 && fx.life === 18))
      near(s.energy - energy, 10 + (s.frame - pressed) * 0.055)
    } else {
      until(game, () => gap() < p.radius + 0.68 + speed)
      const energy = s.energy, hp = p.hp, posture = p.posture
      game.advance(1, { parryPressed: true, guard: true })
      assert.deepEqual([orb.owner, orb.age, p.hp, p.posture], [p.id, 0, hp, posture])
      near(Math.hypot(orb.dx, orb.dz), speed * 1.85)
      near(Math.atan2(orb.dx, orb.dz), Math.atan2(foe.x - orb.x, foe.z - orb.z))
      near(s.energy - energy, 16.055)
      assert.deepEqual([s.stats.parrySuccessCount, s.highlight?.kind, s.notice], [1, 'parry', '剑反　·　破法'])
      assert.ok(s.effects.some(fx => fx.type === 'parry' && fx.life === 22 && fx.owner === p.id))
      near(p.stop, 3 / 60)
      game.advance(3, { guard: true })
      assert.deepEqual([p.age, p.stop], [0, 0])
      game.advance(1, { guard: true })
      assert.equal(p.age, 1)
      const before = [foe.hp, foe.posture]
      until(game, () => !s.orbs.length)
      assert.deepEqual([before[0] - foe.hp, before[1] - foe.posture, p.hp], [38, 46, hp])
      assert.ok(s.effects.some(fx => fx.type === 'parry' && fx.life === 24 && fx.owner === foe.id))
    }
    assert.deepEqual(new Combat().load(game.export()), s)
  }
})

test('only the middle sentinel starts a ranged cast inside the open distance band; casters fire a pair', () => {
  for (const [tactic, gap] of [[0, 6], [2, 6], [1, 4], [1, 10.25]]) {
    const game = encounter([{ tactic, z: 37 - gap, cooldown: 0 }])
    game.advance(1)
    assert.notEqual(game.state.enemies[0].mode, 'cast')
  }
  const game = encounter([{ kind: 'caster', cooldown: 0 }])
  game.advance(33)
  assert.equal(game.state.orbs.length, 2)
  for (const orb of game.state.orbs) near(Math.hypot(orb.dx, orb.dz), 0.118)
})

test('all three swings cut hostile orbs on both edges of the seven-frame forward arc', () => {
  for (const [mode, beat] of [['light', strikes.right], ['heavy', strikes.heavy], ['counter', strikes.counter]] as const) {
    for (const offset of [-4, -3, 0, 3, 4]) {
      const game = encounter([{ mode: 'stun', duration: 9000, z: 22 }],
        { mode, age: beat.impact + offset - 1, duration: beat.frames, combo: 1, lockedTarget: 'shade-0' })
      const s = game.state
      const orb = { id: 100, owner: 'shade-0', x: 3, z: 34.5, dx: 0, dz: 0.01, age: 0 }
      s.orbs = [orb, { ...orb, id: 101, z: 38.8 }, { ...orb, id: 102, owner: s.player.id },
        { ...orb, id: 103, x: 6.9, z: 36.9 }]
      const energy = s.energy
      game.advance(1)
      const cut = Math.abs(offset) <= 3
      assert.deepEqual(s.orbs.map(o => o.id), cut ? [101, 102, 103] : [100, 101, 102, 103])
      near(s.energy - energy, (cut ? 10 : 0) + 0.055)
    }
  }
})

test('the sixteenth guard tick still deflects; a held blade blocks from the front and is open from behind', () => {
  for (const [age, rear] of [[15, false], [16, false], [16, true]] as const) {
    const game = encounter([{ mode: 'stun', duration: 9000 }])
    const s = game.state, p = s.player
    const sign = rear ? 1 : -1, speed = 0.1
    s.orbs.push({ id: 100, owner: s.enemies[0].id, x: p.x, z: p.z + sign * (p.radius + 0.68 + speed * (age + 0.5)),
      dx: 0, dz: -sign * speed, age: 0 })
    game.advance(1, { parryPressed: true, guard: true })
    game.advance(age, { guard: age >= 16 })
    assert.equal(p.parryWindow, age)
    if (age === 15) {
      assert.deepEqual([s.stats.parrySuccessCount, s.orbs[0]?.owner, p.posture], [1, p.id, p.maxPosture])
    } else {
      assert.deepEqual([s.stats.parrySuccessCount, s.orbs.length], [0, 0])
      assert.equal(p.posture, p.maxPosture - (rear ? 0 : 14))
      assert.equal(s.effects.some(fx => fx.type === 'block'), !rear)
    }
    assert.equal(p.hp, p.maxHp - (rear ? 7 : 0))
  }
})

test('a reflected orb targets the surviving caster or nearest survivor and hits the first foe in its path', () => {
  for (const casterAlive of [true, false]) {
    const game = encounter([{ hp: casterAlive ? 150 : 0, mode: 'stun', duration: 9000, x: 3, z: 30 },
      { mode: 'stun', duration: 9000, x: casterAlive ? 3 : 5, z: 34 }])
    const s = game.state, [caster, other] = s.enemies
    const orb = { id: 100, owner: caster.id, x: 3, z: 36, dx: 0, dz: 0.118, age: 20 }
    s.orbs.push(orb)
    game.advance(1, { parryPressed: true })
    const target = casterAlive ? caster : other
    near(Math.atan2(orb.dx, orb.dz), Math.atan2(target.x - orb.x, target.z - orb.z))
    const hp = other.hp
    until(game, () => !s.orbs.length)
    assert.deepEqual([caster.hp, hp - other.hp, other.maxPosture - other.posture], [casterAlive ? 150 : 0, 38, 46])
  }
})

test('a returned spell inflicts its own damage through a shield or from behind, even with blade upgrades', () => {
  for (const facing of [0, Math.PI]) {
    const game = encounter([{ kind: 'shield_guard', facing, z: 34, mode: 'recover', duration: 90 }], {}, { gems: 3 })
    const s = game.state, e = s.enemies[0]
    s.orbs.push({ id: 100, owner: s.player.id, x: e.x, z: e.z + 1, dx: 0, dz: -0.2183, age: 8 })
    game.advance(1)
    assert.deepEqual([e.maxHp - e.hp, e.maxPosture - e.posture, s.orbs.length, s.stats.backHits], [38, 46, 0, 0])
  }
})

test('a heavy inside the late windup deals 46 damage and 71 posture, interrupts, and releases the melee turn', () => {
  const game = encounter([{ z: 35.5, mode: 'windup', duration: 44, posture: 120, maxPosture: 120 }],
    {}, { token: 'shade-0' })
  const s = game.state, e = s.enemies[0]
  game.advance(strikes.heavy.impact, { heavy: true })
  assert.deepEqual([e.mode, e.hp, e.posture], ['windup', e.maxHp, 120])
  game.advance(1)
  assert.deepEqual([e.maxHp - e.hp, 120 - e.posture, e.mode, e.duration, e.counterHitFrame],
    [46, 71, 'stun', 44, s.frame])
  assert.equal(s.notice, '截脉　·　破招')
  assert.ok(s.effects.some(fx => fx.type === 'parry' && fx.hue === 32 && fx.owner === e.id))
  assert.notEqual(s.token, e.id)
  assert.deepEqual(new Combat().load(game.export()), s)
})

test('the 45% threshold and strike type decide interruption, while the three duelists retain their armor', () => {
  for (const [mode, combo, age, hpLoss, postureLoss, critical] of [
    ['heavy', 0, 18, 34, 46, false], ['heavy', 0, 19, 46, 71, true],
    ['light', 1, 31, 15, 12, false], ['light', 3, 31, 32, 19, true], ['counter', 2, 31, 38, 43, true]
  ] as const) {
    const beat = mode === 'heavy' ? strikes.heavy : mode === 'counter' ? strikes.counter : combo === 3 ? strikes.triple : strikes.right
    const game = encounter([{ kind: 'caster', z: 35.7, mode: 'cast', age, duration: 44, posture: 120 }],
      { mode, combo, age: beat.impact - 1, duration: beat.frames })
    const s = game.state, e = s.enemies[0]
    game.advance(1)
    assert.deepEqual([e.maxHp - e.hp, 120 - e.posture, e.counterHitFrame === s.frame], [hpLoss, postureLoss, critical])
    if (critical) {
      assert.ok(e.mode === 'stun' && e.duration >= 34)
      game.advance(20)
      assert.equal(s.orbs.length, 0)
    }
  }
  for (const kind of ['elder', 'swift', 'master'] as const) {
    const game = encounter([{ kind, z: 35.7, mode: 'windup', age: 21, duration: 44, posture: 120, feint: true }],
      { mode: 'counter', age: strikes.counter.impact - 1, duration: strikes.counter.frames, combo: 2 })
    const s = game.state, e = s.enemies[0]
    game.advance(1)
    assert.deepEqual([e.mode, e.maxHp - e.hp, 120 - e.posture, e.counterHitFrame], ['windup', 38, 43, s.frame])
  }
})

test('a perfect roll refunds 15 once, slows 16 ticks and catches a target 6.5 m away on the last landing input', () => {
  for (const timing of ['airborne', 'last', 'expired']) {
    const game = encounter([{ mode: 'strike', age: 4, duration: 16, z: 35.5 },
      { mode: 'stun', duration: 9000, z: 34.31 }])
    const s = game.state, p = s.player, target = s.enemies[1], energy = s.energy
    game.advance(1, { dodge: true, z: 1 })
    assert.deepEqual([p.mode, p.hp, s.bullet, s.highlight?.kind], ['dodge', p.maxHp, 16, 'dodge'])
    near(s.energy - energy, 15.055)
    assert.ok(s.roll!.until >= s.frame + 36)
    if (timing !== 'airborne') {
      game.advance(15)
      assert.equal(s.bullet, 1)
      game.advance(1)
      assert.equal(s.bullet, 0)
      until(game, () => p.mode === 'idle')
      assert.equal(s.roll!.until, s.frame + 36)
      game.advance(timing === 'last' ? 35 : 36)
      const gap = Math.hypot(p.x - target.x, p.z - target.z)
      assert.ok(gap > 6.49 && gap <= 6.5, String(gap))
      near(s.energy - energy, 15 + s.frame * 0.055)
    }
    game.advance(1, { light: true, aimX: target.x, aimZ: target.z })
    if (timing === 'expired') {
      assert.equal(p.mode, 'light')
      continue
    }
    assert.deepEqual([p.mode, p.lockedTarget, s.roll, s.notice], ['counter', target.id, undefined, '回身　·　追风斩'])
    game.advance(strikes.counter.impact)
    assert.equal(target.maxHp - target.hp, 28)
    assert.ok(Math.hypot(p.x - target.x, p.z - target.z) >= 1.25 - 1e-8)
    assert.deepEqual(new Combat().load(game.export()), s)
  }
})

test('the 58th parry follow-up tick accepts a directed click at the outer edge and pays only on impact', () => {
  const game = encounter([{ mode: 'strike', age: 4, duration: 16, z: 35.5 }], { hp: 55 })
  const s = game.state, p = s.player, e = s.enemies[0]
  game.advance(1, { parryPressed: true })
  const opening = s.frame
  assert.deepEqual([s.stats.parrySuccessCount, e.posture, e.parryWindow], [1, 0, 58])
  game.advance(1, { dodge: true, z: 1 })
  game.advance(21)
  const gap = () => Math.hypot(p.x - e.x, p.z - e.z)
  for (let i = 0; i < 30 && gap() < 6.4; i++) game.advance(1, { z: 1 })
  assert.ok(gap() >= 6.4 && gap() <= 6.5, String(gap()))
  game.advance(opening + 57 - s.frame)
  assert.deepEqual([s.roll, e.parryWindow], [undefined, 1])
  const endOfWindow = game.export(), hp = p.hp
  game.advance(1, { light: true, aimX: e.x, aimZ: e.z })
  assert.deepEqual([p.mode, p.lockedTarget, e.parryWindow, p.hp, s.notice], ['execute', e.id, 0, hp, '一闪　·　断金'])
  game.advance(strikes.judgment.impact - 1)
  assert.deepEqual([e.hp, p.hp], [e.maxHp, hp])
  const energy = s.energy
  game.advance(1)
  assert.deepEqual([e.maxHp - e.hp, p.hp, s.highlight?.kind, e.parryWindow], [63, hp + 14, 'execute', 0])
  near(s.energy - energy, 18.055)
  game.advance(20)
  assert.equal(p.hp, hp + 14)
  assert.deepEqual(new Combat().load(game.export()), s)

  const late = new Combat()
  late.load(endOfWindow)
  late.advance(1)
  late.advance(1, { light: true, aimX: e.x, aimZ: e.z })
  assert.equal(late.state.player.mode, 'light')
})

test('a counter retains the close-range first step, connects at exactly 6.5 m and respects that lock radius', () => {
  for (const gap of [2.6, 6.5, 6.51]) {
    const game = encounter([{ z: 37 - gap, mode: 'stun', duration: 90 }], {},
      { focusId: 'shade-0', roll: { x: 3, z: 37, frame: 0, facing: Math.PI, until: 36 } })
    const s = game.state, p = s.player, e = s.enemies[0]
    game.advance(1, { light: true, aimX: e.x, aimZ: e.z })
    assert.equal(p.lockedTarget, gap <= 6.5 ? e.id : undefined)
    if (gap === 2.6) near(37 - p.z, 0.54)
    game.advance(strikes.counter.impact)
    assert.equal(e.maxHp - e.hp, gap <= 6.5 ? 28 : 0)
  }
})

test('both a weapon break and a guarded clash open 58 full ticks; execution cannot refill its own window', () => {
  for (const clash of [false, true]) {
    const game = encounter([{ kind: clash ? 'elder' : 'sentinel', z: 35.7, mode: clash ? 'guard' : 'stun',
      duration: 100, posture: clash ? 8 : 46 }], { hp: 115, mode: clash ? 'light' : 'heavy', combo: 1,
      duration: clash ? strikes.right.frames : strikes.heavy.frames, age: (clash ? strikes.right.impact : strikes.heavy.impact) - 1 },
      { energy: 96 })
    const s = game.state, p = s.player, e = s.enemies[0]
    game.advance(1)
    assert.equal(e.parryWindow, 58)
    assert.equal(s.effects.some(fx => fx.type === 'clash'), clash)
    game.advance(40)
    assert.equal(e.parryWindow, 18)
    game.advance(1, { light: true })
    assert.equal(p.mode, 'execute')
    game.advance(strikes.judgment.impact)
    assert.deepEqual([p.hp, s.energy, e.parryWindow], [p.maxHp, 100, 0])
  }
})

test('a lost execution target gives no reward on the impact tick', () => {
  const game = encounter([{ z: 35.7, mode: 'stun', duration: 90 }], { hp: 55, mode: 'execute', follow: true,
    duration: strikes.judgment.frames, age: strikes.judgment.impact - 1, lockedTarget: 'departed' })
  const s = game.state
  game.advance(1)
  assert.deepEqual([s.player.hp, s.enemies[0].hp, s.player.follow], [55, s.enemies[0].maxHp, false])
  near(s.energy, 10.055)
})

test('revision eight matches the pre-V10 world on every tick, and the archived replay keeps its digest', async () => {
  const game = encounter([{ tactic: 1, cooldown: 0 }, { kind: 'caster', x: 4, z: 29, cooldown: 16 }],
    { hp: 80 }, { duelRevision: 8 })
  const presses = new Map<number, Input>([
    [60, { heavy: true }], [93, { dodge: true, x: 1 }], [97, { light: true }],
    [134, { parryPressed: true, guard: true }], [165, { light: true }], [205, { heavy: true }]
  ])
  const digest = createHash('sha256')
  for (let frame = 1; frame <= 260; frame++) {
    const held: Input = frame < 60 ? { z: -1 } : frame > 134 && frame <= 158 ? { guard: true } : {}
    game.advance(1, presses.get(frame) ?? held)
    digest.update(JSON.stringify(game.state))
  }
  assert.equal(digest.digest('hex'), 'a5820f9f84d641ddb718e6b55020f9359dc8bd5a65a417d3897d267626e1111a')
  assert.deepEqual(new Combat().load(game.export()), game.state)

  const tape = JSON.parse(await readFile(new URL('./fixtures/sample-replay.json', import.meta.url), 'utf8'))
  const restored = new Combat().load(tape)
  assert.equal(createHash('sha256').update(JSON.stringify(restored)).digest('hex'),
    'ed26fc106d3b9b5342ffbdc7c4724a0eddf3b1cad8c25f2ca590dc6b70e24c9a')
})
