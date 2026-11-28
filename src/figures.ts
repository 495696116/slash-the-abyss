import * as T from 'three'
import {
  bake,
  box,
  ebony,
  gold,
  group,
  iron,
  oxblood,
  pale,
  plate,
  ring,
  rod,
  shell,
  silver,
  slate,
  steel
} from './art'
import { cuts, cutMotion, martialStance } from './choreography'
import { type Actor, type Kind } from './types'

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const up = v(0, 1, 0)
const tmp = { axis: v(), pole: v(), mid: v(), line: v() }
type Limb = { upper: T.Bone; lower: T.Bone; end: T.Bone; length: [number, number] }
function solve(l: Limb, from: T.Vector3, to: T.Vector3, pole: T.Vector3) {
  const [a, b] = l.length,
    axis = tmp.axis.subVectors(to, from),
    d = T.MathUtils.clamp(axis.length(), Math.abs(a - b) + 0.0001, a + b - 0.0001)
  axis.normalize()
  const bend = tmp.pole.subVectors(pole, from)
  bend.addScaledVector(axis, -bend.dot(axis)).normalize()
  const along = (a * a - b * b + d * d) / (2 * d)
  const mid = tmp.mid
    .copy(from)
    .addScaledVector(axis, along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)))
  l.upper.position.copy(from)
  l.upper.quaternion.setFromUnitVectors(up, tmp.line.subVectors(mid, from).normalize())
  l.lower.position.copy(mid)
  l.lower.quaternion.setFromUnitVectors(up, tmp.line.subVectors(to, mid).normalize())
  l.end.position.copy(to)
}
export function weapon(id: 'W01' | 'W02' | 'W03') {
  const g = group()
  if (id === 'W02') {
    shell(
      g,
      [
        [-1.07, 0.035, 0.038],
        [-1.01, 0.07, 0.07],
        [-0.19, 0.047, 0.054],
        [0.05, 0.082, 0.073]
      ],
      8,
      iron
    )
    for (const y of [-1, -0.78, -0.32, -0.18, 0.015])
      ring(g, 0, y, 0, 0.052, 0.011, gold, 'xz', false, 12)
    box(g, 0, 0.058, 0, 0.29, 0.075, 0.09, gold).rotation.z = -0.08
    plate(
      g,
      [
        [-0.095, 0.06],
        [-0.17, 0.19],
        [-0.08, 0.15],
        [0.01, 0.075],
        [0.15, 0.13],
        [0.11, 0.04]
      ],
      0.06,
      slate,
      0,
      0,
      -0.028
    )
  } else {
    const broken = id === 'W03',
      w = broken ? 0.12 : 0.065
    shell(
      g,
      [
        [-0.26, 0.036, 0.04],
        [-0.23, 0.052, 0.05],
        [0.015, 0.041, 0.04],
        [0.07, 0.06, 0.045]
      ],
      8,
      ebony
    )
    for (let j = 0; j < 6; j++) ring(g, 0, -0.22 + j * 0.042, 0, 0.041, 0.007, gold, 'xz', false, 9)
    plate(
      g,
      [
        [-0.22, 0.11],
        [-0.16, 0.045],
        [-0.04, 0.028],
        [0.16, 0.059],
        [0.22, 0.14],
        [0.07, 0.1],
        [-0.1, 0.085]
      ],
      0.07,
      gold,
      0,
      0,
      -0.035
    )
    const shape = broken
      ? [
          [-w, 0.1],
          [-w * 1.2, 0.94],
          [-0.16, 1.21],
          [-0.03, 1.12],
          [0.018, 1.25],
          [0.058, 1.08],
          [0.15, 1.15],
          [0.12, 0.61],
          [w, 0.11]
        ]
      : [
          [-w, 0.09],
          [-w, 0.65],
          [-0.1, 1.28],
          [-0.145, 1.65],
          [-0.018, 1.42],
          [0.053, 0.81],
          [w, 0.09]
        ]
    plate(g, shape, 0.045, broken ? 0xa96835 : steel, 0, 0, -0.023)
    const edge = broken
      ? [
          [w * 0.45, 0.12],
          [0.084, 0.69],
          [0.114, 1.13],
          [0.15, 1.15],
          [0.12, 0.61],
          [w, 0.12]
        ]
      : [
          [0.039, 0.12],
          [0.018, 0.81],
          [-0.045, 1.39],
          [-0.145, 1.65],
          [-0.018, 1.42],
          [0.053, 0.81],
          [w, 0.12]
        ]
    plate(g, edge, 0.051, broken ? 0xffb951 : 0xcbe4e7, 0, 0, -0.025, true)
    const col = broken ? 0xff852d : 0xdeb56a
    rod(g, [0, 0.12, 0.03], [-0.015, 0.73, 0.03], 0.009, col, true)
    rod(g, [-0.015, 0.73, 0.03], [-0.052, broken ? 1.1 : 1.29, 0.03], 0.008, col, true)
  }
  bake(g)
  return g
}
export class Figure {
  root = group()
  body = group()
  mount = group()
  backSocket = group(this.root)
  backBone: T.Object3D | null = null
  posedActor: Actor | null = null
  sheathed = false
  prowling = false
  guarding = false
  measureRig: (() => { spine: number[]; elbows: number[]; knees: number[] }) | null = null
  stance = { drop: 0, pitch: 0, twist: 0, shift: 0 }
  forearms: (T.Object3D | null)[] = [null, null]
  palms: (T.Object3D | null)[] = [null, null]
  blade = group()
  bones: T.Bone[] = []
  hips: T.Bone
  chest: T.Bone
  head: T.Bone
  arms: Limb[] = []
  legs: Limb[] = []
  tails: T.Bone[] = []
  tailAngle = [0, 0, 0]
  tailSpeed = [0, 0, 0]
  socket: T.Bone
  external: T.Group | null = null
  externalMount: T.Object3D | null = null
  externalMixer: T.AnimationMixer | null = null
  palmLocal = new T.Vector3()
  stumpBone: T.Object3D | null = null
  stumpMark: T.Group | null = null
  driveExternal: ((authoredLegs: boolean) => void) | null = null
  motionActions: Partial<Record<'idle' | 'walk' | 'run', T.AnimationAction>> = {}
  equipment: Partial<Record<'W01' | 'W02' | 'W03', T.Group>> = {}
  private equipId = ''
  get currentWeapon() {
    return this.equipId
  }
  kind: Kind
  constructor(kind: Kind) {
    this.kind = kind
    this.root.add(this.body)
    const g = this.body
    const master = kind === 'master',
      student = kind === 'student',
      shade = !master && !student,
      guard = kind === 'shield_guard',
      brute = kind === 'storm_brute'
    const band = shade ? (guard ? 0xa48ee5 : brute ? 0xb88770 : 0xab6675) : gold
    const accent = shade
      ? guard
        ? 0xb788ff
        : brute
          ? 0xe78a48
          : 0xf6676a
      : master
        ? 0xffbb64
        : 0xbacfdc
    const bone = () => {
      const b = new T.Bone()
      g.add(b)
      this.bones.push(b)
      return b
    }
    this.hips = bone()
    this.chest = bone()
    this.head = bone()
    shell(
      this.hips,
      [
        [-0.17, 0.235, 0.155],
        [0.015, 0.265, 0.18],
        [0.12, 0.21, 0.15]
      ],
      8,
      ebony
    )
    shell(
      this.hips,
      [
        [-0.025, 0.27, 0.178],
        [0.055, 0.264, 0.184]
      ],
      8,
      band
    )
    plate(
      this.hips,
      [
        [-0.068, 0.046],
        [0, 0.095],
        [0.067, 0.046],
        [0, -0.045]
      ],
      0.029,
      pale,
      0,
      0,
      0.165
    )
    for (const side of [-1, 1]) {
      const t = plate(
        this.hips,
        [
          [-0.105, 0.025],
          [0.11, 0.05],
          [0.145, -0.29],
          [0.045, -0.37],
          [-0.105, -0.26]
        ],
        0.039,
        slate,
        side * 0.203,
        -0.015,
        0.05
      )
      t.rotation.z = side * 0.18
      t.rotation.y = side * 0.56
    }
    shell(
      this.chest,
      [
        [-0.16, 0.191, 0.153],
        [-0.025, 0.225, 0.18],
        [0.27, 0.35, 0.205],
        [0.39, 0.26, 0.165],
        [0.42, 0.12, 0.11]
      ],
      8,
      iron
    )
    for (let i = 0; i < 3; i++)
      shell(
        this.chest,
        [
          [-0.13 + i * 0.065, 0.218 + i * 0.018, 0.169 + i * 0.008],
          [-0.092 + i * 0.065, 0.23 + i * 0.018, 0.177 + i * 0.008]
        ],
        8,
        i === 0 ? band : slate
      )
    for (const side of [-1, 1]) {
      const pa = group(this.chest)
      pa.scale.x = side
      plate(
        pa,
        [
          [0.01, 0.27],
          [0.13, 0.4],
          [0.32, 0.32],
          [0.27, 0.17],
          [0.082, 0.085],
          [0.009, 0.13]
        ],
        0.035,
        master ? steel : slate,
        0,
        0,
        0.157
      )
      rod(pa, [0.015, 0.145, 0.206], [0.24, 0.265, 0.207], 0.013, band)
      rod(pa, [0.24, 0.265, 0.207], [0.316, 0.34, 0.14], 0.012, band)
      const shoulder = group(this.chest)
      shoulder.position.set(side * 0.318, 0.302, 0)
      shoulder.rotation.z = -side * 0.22
      shell(
        shoulder,
        [
          [-0.07, 0.19, 0.19],
          [0.03, 0.235, 0.205],
          [0.12, 0.16, 0.162],
          [0.168, 0.062, 0.065]
        ],
        6,
        brute ? steel : slate
      )
      shell(
        shoulder,
        [
          [-0.079, 0.185, 0.19],
          [-0.055, 0.203, 0.196]
        ],
        6,
        band
      )
      if (shade || master)
        shell(
          shoulder,
          [
            [0.06, 0.073, 0.085],
            [shade ? 0.39 : 0.23, 0.006, 0.002]
          ],
          5,
          band,
          side * 0.13,
          0.01,
          -0.04
        )
    }
    const cowl = master ? 0x26313e : student ? oxblood : ebony
    shell(
      this.chest,
      [
        [0.32, 0.181, 0.162],
        [0.39, 0.21, 0.167],
        [0.445, 0.147, 0.129]
      ],
      8,
      cowl
    )
    if (student)
      plate(
        this.chest,
        [
          [-0.15, 0.37],
          [0.12, 0.4],
          [0.09, 0.23],
          [-0.015, 0.12],
          [-0.081, 0.22]
        ],
        0.023,
        0x9e3040,
        0,
        0,
        0.152
      )
    shell(
      this.head,
      [
        [-0.1, 0.105, 0.115],
        [-0.045, 0.144, 0.144],
        [0.11, 0.167, 0.157],
        [0.216, 0.105, 0.1],
        [0.24, 0.045, 0.055]
      ],
      8,
      master ? 0x9a8580 : iron
    )
    if (master) {
      shell(
        this.head,
        [
          [0.07, 0.164, 0.155],
          [0.16, 0.178, 0.156],
          [0.245, 0.103, 0.105]
        ],
        9,
        silver,
        0,
        0,
        -0.015
      )
      shell(
        this.head,
        [
          [0, 0.073, 0.08],
          [0.11, 0.055, 0.06],
          [0.14, 0.02, 0.026]
        ],
        7,
        silver,
        0,
        0.215,
        -0.048
      )
      for (let j = 0; j < 8; j++) {
        const a = (j / 7) * Math.PI * 1.54 + Math.PI * 0.23,
          x = Math.sin(a) * 0.142,
          z = Math.cos(a) * 0.139
        const lock = shell(
          this.head,
          [
            [-0.32 - (j % 3) * 0.056, 0.012, 0.018],
            [-0.09, 0.049, 0.051],
            [0.17, 0.052, 0.062]
          ],
          5,
          j % 2 ? silver : steel,
          x,
          0,
          z
        )
        lock.rotation.x = 0.1
        lock.rotation.z = x * 1.4
      }
      plate(
        this.head,
        [
          [-0.107, -0.027],
          [-0.04, -0.055],
          [0, -0.035],
          [0.105, -0.02],
          [0.06, -0.14],
          [-0.006, -0.2],
          [-0.063, -0.116]
        ],
        0.029,
        silver,
        0,
        0,
        0.115
      )
      rod(this.head, [-0.12, 0.05, 0.131], [-0.026, 0.04, 0.153], 0.012, ebony)
      rod(this.head, [0.026, 0.04, 0.153], [0.12, 0.058, 0.131], 0.012, ebony)
    } else {
      shell(
        this.head,
        [
          [0.07, 0.177, 0.154],
          [0.15, 0.173, 0.16],
          [0.24, 0.1, 0.11],
          [0.265, 0.019, 0.025]
        ],
        8,
        shade ? ebony : slate
      )
      plate(
        this.head,
        [
          [-0.161, 0.105],
          [-0.077, 0.142],
          [0, 0.114],
          [0.077, 0.142],
          [0.161, 0.105],
          [0.089, 0.052],
          [0.025, 0.048],
          [0, 0.018],
          [-0.033, 0.049],
          [-0.108, 0.063]
        ],
        0.034,
        ebony,
        0,
        0,
        0.137
      )
      for (const side of [-1, 1]) {
        rod(this.head, [side * 0.022, 0.06, 0.181], [side * 0.117, 0.084, 0.16], 0.01, accent, true)
        const cheek = plate(
          this.head,
          [
            [-0.044, 0.064],
            [0.043, 0.092],
            [0.04, -0.041],
            [-0.023, -0.14],
            [-0.053, -0.05]
          ],
          0.046,
          steel,
          side * 0.108,
          0,
          0.081
        )
        cheek.rotation.z = -side * 0.2
        if (shade) {
          const horn = shell(
            this.head,
            [
              [0, 0.059, 0.075],
              [0.15, 0.042, 0.041],
              [brute ? 0.37 : 0.3, 0, 0]
            ],
            5,
            band,
            side * 0.125,
            0.143,
            -0.04
          )
          horn.rotation.z = -side * 0.53
        } else {
          rod(this.head, [side * 0.025, 0.127, 0.158], [side * 0.094, 0.233, 0.09], 0.018, gold)
          rod(this.head, [side * 0.094, 0.233, 0.09], [side * 0.171, 0.313, 0.02], 0.011, gold)
        }
      }
      plate(
        this.head,
        [
          [-0.067, 0.031],
          [0.068, 0.032],
          [0.06, -0.056],
          [0, -0.119],
          [-0.058, -0.062]
        ],
        0.035,
        slate,
        0,
        0,
        0.123
      )
    }
    for (let side = 0; side < 2; side++) {
      const arm: Limb = { upper: bone(), lower: bone(), end: bone(), length: [0.32, 0.32] }
      this.arms.push(arm)
      shell(
        arm.upper,
        [
          [0, 0.105, 0.112],
          [0.15, 0.098, 0.105],
          [0.29, 0.077, 0.08]
        ],
        7,
        iron
      )
      shell(
        arm.lower,
        [
          [0, 0.08, 0.086],
          [0.07, 0.119, 0.113],
          [0.23, 0.071, 0.077],
          [0.31, 0.06, 0.068]
        ],
        6,
        slate
      )
      shell(
        arm.lower,
        [
          [0.065, 0.121, 0.117],
          [0.088, 0.118, 0.114]
        ],
        6,
        band
      )
      shell(
        arm.end,
        [
          [-0.065, 0.078, 0.071],
          [0.023, 0.083, 0.074],
          [0.1, 0.052, 0.06]
        ],
        6,
        ebony
      )
      const leg: Limb = { upper: bone(), lower: bone(), end: bone(), length: [0.46, 0.46] }
      this.legs.push(leg)
      shell(
        leg.upper,
        [
          [0, 0.143, 0.152],
          [0.19, 0.145, 0.132],
          [0.39, 0.102, 0.112],
          [0.45, 0.096, 0.101]
        ],
        7,
        iron
      )
      shell(
        leg.upper,
        [
          [0.13, 0.15, 0.14],
          [0.18, 0.153, 0.14],
          [0.3, 0.12, 0.126]
        ],
        6,
        slate
      )
      if (master && side === 1) {
        shell(
          leg.upper,
          [
            [0.395, 0.104, 0.108],
            [0.425, 0.109, 0.112]
          ],
          8,
          band
        )
        ring(leg.upper, 0, 0.48, 0, 0.106, 0.014, 0xffbc62, 'xz', true, 24)
        ring(leg.upper, 0, 0.525, 0, 0.082, 0.008, band, 'xz', false, 24)
      } else {
        shell(
          leg.lower,
          [
            [0, 0.112, 0.114],
            [0.075, 0.132, 0.136],
            [0.22, 0.095, 0.109],
            [0.425, 0.061, 0.07]
          ],
          6,
          slate
        )
        shell(
          leg.lower,
          [
            [0.09, 0.126, 0.136],
            [0.108, 0.124, 0.132]
          ],
          6,
          band
        )
        shell(
          leg.end,
          [
            [-0.05, 0.091, 0.161, 0.037],
            [0.029, 0.105, 0.178, 0.045],
            [0.105, 0.074, 0.087, -0.017]
          ],
          6,
          ebony
        )
        box(leg.end, 0, 0.025, 0.161, 0.103, 0.026, 0.063, band)
      }
    }
    for (let j = 0; j < 3; j++) {
      const b = bone()
      this.tails.push(b)
      if (student && j === 0) continue
      const w = master ? 0.158 : student ? (j === 0 ? 0.075 : 0.087) : 0.097
      const length = master ? 0.88 + j * 0.1 : student ? (j === 0 ? 0.82 : 0.56) : 0.55
      plate(
        b,
        [
          [-w, 0],
          [w, 0.013],
          [w * 0.86, -length * 0.64],
          [w * 0.34, -length],
          [0, -length * 0.86],
          [-w * 0.76, -length * 0.93]
        ],
        0.018,
        master ? (j % 2 ? slate : ebony) : student ? (j === 0 ? 0x95263a : iron) : 0x372636,
        0,
        0,
        0
      )
      rod(
        b,
        [-w * 0.76, -length * 0.05, 0.02],
        [-w * 0.58, -length * 0.85, 0.02],
        0.008,
        master ? gold : student && j === 0 ? 0xbc4952 : band
      )
    }
    this.socket = this.arms[0].end
    bake(g, this.bones)
    this.socket.add(this.mount)
    this.mount.add(this.blade)
    if (guard) {
      const shield = group()
      plate(
        shield,
        [
          [-0.29, 0.55],
          [0, 0.69],
          [0.29, 0.55],
          [0.34, -0.17],
          [0, -0.54],
          [-0.34, -0.17]
        ],
        0.115,
        slate,
        0,
        0,
        0
      )
      const outline = [
        [-0.29, 0.55],
        [0, 0.69],
        [0.29, 0.55],
        [0.34, -0.17],
        [0, -0.54],
        [-0.34, -0.17],
        [-0.29, 0.55]
      ]
      for (let j = 0; j < outline.length - 1; j++)
        rod(shield, [...outline[j], 0.128], [...outline[j + 1], 0.128], 0.025, band)
      rod(shield, [0, -0.3, 0.132], [0, 0.55, 0.132], 0.016, accent, true)
      ring(shield, 0, 0.14, 0.138, 0.145, 0.016, accent, 'xy', true, 4)
      bake(shield)
      shield.rotation.x = -0.13
      this.arms[1].end.add(shield)
    }
    this.root.scale.setScalar(master ? 1.14 : brute ? 1.23 : guard ? 1.12 : 1)
  }
  equip(id: 'W01' | 'W02' | 'W03' | null) {
    if (this.equipId === (id || '')) return
    this.blade.clear()
    this.equipId = id || ''
    if (id) {
      this.equipment[id] ??= weapon(id)
      this.blade.add(this.equipment[id]!)
    }
  }
  pose(a: Actor, time: number, observer = false, draw = 0, ending = 0, sheathed = false) {
    const master = this.kind === 'master',
      student = this.kind === 'student',
      dead = a.mode === 'dead' && !ending
    this.equip(
      master
        ? observer || ending > 0.48
          ? 'W02'
          : 'W03'
        : student || this.kind === 'shield_guard'
          ? 'W01'
          : null
    )
    const t = time,
      walk = a.walk * 4.1,
      motion = Math.min(1, a.stride * 12),
      wave = Math.sin(walk) * motion
    this.posedActor = a
    this.sheathed = sheathed && student
    const peace = observer || this.sheathed || ending > 0.48
    const attack = cuts(a),
      motionCut = attack ? cutMotion(a) : null
    const hostile = !student && !master,
      thrust = a.mode === 'rushAim' || a.mode === 'rush'
    this.prowling = hostile && !attack
    this.guarding = a.mode === 'guard'
    this.stance = martialStance(a, t, peace)
    const jumpProgress = master ? T.MathUtils.clamp((draw * 138 - 52) / 65, 0, 1) : 0
    const leap = Math.sin(Math.PI * jumpProgress * jumpProgress * (3 - 2 * jumpProgress))
    this.stance.pitch += leap * 0.11
    const { pitch, twist, shift } = this.stance
    const crouch = this.stance.drop + (dead ? Math.min(0.63, a.age * 0.026) : 0)
    const hipY = 0.96 + 0.028 * Math.cos(walk * 2) * motion - crouch
    this.hips.position.set(shift, hipY, 0)
    this.chest.position.set(shift, hipY + 0.11, 0.015)
    this.chest.rotation.set(pitch, twist + wave * 0.065, -shift * 0.37)
    this.head.position.set(-0.008, hipY + 0.64 - Math.sin(pitch) * 0.1, 0.022 + Math.sin(pitch) * 0.47)
    this.head.rotation.set(crouch * 0.3, twist * 0.42 + Math.sin(t * 0.69) * 0.04, master ? -0.055 : 0)
    for (let j = 0; j < 2; j++) {
      const side = j === 0 ? -1 : 1,
        k = j === 0 ? 1 : -1
      const footZ = k * ((peace ? 0.08 : attack ? 0.29 : 0.19) + 0.25 * wave),
        footY = 0.054 + Math.max(0, k * Math.cos(walk)) * 0.135 * motion
      const short = master && j === 1
      const foot = v(
        side * (short ? 0.23 : peace ? 0.17 : hostile ? 0.3 : 0.24),
        short ? 0.16 : footY + leap * 0.29,
        short ? -0.26 : footZ - leap * 0.43
      )
      solve(this.legs[j], v(side * 0.145 + shift, hipY, shift * 0.38), foot, v(side * 0.19, 0.57, 1.05))
      this.legs[j].end.rotation.x = -wave * k * 0.16
    }
    const baseY = hipY + 0.395
    let hand = v(-0.43, baseY - 0.43, 0.25),
      off = v(0.36, baseY - 0.44, -0.04)
    if (observer || ending > 0.48) {
      hand.set(-0.4, 1.09, 0.16)
      off.set(0.29, baseY - 0.43, 0.12)
    } else if (motionCut) {
      hand.copy(motionCut.grip)
      hand.y += baseY
      off.set(
        0.35 + motionCut.sweep * 0.085,
        baseY - 0.19 + motionCut.sweep * 0.055,
        0.13 - motionCut.sweep * 0.37
      )
    } else if (thrust || a.mode === 'waveAim' || a.mode === 'awaken') {
      hand.set(-0.22, baseY + (a.mode === 'awaken' ? 0.46 : -0.05), a.mode === 'rush' ? 0.67 : 0.34)
      off.set(0.35, baseY - 0.13, -0.19)
    } else if (a.mode === 'guard') {
      hand.set(-0.1, baseY - 0.04, 0.44)
      off.set(0.21, baseY - 0.18, 0.27)
    } else if (student) {
      hand.set(-0.34, baseY - (peace ? 0.38 : 0.24), peace ? 0.13 : 0.35)
      off.set(0.34, baseY - (peace ? 0.41 : 0.22), peace ? 0.025 : 0.26)
    } else if (hostile) {
      hand.set(-0.27, baseY - 0.15 + 0.025 * Math.sin(t * 3.1), 0.48)
      off.set(0.31, baseY - 0.23, 0.4 + 0.036 * Math.cos(t * 2.9))
    }
    if (master && !observer && draw > 0 && draw < 1) {
      hand.y += Math.sin(draw * Math.PI) * 0.24
      hand.z += 0.16
    }
    if (ending > 0 && student) {
      hand.set(-0.23, baseY - 0.05, 0.49)
    }
    solve(
      this.arms[0],
      v(-0.31, baseY, 0),
      hand,
      v(hostile ? -0.42 : -0.76, baseY - (hostile ? 0.48 : 0.27), hostile ? 0.11 : -0.21)
    )
    solve(
      this.arms[1],
      v(0.31, baseY, 0),
      off,
      v(hostile ? 0.46 : 0.78, baseY - (hostile ? 0.49 : 0.22), hostile ? 0.13 : -0.18)
    )
    const rot =
      observer || (ending > 0.48 && master)
        ? v(0, 0, -0.055)
        : a.mode === 'guard'
          ? v(0.58, 0, -0.81)
          : thrust
            ? v(1.62, 0, -0.05)
            : a.mode === 'awaken'
              ? v(0.12, 0, 0.28)
              : v(0.95, -0.13, 0.65)
    if (ending > 0 && student) rot.set(1.26, 0, -0.09)
    if (motionCut) this.mount.quaternion.setFromUnitVectors(up, motionCut.bearing)
    else this.mount.rotation.set(rot.x, rot.y, rot.z)
    if (this.sheathed && this.blade.parent !== this.backSocket) this.backSocket.add(this.blade)
    if (!this.sheathed && this.blade.parent !== this.mount) this.mount.add(this.blade)
    this.blade.position.set(0, 0, 0)
    for (let j = 0; j < 3; j++) {
      const tail = this.tails[j],
        scarf = student && j === 0
      const target =
        0.12 + Math.sin(t * 3.1 + j * 0.8) * 0.095 + motion * 0.6 + (a.mode === 'dodge' ? 0.68 : 0)
      const spring = (target - this.tailAngle[j]) * 0.21
      this.tailSpeed[j] = (this.tailSpeed[j] + spring) * 0.69
      this.tailAngle[j] += this.tailSpeed[j]
      tail.position.set(
        scarf ? -0.135 : (j - 1) * 0.15,
        hipY + (scarf ? 0.46 : master ? 0.36 : 0.02),
        scarf ? -0.112 : -0.14
      )
      tail.rotation.set(
        this.tailAngle[j] + (scarf ? 0.42 : 0),
        0,
        (j - 1) * 0.16 + Math.sin(t * 2 + j) * 0.08
      )
    }
    this.root.position.set(a.x, 0, a.z)
    this.root.rotation.set(dead ? Math.min(1.19, a.age * 0.04) : 0, a.facing, 0)
    this.root.visible = !dead || a.age < 42
    if (this.external) {
      this.external.rotation.set(0, 0, dead ? Math.min(0.95, a.age * 0.045) : 0)
      this.external.position.y = dead ? -crouch * 0.45 : 0
      const gait = motion > 0.78 ? 'run' : 'walk',
        gaitAction = this.motionActions[gait]
      const moving = !!gaitAction && motion > 0.1 && !observer && !master && a.mode === 'idle'
      for (const [name, clip] of Object.entries(this.motionActions))
        clip.setEffectiveWeight(name === (moving ? gait : 'idle') ? 1 : 0)
      this.externalMixer?.setTime(time)
      this.driveExternal?.(moving)
      if (this.stumpBone && this.stumpMark) {
        const pos = this.root.worldToLocal(this.stumpBone.getWorldPosition(new T.Vector3()))
        this.stumpMark.position.copy(pos)
        this.stumpMark.position.y -= 0.038 + 0.009 * Math.sin(time * 3.4)
      }
      if (this.externalMount && !this.sheathed) {
        this.root.updateWorldMatrix(true, true)
        const handWorld = this.externalMount.localToWorld(this.palmLocal.clone())
        this.blade.position.copy(this.mount.worldToLocal(handWorld))
      }
    }
    const spine = this.backBone || this.chest
    if (this.sheathed && this.backSocket.parent !== spine) {
      this.root.add(this.backSocket)
      const anchor = this.root.worldToLocal(spine.getWorldPosition(v()))
      this.backSocket.position.copy(anchor).add(v(-0.23, 0.22, -0.2))
      this.backSocket.quaternion.setFromUnitVectors(up, v(0.51, -0.87, -0.025).normalize())
      this.backSocket.scale.setScalar(1)
      // The Meshy skeleton is centimetric. attach preserves the calibrated metre-scale sword.
      spine.attach(this.backSocket)
    }
  }
}
