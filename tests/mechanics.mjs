import assert from 'node:assert/strict'
export async function verifyMechanics(page) {
  const results = await page.evaluate(() => {
    const d = window.__ZHANYUAN_DEBUG__,
      base = d.reset({ seed: 174, stage: 1 })
    const player = { ...base.player, x: 0, z: 0, facing: Math.PI },
      enemy = { ...base.enemies[0], x: 0, z: -1.17, facing: 0, cooldown: 200 }
    const spectator = { ...base.enemies[1], x: 3.4, z: 2.8, cooldown: 200 }
    const setup = (e = {}, p = {}, extra = {}) =>
      d.reset({
        seed: 174,
        stage: 1,
        initialState: {
          player: { ...player, ...p },
          enemies: [{ ...enemy, ...e }, { ...spectator }],
          token: enemy.id,
          ...extra
        }
      })
    setup({ mode: 'strike', age: 4, duration: 17 })
    const parry = d.step(1, { guard: true })
    const buffered = d.step(1, { light: true }),
      fixed = buffered.enemies[0],
      other = buffered.enemies[1]
    const execute = d.step(8, {})
    setup({ mode: 'strike', age: 4, duration: 17 }, { mode: 'guard', age: 15 }, { guardHeld: true })
    const late = d.step(1, { guard: true })
    setup()
    const contact = d.step(10, { light: true })
    const dodgeBuffer = d.step(1, { dodge: true })
    const cancel = d.step(5, {})
    setup({ kind: 'shield_guard' })
    const shield = d.step(10, { light: true })
    setup({ kind: 'shield_guard', facing: Math.PI })
    const back = d.step(10, { light: true })
    setup({ kind: 'storm_brute', burst: 2 })
    const shock = d.step(10, { light: true })
    setup(
      { x: 0, z: -3.9 },
      {},
      {
        souls: [
          {
            name: '玄渊引星',
            shape: 'vortex_pull',
            trigger: 'active_skill',
            hue: 255,
            radius: 5.7,
            knockback: 0,
            pull: 3.8,
            intent: '黑洞',
            source: 'local'
          }
        ]
      }
    )
    const vortex = d.step(1, { q: true })
    const two = d.reset({ seed: 174, stage: 2 })
    two.ai.law.arenaShrinkLightning = true
    d.reset({ seed: 174, stage: 2, initialState: { stageTick: 4000, ai: two.ai } })
    d.step(1, {})
    const contracted = d.scanWalkableGrid()
    const third = d.reset({ stage: 3, seed: 174 }),
      m = third.enemies[0]
    function meetWave(posture, mode) {
      d.reset({
        stage: 3,
        seed: 174,
        initialState: {
          bossPhase: 2,
          token: m.id,
          enemies: [{ ...m, x: 0, z: 0, mode: 'wave', age: 4, duration: 48 }],
          player: {
            ...third.player,
            x: 0,
            z: 2.15,
            mode,
            age: mode === 'dodge' ? 5 : 20,
            duration: mode === 'dodge' ? 22 : 0,
            posture
          },
          guardHeld: mode === 'guard',
          swordWaves: [{ x: 0, z: 0, age: 8, hit: false }]
        }
      })
      const a = d.step(1, { guard: mode === 'guard' })
      return {
        hp: a.player.hp,
        posture: a.player.posture,
        mode: a.player.mode,
        hit: a.swordWaves[0]?.hit
      }
    }
    const waveBlock = meetWave(100, 'guard'),
      waveBreak = meetWave(35, 'guard'),
      waveDodge = meetWave(100, 'dodge')
    return {
      waveBlock,
      waveBreak,
      waveDodge,
      parry: parry.stats.parrySuccessCount,
      window: parry.enemies[0].parryWindow,
      posture: parry.player.posture,
      parryStop: parry.player.stop,
      buffered: buffered.buffer,
      clashFrozen: fixed.age === parry.enemies[0].age,
      spectatorMoved: other.walk > parry.enemies[1].walk,
      execute: execute.player.mode,
      latePosture: late.player.posture,
      lightStop: contact.player.stop,
      dodgeBuffer: dodgeBuffer.buffer,
      cancel: cancel.player.mode,
      frontHp: shield.enemies[0].hp,
      backHp: back.enemies[0].hp,
      maxHp: enemy.hp,
      shock: shock.effects.some((e) => e.type === 'recoil'),
      vortexDistance: Math.hypot(vortex.enemies[0].x, vortex.enemies[0].z),
      contracted
    }
  })
  assert.equal(results.waveBlock.hp, 120)
  assert.ok(results.waveBlock.hit && results.waveBlock.posture < 30)
  assert.equal(results.waveBreak.mode, 'stun')
  assert.ok(results.waveBreak.hp < 120)
  assert.equal(results.waveDodge.hp, 120)
  assert.ok(results.waveDodge.hit)
  assert.equal(results.parry, 1)
  assert.equal(results.window, 51)
  assert.equal(results.posture, 100)
  assert.equal(results.parryStop, 0.115)
  assert.equal(results.buffered, 'light')
  assert.ok(results.clashFrozen && results.spectatorMoved)
  assert.equal(results.execute, 'execute')
  assert.ok(results.latePosture < 100)
  assert.equal(results.lightStop, 0.065)
  assert.equal(results.dodgeBuffer, 'dodge')
  assert.equal(results.cancel, 'dodge')
  assert.equal(results.frontHp, results.maxHp)
  assert.ok(results.backHp < results.maxHp)
  assert.ok(results.shock)
  assert.ok(results.vortexDistance < 3)
  assert.equal(results.contracted.stuckPoints, 0)
  assert.ok(results.contracted.sampledCells < 1200)
  return results
}
