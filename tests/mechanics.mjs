import assert from 'node:assert/strict'
export async function verifyMechanics(page) {
  const results = await page.evaluate(() => {
    const api = window.__ZHANYUAN_DEBUG__
    const d = {
        ...api,
        reset: (opts) => api.reset({ ...opts, initialState: { ...opts.initialState, ruleset: '1.1' } })
      },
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

export async function verifyMountainCombat(page) {
  const result = await page.evaluate(() => {
    const game = window.__ZHANYUAN_DEBUG__
    const initial = game.reset({ seed: 174, stage: 1 })
    const player = { ...initial.player, x: 3, z: 37, facing: Math.PI }
    const foe = { ...initial.enemies[0], x: 3, z: 35.83, facing: 0, cooldown: 220 }
    const observer = { ...initial.enemies[1], x: 5.8, z: 39.4, cooldown: 220 }
    const start = (enemy = {}, world = {}) =>
      game.reset({
        seed: 174,
        stage: 1,
        initialState: {
          player: { ...player },
          enemies: [{ ...foe, ...enemy }, { ...observer }],
          token: foe.id,
          ...world
        }
      })
    start({}, { orbs: [{ id: 777, owner: 'caster', x: 2.1, z: 35.7, dx: 0, dz: 0.005, age: 0 }] })
    const light = game.step(10, { light: true })
    start()
    const heavy = game.step(26, { heavy: true })
    start({}, { duelRevision: 5 })
    const previousLight = game.step(10, { light: true })
    start({}, { duelRevision: 5 })
    const previousHeavy = game.step(26, { heavy: true })
    start({ mode: 'strike', age: 4, duration: 17 })
    const parry = game.step(1, { guard: true })
    const buffered = game.step(1, { light: true })
    const finisher = game.step(8, {})
    const drops = ['L01', 'L02'].map((item, i) => ({
      id: 998 + i,
      item,
      x: 3,
      z: 37,
      dx: 0,
      dz: 0,
      age: 52,
      flight: -1
    }))
    const probe = game.reset({ stage: 2 })
    const brothers = probe.enemies.map((a, i) => ({
      ...a,
      x: probe.player.x + (i ? 0 : 2.1),
      z: probe.player.z - 1.12 - (i ? 0 : 1.2),
      mode: i ? 'strike' : 'idle',
      age: i ? 4 : 0,
      duration: 36,
      burst: 0,
      cooldown: 200
    }))
    game.reset({
      stage: 2,
      initialState: {
        player: { ...probe.player, facing: Math.PI },
        enemies: brothers,
        brothers: { ...probe.brothers, intro: true },
        token: 'swift'
      }
    })
    const cover = game.step(1, { guard: true })
    const continues = game.step(32, {})
    const queued = start()
    game.step(10, { light: true })
    game.step(1, { heavy: true })
    const queuedLight = game.step(1, { light: true })
    const replay = game.exportReplayBundle()
    const again = game.loadReplayBundle(replay)
    start({}, { duelRevision: 6 })
    game.step(10, { light: true })
    game.step(1, { heavy: true })
    const oldQueue = game.step(1, { light: true })
    game.reset({ stage: 1, initialState: { ...queued, impactRevision: 0 } })
    const archived = game.step(10, { light: true })
    start({}, { drops, energy: 20, flasks: 0, player: { ...player, hp: 50 } })
    const picked = game.step(32, {})
    const healed = game.step(1, { drink: true })
    return {
      cover: {
        covers: cover.brothers.covers,
        elder: cover.enemies[0].mode,
        swift: cover.enemies[1].mode,
        firstBreak: cover.brothers.firstBreak,
        after: continues.enemies[0].mode
      },
      queuedInputs: [queuedLight.buffer, ...queuedLight.inputQueue.map((e) => e.key)],
      archivedInputs: [oldQueue.buffer, ...oldQueue.inputQueue.map(e => e.key)],
      queueReplay: again.buffer === queuedLight.buffer && JSON.stringify(again.inputQueue) === JSON.stringify(queuedLight.inputQueue),
      archivedLightStop: archived.player.stop,
      v41HitStop: [previousLight.player.stop, previousHeavy.player.stop],
      lightHitStop: light.player.stop,
      heavyHitStop: heavy.player.stop,
      parryHitStop: parry.player.stop,
      finisherFrames: parry.enemies[0].parryWindow,
      orbDestroyed: !light.orbs.length,
      buffered: buffered.buffer,
      finisher: finisher.player.mode,
      nearbyEnemyContinued: buffered.enemies[1].walk > parry.enemies[1].walk,
      victimHeld: buffered.enemies[0].age === parry.enemies[0].age,
      gems: picked.gems,
      flasks: picked.flasks,
      pickups: picked.pickupSerial,
      afterHealing: healed.player.hp,
      consumedFlask: healed.flasks === 0,
      energyGain: picked.energy - 20
    }
  })
  assert.equal(result.cover.covers, 1)
  assert.equal(result.cover.elder, 'cover')
  assert.equal(result.cover.swift, 'stun')
  assert.equal(result.cover.firstBreak, 'swift')
  assert.deepEqual(result.queuedInputs, ['light'])
  assert.deepEqual(result.archivedInputs, ['heavy', 'light'])
  assert.ok(result.queueReplay)
  assert.equal(result.archivedLightStop, 0.065)
  assert.deepEqual(result.v41HitStop, [0.07, 0.125])
  assert.equal(result.lightHitStop, 0.065)
  assert.equal(result.heavyHitStop, 0.11)
  assert.equal(result.parryHitStop, 0.125)
  assert.equal(result.finisherFrames, 51)
  assert.equal(result.buffered, 'light')
  assert.equal(result.finisher, 'execute')
  assert.ok(result.orbDestroyed && result.nearbyEnemyContinued && result.victimHeld)
  assert.equal(result.pickups, 2)
  assert.equal(result.gems, 1)
  assert.equal(result.flasks, 1)
  assert.ok(result.consumedFlask && result.afterHealing > 50 && result.energyGain >= 25)
  return result
}
