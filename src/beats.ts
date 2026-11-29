import type { Actor } from './types'
export const strikes = {
  counter: { frames: 24, impact: 6, slideStart: 0, clipImpact: 0.48 },
  right: { frames: 27, impact: 9, slideStart: 3, clipImpact: 0.43 },
  left: { frames: 29, impact: 9, slideStart: 3, clipImpact: 0.44 },
  triple: { frames: 35, impact: 11, slideStart: 2, clipImpact: 0.51 },
  heavy: { frames: 53, impact: 25, slideStart: 12, clipImpact: 0.56 },
  judgment: { frames: 35, impact: 6, slideStart: 0, clipImpact: 0.49 }
}
export function strikeBeat(a: Actor) {
  if (a.mode === 'counter') return strikes.counter
  return a.mode === 'heavy'
    ? strikes.heavy
    : a.mode === 'execute'
      ? strikes.judgment
      : a.combo === 3
        ? strikes.triple
        : a.combo === 2
          ? strikes.left
          : strikes.right
}

export function perilous(a: Actor) {
  return (
    a.hp > 0 &&
    (a.mode === 'rushAim' ||
      a.mode === 'waveAim' ||
      (a.mode === 'windup' &&
        (a.kind === 'elder' ||
          a.kind === 'storm_brute' ||
          (a.kind === 'master' && a.feint) ||
          (a.kind === 'sentinel' && a.tactic === 2))))
  )
}
