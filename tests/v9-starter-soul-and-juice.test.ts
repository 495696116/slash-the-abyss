import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { after, test } from 'node:test'
import { createServer } from 'vite'
import { localSoul } from '../shared/rules.mjs'
import type { Combat as Game } from '../src/combat.ts'
import type { World } from '../src/types.ts'

const modules = await createServer({ configFile: false, logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } })
after(() => modules.close())
const { Combat } = await modules.ssrLoadModule('/src/combat.ts') as typeof import('../src/combat.ts')
const start = () => {
  const game = new Combat(73)
  game.advance(1, { command: 'start' })
  return game
}

test('the opening title and fresh first-stage reset grant one immediately castable master art', () => {
  for (const game of [start(), new Combat()]) {
    const s = game.state.phase === 'title' ? game.reset({ stage: 1 }) : game.state
    assert.equal(s.souls.length, 1)
    assert.deepEqual(s.souls[0], {
      ...localSoul('沧溟三叠寒芒刀气'), name: '沧溟·三叠寒芒', shape: 'wave_triple', school: 'wave_triple',
      trigger: 'combo_finisher', hue: 196, secondaryHue: 42, radius: 5.8, knockback: 1.45, pull: 0,
      inscription: '先师亲授破雾首式，Q键疾发或三连终式觉醒。'
    })
    game.advance(1, { q: true })
    const wave = s.effects.find(e => e.type === 'wave_triple')!
    assert.deepEqual([wave.owner, wave.hue, wave.secondaryHue, wave.age], [s.player.id, 196, 42, 0])
    assert.equal(s.soulCooldowns[0], 210)
    game.advance(209)
    assert.equal(s.soulCooldowns[0], 1)
    game.advance(1, { q: true })
    assert.equal(s.soulCooldowns[0], 210)
    assert.deepEqual(new Combat().load(game.export()), s)
  }
})

function thirdStrike(game: Game) {
  const p = game.state.player
  game.advance(1, { light: true })
  for (const combo of [2, 3]) {
    game.advance(18 - p.age)
    game.advance(1, { light: true })
    for (let i = 0; i < 30 && p.combo < combo; i++) game.advance(1)
    assert.equal(p.combo, combo)
  }
  game.advance(11 - p.age)
}

test('a third light strike and a manual Q can each fire while the other is cooling down', () => {
  for (const manualFirst of [false, true]) {
    const game = start(), s = game.state
    if (manualFirst) game.advance(14, { q: true })
    thirdStrike(game)
    assert.ok(s.effects.some(e => e.type === 'wave_triple' && e.age === 0))
    assert.equal(s.soulCooldowns[3], 185)
    if (manualFirst) assert.ok(s.soulCooldowns[0] > 0)
    else {
      assert.equal(s.soulCooldowns[0], 0)
      game.advance(1, { q: true })
      assert.equal(s.effects.filter(e => e.type === 'wave_triple').length, 2)
      assert.deepEqual([s.soulCooldowns[0], s.soulCooldowns[3]], [210, 184])
    }
    assert.deepEqual(new Combat().load(game.export()), s)
  }
})

test('the gate replaces the starter, the bridge unlocks F and its gift flies before collection', () => {
  const game = start(), s = game.state
  const wave = localSoul('寒月斩落六瓣冰环'), thunder = localSoul('弹反后紫雷连锁')
  // Move to the open gate, then use the same judgment/forge/continue commands as the two seals.
  s.player.z = 17
  s.enemies = []
  game.advance(1)
  assert.equal(s.phase, 'interlude')
  function seal(soul: typeof wave) {
    game.advance(1, { command: 'judge', verdict: s.ai })
    game.advance(1, { command: 'forge', soul })
    game.advance(1, { command: 'continue' })
  }
  seal(wave)
  assert.equal(s.stage, 2)
  assert.deepEqual(s.souls, [wave])
  s.brothers!.intro = true
  for (const foe of s.enemies) foe.hp = 0
  game.advance(1)
  assert.equal(s.phase, 'bridgeYield')
  game.advance(16)
  assert.deepEqual(s.effects.filter(e => e.type === 'lootLanded').map(e => e.hue), [43, 150])
  game.advance(120)
  assert.deepEqual(s.drops.map(d => d.flight), [18, 18])
  game.advance(14)
  assert.equal(s.pickupSerial, 2)
  assert.equal(s.effects.filter(e => e.type === 'pickup').length, 2)
  assert.equal(s.phase, 'interlude')
  seal(thunder)
  assert.equal(s.stage, 3)
  assert.deepEqual(s.souls, [wave, thunder])
  game.advance(1, { e: true })
  assert.ok(s.effects.some(e => e.type === 'thunder_chain'))
})

test('free trial fills missing arts and keeps forged ones, with Q, F and V ready at entry', () => {
  const forged = localSoul('寒月斩落六瓣冰环'), second = localSoul('闪避分身')
  const direct = new Combat().reset({ stage: 3, initialState: { freeTrial: true } })
  assert.deepEqual(direct.souls.map(soul => soul.name), ['沧溟·三叠寒芒', '九霄·紫电连环'])
  assert.deepEqual(new Combat().reset({ stage: 3, initialState: { freeTrial: true, souls: [] } }).souls, [])
  for (const souls of [[], [forged], [forged, second]]) {
    const game = new Combat(), s = game.reset({ initialState: { ...game.state, phase: 'victory', souls } })
    game.advance(1, { command: 'trial' })
    assert.equal(s.stage, 3)
    assert.ok(s.freeTrial)
    assert.deepEqual(s.soulCooldowns.slice(0, 3), [0, 0, 0])
    assert.ok(s.energy >= 80)
    assert.equal(s.souls.length, 2)
    assert.equal(s.souls[0].name, souls[0]?.name ?? '沧溟·三叠寒芒')
    assert.equal(s.souls[1].name, souls[1]?.name ?? '九霄·紫电连环')
    assert.deepEqual(new Combat().load(game.export()), s)
  }
})

test('judgment takes a twenty-frame stance and releases its slow motion after sixteen ticks', () => {
  const game = start(), s = game.state
  game.advance(1, { ult: true })
  assert.deepEqual([s.player.mode, s.player.duration, s.bullet], ['cast', 20, 16])
  assert.ok(s.effects.some(e => e.type === 'sword_judgment' && e.age === 0))
  game.advance(15)
  assert.equal(s.bullet, 1)
  game.advance(1)
  assert.equal(s.bullet, 0)
  assert.deepEqual(new Combat().load(game.export()), s)
  const cancel = start()
  cancel.advance(1, { ult: true })
  cancel.advance(1, { dodge: true })
  assert.equal(cancel.state.player.mode, 'cast')
  cancel.advance(10)
  assert.equal(cancel.state.player.mode, 'dodge')
})

test('two defeated sentinels throw both item grades, chime on landing and grant each reward once', () => {
  const game = new Combat(), base = game.reset({ seed: 73 })
  const enemies = base.enemies.map((foe, i) => ({ ...foe, mode: 'stun' as const, duration: 9000,
    ...(i < 2 && { hp: 1, x: 1.65 + i * 2.85, z: 34.75 - i * .25 }) }))
  const s = game.reset({ seed: 73, initialState: { ...base, enemies,
    player: { ...base.player, x: 3.1, z: 39.65 }, energy: 100 } })
  game.advance(1, { ult: true })
  assert.deepEqual(s.drops.map(d => d.item), ['L01', 'L02'])
  game.advance(35)
  assert.ok(s.drops.every(d => d.age === 36 && d.flight < 0))
  assert.ok(!s.effects.some(e => e.type === 'lootLanded'))
  game.advance(1)
  assert.deepEqual(s.effects.filter(e => e.type === 'lootLanded').map(e => [e.hue, e.age]), [[150, 0], [43, 0]])
  game.advance(20)
  assert.equal(s.pickupSerial, 0)
  const gold = s.drops[1]
  for (let i = 0; i < 75 && s.drops.some(d => d.flight < 0); i++) {
    const dx = gold.x + gold.dx - s.player.x, dz = gold.z + gold.dz - s.player.z
    const range = Math.hypot(dx, dz)
    game.advance(1, { x: dx / range, z: dz / range })
  }
  assert.ok(s.drops.every(d => d.flight > 0))
  game.advance(32)
  assert.deepEqual([s.drops.length, s.flasks, s.gems, s.pickupSerial], [0, 2, 1, 2])
  game.advance(60)
  assert.equal(s.pickupSerial, 2)
  assert.deepEqual(new Combat().load(game.export()), s)
})

test('explicit snapshots, archived first chapters and the shipped replay retain their original loadouts and timing', async () => {
  const soul = localSoul('弹反时紫雷连锁')
  const fixtures: Partial<World>[] = [{}, { souls: [] }, { chapterRevision: 2 }, { duelRevision: 7 },
    { ruleset: '1.0' }, { ruleset: '1.1' }, { ruleset: '2.0', chapterRevision: 3, duelRevision: 8, souls: [] }]
  for (const fixture of fixtures) {
    const game = new Combat(), s = game.reset({ initialState: { ...fixture, phase: 'title' } })
    game.advance(1, { command: 'start' })
    game.advance(1, { q: true })
    assert.deepEqual(s.souls, [])
    assert.ok(!s.effects.some(e => e.type === 'wave_triple'))
    assert.deepEqual(new Combat().load(game.export()), s)
  }
  for (const ruleset of ['1.0', '1.1', '2.0'] as const) {
    const game = new Combat(), s = game.reset({ initialState: { ruleset, duelRevision: 7, souls: [soul] } })
    game.advance(1, { q: true })
    assert.deepEqual(s.souls, [soul])
    assert.equal(s.soulCooldowns[0], ruleset === '1.0' ? 100 : 265)
    assert.deepEqual(new Combat().load(game.export()), s)
  }
  const tape = JSON.parse(await readFile(new URL('./fixtures/sample-replay.json', import.meta.url), 'utf8'))
  const restored = new Combat().load(tape)
  assert.equal(createHash('sha256').update(JSON.stringify(restored)).digest('hex'),
    'ed26fc106d3b9b5342ffbdc7c4724a0eddf3b1cad8c25f2ca590dc6b70e24c9a')
})
