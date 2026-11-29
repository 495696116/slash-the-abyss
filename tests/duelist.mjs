// The same keyboard decisions drive fixed-step review and wall-clock play. Reads never change actors.
export function duelist(s) {
  const p = s.player,
    foes = s.enemies.filter((e) => e.hp > 0)
  const dist = (e) => Math.hypot(e.x - p.x, e.z - p.z)
  if (
    s.ruleset === '2.0' &&
    (!foes.length || (s.stage === 3 && !s.bossEntered) || Math.min(...foes.map(dist)) > 8)
  ) {
    // Follow a distant opponent through the bend; once the seal is clear walk to its opening.
    const next = foes.sort((a, b) => dist(a) - dist(b))[0]
    const x = next && s.stage !== 3 ? next.x : s.stage === 1 ? -2.1 : s.stage === 2 ? 1.1 : 1.5
    return {
      x: Math.abs(x - p.x) > 0.53 ? Math.sign(x - p.x) : 0,
      z: next && s.stage !== 3 && next.z > p.z + 1 ? 1 : -1
    }
  }
  if (s.ruleset === '2.0' && p.hp <= 75 && s.flasks > 0) return { drink: true }
  const marked = foes.find((e) => e.parryWindow > 0 && dist(e) < 5)
  const foe = marked || foes.find((e) => e.id === s.token) || foes.sort((a, b) => dist(a) - dist(b))[0]
  if (!foe) return {}
  const dx = foe.x - p.x,
    dz = foe.z - p.z,
    n = dist(foe)
  const cardinal = (v) => (Math.abs(v) < 0.28 ? 0 : Math.sign(v))
  const approach = { x: cardinal(dx / Math.max(n, 0.1)), z: cardinal(dz / Math.max(n, 0.1)) }
  const sidestep = { x: cardinal(dz / Math.max(n, 0.1)), z: -cardinal(dx / Math.max(n, 0.1)) }
  const imminent = s.swordWaves?.some(
    (w) => !w.hit && Math.abs(Math.hypot(w.x - p.x, w.z - p.z) - (0.43 + w.age * 0.16)) < 1.7
  )
  if (imminent && p.cooldown === 0) return { ...approach, dodge: true }
  if (marked) return { light: true }
  const rush = foe.mode === 'rushAim' || foe.mode === 'rush'
  if ((foe.mode === 'windup' || rush) && n < (rush ? 5.3 : 3.6)) {
    if (foe.mode === 'rush' || foe.age >= foe.duration - (rush ? 7 : 4)) return { guard: true }
    if (p.mode !== 'guard' && p.mode !== 'idle' && foe.age > foe.duration - 12 && p.cooldown === 0)
      return { ...sidestep, dodge: true }
    return {}
  }
  if (foe.mode === 'strike' && n < 3.25) return { guard: true }
  if (foe.mode === 'awaken' && n < 3.8) return { ...sidestep }
  if (n < 4.0 && s.souls[0] && s.soulCooldowns[0] === 0) return { q: true }
  if (n < 4.0 && s.souls[1] && s.soulCooldowns[1] === 0) return { e: true }
  if (n > 1.88) return approach
  if (
    foe.kind === 'shield_guard' &&
    foe.mode !== 'stun' &&
    Math.cos(Math.atan2(-dx, -dz) - foe.facing) > -0.25
  )
    return sidestep
  if (!['idle', 'guard'].includes(p.mode)) return {}
  const attacks = s.stats.lightAttackCount + s.stats.heavyAttackCount
  return attacks % 4 === 2 || foe.kind === 'storm_brute' ? { heavy: true } : { light: true }
}
