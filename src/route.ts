import type { Point } from './arena'
import type { Stage } from './types'

export const startZ = 49,
  hallZ = -49,
  bridgeSouth = 15,
  bridgeNorth = -13
// Cross sections are in metres, south to north. The bridge follows two mountain abutments.
const stations = [
  [53, -3.8, 4.4, 0],
  [47, -2.5, 5.8, 0.24],
  [40, 1.8, 6.3, 1.02],
  [33, 4.6, 7, 1.48],
  [25, 2.6, 6.5, 2.35],
  [18, -2.1, 5.7, 3.8],
  [13, -3, 4.5, 4.85],
  [5, -2.2, 4.45, 5.75],
  [-4, -0.9, 4.5, 6.12],
  [-12, 0.2, 4.6, 6.52],
  [-17, 1.1, 6, 7.4],
  [-22, 1.5, 8.4, 9.22],
  [-29, 0.35, 11.6, 11.38],
  [-38, -0.7, 12.6, 11.83],
  [-46, -0.45, 10, 12.0],
  [-52, 0, 8, 12.15]
]
const clamp = (a: number) => Math.min(1, Math.max(0, a))
const smooth = (a: number) => a * a * (3 - 2 * a)
function section(z: number, key: number) {
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1],
      b = stations[i]
    if (z >= b[0]) {
      const t = smooth(clamp((a[0] - z) / (a[0] - b[0])))
      return a[key] + (b[key] - a[key]) * t
    }
  }
  return stations.at(-1)![key]
}
export const centerX = (z: number) => section(z, 1)
export const roadWidth = (z: number) => section(z, 2)
export function groundY(x: number, z: number) {
  const width = roadWidth(z),
    d = Math.abs(x - centerX(z))
  const shoulder = clamp((d - width * 0.57) / 4)
  const ripple = Math.sin(x * 0.68 + z * 0.43) * 0.14 + Math.cos(x * 0.99 - z * 0.57) * 0.09
  return section(z, 3) + shoulder * ripple * (z > 15 ? 1 : 0.22)
}
export const inBridge = (z: number) => z > bridgeNorth && z < bridgeSouth
export const roadAt = (z: number, offset = 0) => ({ x: centerX(z) + offset, z })
export const stageEntry = [0, startZ, 16.8, -17.4]
export const seals = [0, 16, -16, -51.4]
type Placement = { id: string; x: number; z: number; height: number; yaw: number; radius: number }
export const placements: Placement[] = []
function place(id: string, z: number, offset: number, height: number, yaw: number, radius: number) {
  placements.push({ id, x: centerX(z) + offset, z, height, yaw, radius })
}
place('P02', 15.7, 0, 8.5, 0, 0)
place('P03', -50.8, 0, 12.0, 0, 0)
for (const [z, o, h, angle] of [
  [48.4, -3.65, 2, 1],
  [44.6, 4.75, 1.88, -0.5],
  [36, -4.8, 1.94, 0.62],
  [29.7, 5.9, 1.76, 0.21],
  [22.8, -4.7, 2.18, 0.12],
  [17.1, 4.6, 2.03, 0.5],
  [11.6, -4.12, 1.7, 0],
  [1, 4.08, 1.7, 0.3],
  [-10.6, -4.22, 1.8, 0],
  [-17.5, 5.3, 2.05, 0.2],
  [-24, -7.1, 2, 0.4],
  [-36, 9.6, 2.27, 0],
  [-46.7, -6, 2.35, 0.1],
  [-46.7, 6, 2.35, 0.4]
])
  place('P01', z, o, 2.4, angle, 0.43)
for (const [z, o, h, angle] of [
  [46.1, 4.25, 2.75, -0.72],
  [34.1, -5.8, 3.22, 0.69],
  [20.6, 5.5, 3.05, -0.47],
  [-20.2, -6.2, 3, 0.51],
  [-38.5, 11.1, 3.7, -0.86]
])
  place('P05', z, o, h, angle, 0.58)
export function randomStream(s: number) {
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}
// The northern stair bends behind the hall. Its platform and final procession share this clearing.
function gateApproach(x: number, z: number) {
  const t = Math.max(0, Math.min(1, (-z - 34) / 23)),
    axis = -9.9 - 2.5 * t
  return z < -32 && z > -63 ? Math.abs(x - axis) - (3.3 + t * 5.25) : 100
}
const rand = randomStream(260311)
for (let i = 0; i < 108; i++) {
  const z = 54 - rand() * 110
  if (inBridge(z)) continue
  const side = i % 2 ? -1 : 1,
    offset = side * (roadWidth(z) + 1.1 + rand() * 14)
  if ((z > 49 && Math.abs(offset) < 11) || gateApproach(centerX(z) + offset, z) < 1.2) continue
  const pine = i % 3 !== 0
  place(
    pine ? 'P04' : 'P06',
    z,
    offset,
    pine ? 3.45 + rand() * 5.15 : 1.45 + rand() * 3.7,
    rand() * Math.PI * 2,
    pine ? 0.4 : 0.88
  )
}
export const archColumns = [-1, 1].map((side) => ({ x: centerX(15.7) + side * 2.53, z: 15.7 }))
export const masterTerrace = (stage: Stage) => roadAt(stage === 1 ? 18.85 : stage === 2 ? -14.65 : -46)
const protectedStone = placements.filter((p) => ['P01', 'P02', 'P03', 'P05'].includes(p.id))
export function grassClearance(x: number, z: number) {
  let d = Math.min(Math.abs(x - centerX(z)) - roadWidth(z), gateApproach(x, z))
  if (z > -21.7 && z < 19.75) return -1
  for (const p of protectedStone) {
    const dx = Math.max(0, Math.abs(x - p.x) - (p.id === 'P03' ? 8.5 : p.id === 'P02' ? 4.6 : 0))
    const dz = Math.max(0, Math.abs(z - p.z) - (p.id === 'P03' ? 4 : p.id === 'P02' ? 1 : 0))
    d = Math.min(d, Math.hypot(dx, dz) - 1.4)
  }
  return d
}
const caps = stations.slice(1).map((b, i) => ({ a: stations[i], b }))
const obstacles = placements.filter(
  (p) => p.radius > 0 && Math.abs(p.x - centerX(p.z)) < roadWidth(p.z) + 1.8
)
export const colliders = [
  ...obstacles.map((p) => ({ x: p.x, z: p.z, r: p.radius, h: p.height, half: p.id === 'P05' ? 0.21 : 0 })),
  ...archColumns.map((p) => ({ ...p, r: 0.64, h: 7, half: 0.66 }))
]
const smin = (a: number, b: number, k: number) =>
  Math.min(a, b) - Math.max(0, k - Math.abs(a - b)) ** 2 / (4 * k)
export function routeClearance(x: number, z: number, r: number, stage: Stage | 0 = 0, thunder = false) {
  let field = 1000
  for (const { a, b } of caps) {
    if (z < b[0] - 14 || z > a[0] + 14) continue
    const dx = b[1] - a[1],
      dz = b[0] - a[0],
      u = clamp(((x - a[1]) * dx + (z - a[0]) * dz) / (dx * dx + dz * dz))
    const d = Math.hypot(x - a[1] - u * dx, z - a[0] - u * dz) - (a[2] + (b[2] - a[2]) * u)
    field = smin(field, d, 0.22)
  }
  let room = Math.min(-field - r, 53 - z - r, z + 51.6 - r)
  if (stage > 0 && stage < 3) room = Math.min(room, z - seals[stage] + 0.18 - r)
  if (inBridge(z))
    room = Math.min(room, roadWidth(z) - Math.abs(x - centerX(z)) - r - (thunder ? 0.65 : 0.26))
  for (const p of colliders) {
    if (Math.abs(z - p.z) > 3) continue
    room = Math.min(room, Math.hypot(x - p.x, Math.max(0, Math.abs(z - p.z) - p.half)) - p.r - r)
  }
  return room
}
export function stayOnRoute(p: Point, r: number, stage: Stage | 0 = 0, thunder = false) {
  for (let it = 0; it < 7; it++) {
    const d = routeClearance(p.x, p.z, r, stage, thunder)
    if (d >= -0.0001) break
    const dx =
      routeClearance(p.x + 0.007, p.z, r, stage, thunder) -
      routeClearance(p.x - 0.007, p.z, r, stage, thunder)
    const dz =
      routeClearance(p.x, p.z + 0.007, r, stage, thunder) -
      routeClearance(p.x, p.z - 0.007, r, stage, thunder)
    const n = Math.hypot(dx, dz)
    if (n < 0.000001) {
      p.x += 0.018
      continue
    }
    p.x += (dx / n) * (-d + 0.001)
    p.z += (dz / n) * (-d + 0.001)
  }
  return p
}
export function scanRoute(stage: Stage | 0 = 0, thunder = false) {
  const grid = new Set<number>(),
    points: Point[] = [],
    spacing = 0.42,
    radius = 0.35,
    stride = 256
  const dir = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1]
  ]
  let advances = 0
  for (let j = -125; j <= 127; j++)
    for (let i = -45; i <= 45; i++) {
      const x = i * spacing,
        z = j * spacing
      if (routeClearance(x, z, radius, stage, thunder) < 0) continue
      grid.add((j + 130) * stride + i + 64)
      let exits = 0
      for (const [dx, dz] of dir) {
        const n = Math.hypot(dx, dz),
          p = { x, z }
        for (let step = 0; step < 3; step++) {
          p.x += (dx * 0.095) / n
          p.z += (dz * 0.095) / n
          stayOnRoute(p, radius, stage, thunder)
        }
        if (Math.hypot(p.x - x, p.z - z) > 0.13 && routeClearance(p.x, p.z, radius, stage, thunder) >= -0.002)
          exits++
      }
      if (!exits) points.push({ x, z })
      advances += exits
    }
  const first = grid.values().next().value!,
    queue = [first],
    seen = new Set(queue)
  for (let k = 0; k < queue.length; k++)
    for (const [dx, dz] of dir) {
      const v = queue[k] + dx + stride * dz
      if (grid.has(v) && !seen.has(v)) {
        seen.add(v)
        queue.push(v)
      }
    }
  return {
    spacing,
    capsuleRadius: radius,
    directions: 8,
    sampledCells: grid.size,
    attempts: grid.size * 8,
    advances,
    unreachableCells: grid.size - seen.size,
    stuckPoints: points.length + grid.size - seen.size,
    points
  }
}
