import { blankStats, initialMind, localJudge, localSoul } from '../shared/rules.mjs'
import type { Point } from './arena'
export type Stage = 1 | 2 | 3
export type Phase =
  | 'title'
  | 'battle'
  | 'interlude'
  | 'draw'
  | 'ending'
  | 'victory'
  | 'defeat'
  | 'bridgeIntro'
  | 'bridgeYield'
export type Kind =
  | 'student'
  | 'claw'
  | 'sentinel'
  | 'shield_guard'
  | 'storm_brute'
  | 'caster'
  | 'master'
  | 'elder'
  | 'swift'
export type Mode =
  | 'idle'
  | 'light'
  | 'heavy'
  | 'guard'
  | 'dodge'
  | 'counter'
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
  | 'cast'
  | 'yield'
  | 'cover'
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
  tactic?: number
  lockedTarget?: string
  recoil?: { angle: number; remaining: number }
  freezeFrame?: number
  struckFrame?: number
  counterHitFrame?: number
  executionOpenedFrame?: number
  frostUntil?: number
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
  secondaryHue?: number
  size: number
  owner: string
  source?: string
  damage?: number
  emphasis?: 'heavy' | 'break' | 'execute' | 'parry'
  cut?: number
  x2?: number
  z2?: number
  target?: string
  hits?: Record<string, number>
  force?: number
}
export interface Orb extends Point {
  id: number
  dx: number
  dz: number
  age: number
  owner: string
}
export interface StrikeAim {
  aimX?: number
  aimZ?: number
  aimDX: number
  aimDZ: number
}
export interface BufferedAction {
  key: string
  frame: number
  aim?: StrikeAim
  expires?: number
}
export interface World {
  duelRevision?: number
  focusId?: string
  roll?: Point & { frame: number; until: number; facing: number }
  highlight?: Point & { frame: number; kind: 'dodge' | 'parry' | 'execute' | 'final' }
  brothers?: {
    intro: boolean
    saluted: boolean
    firstBreak: string
    hitsTaken: number
    covers: number
    lastLead: string
    rewards: boolean
  }
  chapterRevision?: number
  impactRevision?: number
  inputQueue?: BufferedAction[]
  bufferAim?: StrikeAim
  bufferExpires?: number
  bufferFrame?: number
  ruleset: '1.0' | '1.1' | '2.0'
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
  priorHistory: Stats[]
  ai: Verdict
  souls: Soul[]
  lastVerdict: Verdict | null
  pendingSoul: Soul | null
  effects: Effect[]
  drops: {
    id: number
    item: 'L01' | 'L02'
    x: number
    z: number
    dx: number
    dz: number
    age: number
    flight: number
  }[]
  flasks: number
  gems: number
  pickupSerial: number
  bossEntered: boolean
  orbs: Orb[]
  serial: number
  token: string
  bullet: number
  energy: number
  soulCooldowns: number[]
  buffer: string
  bufferTime: number
  guardHeld: boolean
  guardProtection?: boolean
  arenaLimit: number
  freeTrial: boolean
  gateOpen: number
  notice: string
  noticeTime: number
}
export interface Input extends Partial<StrikeAim> {
  x?: number
  z?: number
  light?: boolean
  heavy?: boolean
  parryPressed?: boolean
  guard?: boolean
  dodge?: boolean
  focus?: 'toggle' | 'next' | 'previous'
  q?: boolean
  e?: boolean
  ult?: boolean
  drink?: boolean
  command?: 'start' | 'judge' | 'forge' | 'continue' | 'retry' | 'trial' | 'filmEnd'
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

// Preserve the ground point and the direction at the instant of the attack, even if the fighter slides.
export function strikeAim(input: Partial<StrikeAim>, player: Actor): StrikeAim | undefined {
  const { aimX, aimZ } = input
  const point = aimX !== undefined && aimZ !== undefined && Number.isFinite(aimX) && Number.isFinite(aimZ)
  const ray = Number.isFinite(input.aimDX) && Number.isFinite(input.aimDZ)
  if (!point && !ray) return
  const dx = ray ? input.aimDX! : aimX! - player.x
  const dz = ray ? input.aimDZ! : aimZ! - player.z
  const length = Math.hypot(dx, dz)
  return { ...(point && { aimX, aimZ }), aimDX: length > 0.0001 ? dx / length : Math.sin(player.facing),
    aimDZ: length > 0.0001 ? dz / length : Math.cos(player.facing) }
}

export function sentinelName(id: string) {
  return '镇关铜傀 · ' + (['斩锋','守阙','断岳'][Number(id.split('-').at(-1))] || '镇关')
}
