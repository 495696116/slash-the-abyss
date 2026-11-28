import { blankStats, initialMind, localJudge, localSoul } from '../shared/rules.mjs'
import type { Point } from './arena'
export type Stage = 1 | 2 | 3
export type Phase = 'title' | 'battle' | 'interlude' | 'draw' | 'ending' | 'victory' | 'defeat'
export type Kind = 'student' | 'claw' | 'shield_guard' | 'storm_brute' | 'master'
export type Mode =
  | 'idle'
  | 'light'
  | 'heavy'
  | 'guard'
  | 'dodge'
  | 'execute'
  | 'awaken'
  | 'rushAim'
  | 'rush'
  | 'waveAim'
  | 'wave'
  | 'windup'
  | 'strike'
  | 'recover'
  | 'stun'
  | 'dead'
export type Stats = ReturnType<typeof blankStats>
export type Verdict = ReturnType<typeof localJudge>
export type Mind = ReturnType<typeof initialMind> & { memory: string[] }
export type Soul = ReturnType<typeof localSoul>
export interface Actor extends Point {
  id: string
  kind: Kind
  y: number
  hp: number
  maxHp: number
  posture: number
  maxPosture: number
  facing: number
  radius: number
  mode: Mode
  age: number
  duration: number
  stop: number
  combo: number
  chain: number
  cooldown: number
  parryWindow: number
  burst: number
  dx: number
  dz: number
  swingHit: boolean
  follow: boolean
  feint: boolean
  walk: number
  stride: number
}
export interface Effect extends Point {
  id: number
  type: string
  age: number
  life: number
  angle: number
  hue: number
  size: number
  owner: string
  x2?: number
  z2?: number
}
export interface Orb extends Point {
  id: number
  dx: number
  dz: number
  age: number
  owner: string
}
export interface World {
  ruleset: '1.0' | '1.1'
  seed: number
  rng: number
  frame: number
  stage: Stage
  phase: Phase
  stageTick: number
  sceneTick: number
  wave: number
  waveCount: number
  bossPhase: 1 | 2
  bossRush: number
  bossCycle: number
  swordWaves: { x: number; z: number; age: number; hit: boolean }[]
  player: Actor
  enemies: Actor[]
  master: Actor
  stats: Stats
  history: Stats[]
  ai: Verdict
  souls: Soul[]
  lastVerdict: Verdict | null
  pendingSoul: Soul | null
  effects: Effect[]
  orbs: Orb[]
  serial: number
  token: string
  bullet: number
  energy: number
  soulCooldowns: number[]
  buffer: string
  bufferTime: number
  guardHeld: boolean
  arenaLimit: number
  freeTrial: boolean
  gateOpen: number
  notice: string
  noticeTime: number
}
export interface Input {
  x?: number
  z?: number
  aimX?: number
  aimZ?: number
  light?: boolean
  heavy?: boolean
  guard?: boolean
  dodge?: boolean
  q?: boolean
  e?: boolean
  command?: 'start' | 'judge' | 'forge' | 'continue' | 'retry' | 'trial'
  verdict?: Verdict
  soul?: Soul
}
export interface Segment {
  frames: number
  input: Input
}
export interface Replay {
  version: 1
  seed: number
  initialState: World
  actions: Segment[]
}
export const approach = (a: number, b: number, k: number) => a + (b - a) * Math.min(1, k)
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
export const direction = (a: Point, b: Point) => Math.atan2(b.x - a.x, b.z - a.z)
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
export const copy = <T>(o: T): T => structuredClone(o)
