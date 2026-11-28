import * as T from 'three'
import type { Actor } from './types'
const clamp = T.MathUtils.clamp
const ease = (k: number) => {
  k = clamp(k, 0, 1)
  return k * k * (3 - 2 * k)
}
export const cuts = (a: Actor) => ['light', 'heavy', 'execute', 'strike', 'windup'].includes(a.mode)
export function cutMotion(a: Actor, age = a.age) {
  const heavy = a.mode === 'heavy' || a.mode === 'execute',
    reversed = a.combo === 2
  const duration = Math.max(1, a.duration),
    p = clamp(age / duration, 0, 1)
  const start = a.mode === 'strike' || a.mode === 'execute' ? 0.06 : heavy ? 0.38 : 0.2
  const end = a.mode === 'strike' ? 0.52 : heavy ? 0.65 : 0.59
  let sweep: number
  if (a.mode === 'windup') sweep = -0.53 - 0.43 * ease(p / 0.72)
  else if (p < start) sweep = -0.46 - 0.54 * ease(p / Math.max(0.01, start - 0.067))
  else if (p < end) sweep = -1 + 2.04 * ease((p - start) / (end - start))
  else if (p < end + 0.14) sweep = 1.04 + 0.09 * Math.sin(((p - end) / 0.14) * Math.PI * 0.78)
  else sweep = 1.1 - 0.93 * ease((p - end - 0.14) / (1 - end - 0.14))
  const side = reversed ? -1 : 1
  const az = (sweep * (heavy ? 1.88 : 1.65) - 0.1) * side
  const rise = (heavy ? 0.69 : 0.32) * -sweep + (reversed ? 0.21 : 0.08)
  const bearing = new T.Vector3(Math.sin(az), rise, Math.cos(az)).normalize()
  const grip = new T.Vector3(
    -0.16 + Math.sin(az) * 0.44,
    0.08 - sweep * (heavy ? 0.18 : 0.09),
    0.24 + Math.cos(az) * 0.32
  )
  return { grip, bearing, sweep: sweep * side, progress: p, start, end }
}
export function martialStance(a: Actor, time: number, peace: boolean) {
  const enemy = !['student', 'master'].includes(a.kind),
    cut = cuts(a),
    thrust = a.mode === 'rush' || a.mode === 'rushAim'
  const c = cut ? cutMotion(a) : null,
    breathing = Math.sin(time * (enemy ? 2.7 : 2.0)) * 0.01
  const drop = peace
    ? 0.015
    : a.mode === 'dodge'
      ? 0.32
      : enemy
        ? 0.19
        : cut
          ? 0.205
          : a.mode === 'guard'
            ? 0.18
            : 0.12
  const pitch = peace
    ? 0.025
    : a.mode === 'dodge'
      ? 0.66
      : thrust
        ? 0.52
        : c
          ? 0.335 + 0.16 * Math.abs(c.sweep)
          : enemy
            ? 0.42
            : 0.2
  const twist = peace ? 0.035 : c ? c.sweep * 0.5 : thrust ? -0.45 : enemy ? 0.14 : 0.2
  return {
    drop: drop + breathing,
    pitch,
    twist,
    shift: peace ? 0 : c ? c.sweep * 0.083 : thrust ? 0.06 : 0.012
  }
}
