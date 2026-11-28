export interface Point {
  x: number
  z: number
}
export const playerRadius = 0.35
export const pillars = [
  { x: -6.9, z: -2.1, r: 0.68, h: 3.1 },
  { x: 6.8, z: 0.5, r: 0.72, h: 2.7 },
  { x: -5.4, z: 4.8, r: 0.52, h: 1.35 }
]
const lobes = [
  [0, 0, 7.5],
  [-2.9, -0.9, 5.6],
  [3.1, -0.2, 5.55],
  [0.8, 2.4, 5.7],
  [0, -3.4, 5.55]
]
const smoothMin = (a: number, b: number, k: number) =>
  Math.min(a, b) - Math.max(k - Math.abs(a - b), 0) ** 2 / (4 * k)
export function field(x: number, z: number) {
  let d = 100
  for (const [cx, cz, r] of lobes) d = smoothMin(d, Math.hypot(x - cx, (z - cz) * 1.06) - r, 1.18)
  return d
}
export function shoreline(theta: number) {
  let lo = 0,
    hi = 14
  const x = Math.cos(theta),
    z = Math.sin(theta)
  for (let i = 0; i < 18; i++) {
    const m = (lo + hi) / 2
    if (field(x * m, z * m) < 0) lo = m
    else hi = m
  }
  return { x: x * lo, z: z * lo }
}
export function clearance(x: number, z: number, r: number, limit = 20) {
  let d = Math.min(-field(x, z) - r, limit - Math.hypot(x, z) - r)
  for (const p of pillars) d = Math.min(d, Math.hypot(x - p.x, z - p.z) - p.r - r)
  return d
}
export function constrain(p: Point, r: number, limit = 20) {
  for (let i = 0; i < 5; i++) {
    const d = clearance(p.x, p.z, r, limit)
    if (d >= -0.0001) break
    const dx = clearance(p.x + 0.006, p.z, r, limit) - clearance(p.x - 0.006, p.z, r, limit)
    const dz = clearance(p.x, p.z + 0.006, r, limit) - clearance(p.x, p.z - 0.006, r, limit)
    const length = Math.hypot(dx, dz)
    if (length < 0.00001) {
      p.x += 0.02
      continue
    }
    p.x += (dx / length) * (-d + 0.001)
    p.z += (dz / length) * (-d + 0.001)
  }
  return p
}
export function scanWalkableGrid(limit = 20) {
  const cells = new Set<string>(),
    stuck: { x: number; z: number }[] = []
  const spacing = 0.32,
    radius = playerRadius
  const dirs = [
    [-1, -1],
    [0, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [0, 1],
    [1, 1]
  ]
  let attempts = 0,
    advances = 0
  for (let i = -32; i <= 32; i++)
    for (let j = -32; j <= 32; j++) {
      const x = i * spacing,
        z = j * spacing
      if (clearance(x, z, radius, limit) < 0) continue
      cells.add(i + ',' + j)
      let exits = 0
      for (const [dx, dz] of dirs) {
        const n = Math.hypot(dx, dz),
          p = { x, z }
        for (let k = 0; k < 5; k++) {
          p.x += (dx / n) * 0.06
          p.z += (dz / n) * 0.06
          constrain(p, radius, limit)
        }
        attempts++
        if (clearance(p.x, p.z, radius, limit) >= -0.002 && Math.hypot(p.x - x, p.z - z) > 0.14) {
          exits++
          advances++
        }
      }
      if (!exits) stuck.push({ x, z })
    }
  const start = cells.values().next().value as string
  const seen = new Set([start]),
    queue = [start]
  for (let pos = 0; pos < queue.length; pos++) {
    const [x, z] = queue[pos].split(',').map(Number)
    for (const [dx, dz] of dirs) {
      const k = x + dx + ',' + (z + dz)
      if (cells.has(k) && !seen.has(k)) {
        seen.add(k)
        queue.push(k)
      }
    }
  }
  return {
    spacing,
    capsuleRadius: radius,
    directions: 8,
    sampledCells: cells.size,
    attempts,
    advances,
    unreachableCells: cells.size - seen.size,
    stuckPoints: stuck.length + cells.size - seen.size,
    points: stuck
  }
}
