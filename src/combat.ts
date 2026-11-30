import {
  roadAt,
  centerX,
  stageEntry,
  seals,
  startZ,
  roadWidth,
  stayOnRoute,
  colliders,
  masterTerrace
} from './route'
import { strikeBeat, strikes } from './beats'
import { blankStats, localJudge, localSoul } from '../shared/rules.mjs'
import { constrain, pillars, playerRadius, type Point } from './arena'
import {
  copy,
  direction,
  distance,
  strikeAim,
  wrap,
  type Actor,
  type BufferedAction,
  type Effect,
  type Input,
  type Kind,
  type Mode,
  type Orb,
  type Replay,
  type StrikeAim,
  type Soul,
  type Stage,
  type World
} from './types'

const DT = 1 / 60
const lightHitstop = 0.065
const heavyHitstop = 0.11
const idealCombatSpacing = 1.25
const followUpReach = 6.5
const health: Record<Kind, number> = {
  student: 120,
  claw: 188,
  sentinel: 188,
  caster: 115,
  shield_guard: 311,
  storm_brute: 308,
  elder: 345,
  swift: 265,
  master: 2470
}
const originalHealth: Record<Kind, number> = {
  student: 120,
  claw: 58,
  sentinel: 58,
  caster: 58,
  shield_guard: 82,
  storm_brute: 100,
  elder: 80,
  swift: 65,
  master: 360
}
function actor(id: string, kind: Kind, x: number, z: number, ruleset: World['ruleset'] = '1.1'): Actor {
  const hp = (ruleset === '1.0' ? originalHealth : health)[kind],
    posture =
      kind === 'elder' ? 125 : kind === 'swift' ? 68 : kind === 'master' ? 90 : kind === 'student' ? 100 : 65
  return {
    id,
    kind,
    x,
    y: 0,
    z,
    hp,
    maxHp: hp,
    posture,
    maxPosture: posture,
    facing: kind === 'student' ? Math.PI : 0,
    radius: kind === 'storm_brute' ? 0.54 : kind === 'master' ? 0.46 : playerRadius,
    mode: 'idle',
    age: 0,
    duration: 0,
    stop: 0,
    combo: 0,
    chain: 0,
    cooldown: 0,
    parryWindow: 0,
    burst: 0,
    dx: 0,
    dz: 0,
    swingHit: false,
    follow: false,
    feint: false,
    walk: 0,
    stride: 0
  }
}
function action(a: Actor, mode: Mode, duration = 0) {
  a.mode = mode
  a.duration = duration
  a.age = 0
  a.swingHit = false
}
function starterSoul(): Soul {
  return {
    ...localSoul('沧溟三叠寒芒刀气'),
    name: '沧溟·三叠寒芒', shape: 'wave_triple', school: 'wave_triple', trigger: 'combo_finisher',
    hue: 196, secondaryHue: 42, radius: 5.8, knockback: 1.45, pull: 0,
    inscription: '先师亲授破雾首式，Q键疾发或三连终式觉醒。'
  }
}
function trialThunder(): Soul {
  return { ...localSoul('弹反时释放九霄紫电连环雷霆'), name: '九霄·紫电连环' }
}
function fresh(seed: number, stage: Stage, phase: World['phase'], snapshot?: Partial<World>): World {
  const master = actor('master', 'master', centerX(-46), -46)
  const ruleset = snapshot?.ruleset ?? '2.0', chapterRevision = snapshot?.chapterRevision ?? 3
  const titleTrial = stage === 3 && snapshot?.freeTrial && snapshot.frame === undefined &&
    ruleset === '2.0' && chapterRevision >= 3
  // Seed new runs before the title snapshot is recorded. Restored empty slots stay empty on Start.
  let souls: Soul[] = []
  if (!snapshot && stage === 1) souls = [starterSoul()]
  if (titleTrial && snapshot.souls === undefined) souls = [starterSoul(), trialThunder()]
  master.y = 0.633
  return {
    ruleset,
    impactRevision: 1,
    // Unversioned fixtures keep the pre-starter combat timing. The title trial supplies a fresh loadout.
    duelRevision: snapshot?.duelRevision ?? (!snapshot || titleTrial ? 9 : 7),
    chapterRevision,
    seed,
    rng: seed || 1,
    frame: 0,
    stage,
    phase,
    stageTick: 0,
    sceneTick: 0,
    wave: 1,
    waveCount: stage === 3 ? 1 : 3,
    bossPhase: 1,
    bossRush: 0,
    bossCycle: 0,
    swordWaves: [],
    player: actor('student', 'student', centerX(startZ), startZ),
    enemies: [],
    master,
    stats: blankStats(),
    history: [],
    priorHistory: [],
    ai: localJudge({}),
    lastVerdict: null,
    pendingSoul: null,
    souls,
    effects: [],
    drops: [],
    flasks: 1,
    gems: 0,
    pickupSerial: 0,
    bossEntered: false,
    orbs: [],
    serial: 0,
    token: '',
    bullet: 0,
    energy: 75,
    soulCooldowns: [0, 0],
    buffer: '',
    bufferTime: 0,
    guardHeld: false,
    arenaLimit: 20,
    freeTrial: false,
    gateOpen: 0,
    notice: '',
    noticeTime: 0
  }
}
const movingModes = ['idle', 'guard']
const ordinary = (key: string) => key === 'light' || key === 'heavy'
const living = (s: World) => s.enemies.filter((a) => a.hp > 0)
export class Combat {
  state: World
  private initial: World
  private actions: Replay['actions'] = []
  private signature = ''
  constructor(seed = 7319) {
    this.state = fresh(seed, 1, 'title')
    this.state.ai.mind = { concern: 85, approval: 12, memory: [], flaw: 'untested' }
    this.initial = copy(this.state)
  }
  reset(opts: { seed?: number; stage?: Stage; initialState?: Partial<World> } = {}) {
    const seed = opts.seed ?? 7319,
      stage = opts.stage ?? opts.initialState?.stage ?? 1
    this.state = fresh(seed, stage, opts.initialState?.phase ?? 'battle', opts.initialState)
    this.state.ai.mind = { concern: 85, approval: 12, memory: [], flaw: 'untested' }
    this.begin(stage, false)
    if (stage === 3) this.state.bossEntered = true
    if (opts.initialState) {
      const { player, master, ...rest } = copy(opts.initialState)
      Object.assign(this.state, rest)
      if (player) Object.assign(this.state.player, player)
      if (master) Object.assign(this.state.master, master)
    }
    this.state.seed = seed
    this.initial = copy(this.state)
    this.actions = []
    this.signature = ''
    return this.state
  }
  export(): Replay {
    return {
      version: 1,
      seed: this.initial.seed,
      initialState: copy(this.initial),
      actions: copy(this.actions)
    }
  }
  load(bundle: Replay) {
    if (!bundle || bundle.version !== 1 || !Array.isArray(bundle.actions) || !bundle.initialState)
      throw new Error('无效的断刃关回放')
    this.reset({
      seed: bundle.seed,
      initialState: {
        ...bundle.initialState,
        chapterRevision: bundle.initialState.chapterRevision ?? 0,
        impactRevision: bundle.initialState.impactRevision ?? 0,
        duelRevision: bundle.initialState.duelRevision ?? 0,
        ruleset: bundle.initialState.ruleset ?? '1.0'
      }
    })
    for (const segment of bundle.actions) {
      if (!Number.isSafeInteger(segment.frames) || segment.frames < 1 || segment.frames > 100000)
        throw new Error('回放帧数无效')
      this.advance(segment.frames, segment.input)
    }
    return this.state
  }
  advance(frames: number, input: Input = {}) {
    const count = Math.max(0, Math.min(100000, Math.floor(frames) || 0))
    if (!count) return
    const key = JSON.stringify(input),
      last = this.actions.at(-1)
    // Presses belong to their first tick. Held movement and guard use run-length encoding.
    if (last && this.signature === key && !this.pulse(input) && last.frames + count <= 100000)
      last.frames += count
    else this.actions.push({ frames: count, input: copy(input) })
    this.signature = key
    const held: Input = {
      x: input.x,
      z: input.z,
      guard: input.guard,
      aimX: input.aimX,
      aimZ: input.aimZ
    }
    for (let i = 0; i < count; i++) this.tick(i === 0 ? input : held)
  }
  private pulse(i: Input) {
    return i.focus || i.parryPressed || i.light || i.heavy || i.dodge || i.ult || i.drink || i.q || i.e || i.command
  }
  private random() {
    const s = this.state
    s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0
    return s.rng / 4294967296
  }
  private begin(stage: Stage, cinematic: boolean, continueWalk = false) {
    const s = this.state
    const mountain = s.ruleset === '2.0',
      previous = s.player,
      energy = s.energy
    s.stage = stage
    delete s.roll
    delete s.highlight
    delete s.focusId
    s.phase = cinematic ? 'draw' : 'battle'
    s.stageTick = 0
    s.sceneTick = 0
    s.stats = blankStats()
    s.player = actor('student', 'student', 0, stage === 3 ? 2.8 : 3.5, s.ruleset)
    s.master = actor('master', 'master', 0, -8.85, s.ruleset)
    s.master.y = 0.633
    if (mountain) {
      const z = stageEntry[stage],
        at = continueWalk ? previous : roadAt(z)
      Object.assign(s.player, at === previous ? { x: previous.x, z: previous.z, hp: previous.hp } : at)
      const seat = masterTerrace(stage)
      Object.assign(s.master, seat)
      s.master.y = stage === 3 ? 2.48 : 0
      s.bossEntered = stage === 3 && cinematic
      if (stage === 1 && !continueWalk) {
        s.flasks = 1
        s.gems = 0
        s.pickupSerial = 0
      }
    }
    s.drops = []
    s.wave = 1
    s.waveCount = mountain || stage === 3 ? 1 : s.ruleset === '1.0' ? 2 : 3
    s.bossPhase = 1
    s.bossRush = 0
    s.bossCycle = 0
    s.swordWaves = []
    s.enemies = []
    s.effects = []
    s.orbs = []
    s.token = ''
    s.bullet = 0
    s.energy = mountain && continueWalk ? energy : 85
    // Q, F and V keep their HUD indices. The final two timers belong to automatic Q/F triggers.
    s.soulCooldowns = this.v9Combat ? [0, 0, 0, 0, 0] : mountain ? [0, 0, 0] : [0, 0]
    s.buffer = ''
    s.bufferTime = 0
    delete s.bufferAim
    delete s.bufferFrame
    delete s.bufferExpires
    if (this.modern()) s.inputQueue = []
    s.guardHeld = false
    s.guardProtection = false
    s.arenaLimit = 20
    s.gateOpen = 0
    s.lastVerdict = null
    s.pendingSoul = null
    s.notice = ''
    s.noticeTime = 0
    const primary = (s.ai.law.primaryEnemy === 'storm_brute' ? 'storm_brute' : 'shield_guard') as Kind
    const wave: [Kind, number, number][] =
      stage === 1
        ? [
            ['claw', -0.45, -0.1],
            ['claw', -3.7, -2.4],
            ['claw', 3.6, -3.1]
          ]
        : stage === 2
          ? [
              [primary, 0.1, -0.4],
              ['claw', -3.4, -2.2],
              [s.ai.law.thornsCounterAura ? 'storm_brute' : 'shield_guard', 3.2, -2.9]
            ]
          : [['master', 0.15, -2.4]]
    s.enemies = wave.map(([kind, x, z], i) => {
      const e = actor(kind === 'master' ? 'master' : 'shade-' + i, kind, x, z, s.ruleset)
      if (mountain) {
        const zz = stage === 1 ? [36.4, 29.2, 23.6][i] : stage === 2 ? [7, 1, -6.8][i] : -32.8
        Object.assign(e, roadAt(zz, stage === 3 ? 0.5 : [-1.3, 1.7, 0.15][i]))
        if (stage === 1 && s.chapterRevision === 3) {
          e.kind = 'sentinel'
          e.tactic = i
          if (i === 2) e.hp = e.maxHp = 150
        } else if (stage === 1 && i === 2) {
          e.kind = 'caster'
          e.hp = e.maxHp = 115
        }
      }
      e.cooldown = 15 + 12 * i
      return e
    })
    if (stage === 2 && this.modern()) {
      s.brothers = {
        intro: false,
        saluted: false,
        firstBreak: '',
        hitsTaken: 0,
        covers: 0,
        lastLead: '',
        rewards: false
      }
      s.enemies = (['elder', 'swift'] as const).map((kind, i) => {
        const at = roadAt(1.5, i ? 1.21 : -1.21),
          a = actor(kind, kind, at.x, at.z)
        a.cooldown = i ? 53 : 19
        return a
      })
    } else delete s.brothers
    if (stage === 3 && !cinematic && !mountain) s.master = s.enemies[0]
    this.fx('staff', s.master, 0, 39, 2.4, 45)
  }
  private fx(type: string, p: Point, angle = 0, hue = 40, size = 1, life = 26, owner = '', end?: Point) {
    const s = this.state
    const e: Effect = { id: ++s.serial, type, x: p.x, z: p.z, angle, hue, size, life, age: 0, owner }
    if (end) {
      e.x2 = end.x
      e.z2 = end.z
    }
    s.effects.push(e)
    return e
  }
  private modern() {
    return this.state.ruleset === '2.0' && this.state.impactRevision === 1
  }
  private get duel() {
    return this.modern() && (this.state.duelRevision ?? 0) >= 4
  }
  private get preciseAim() {
    return this.modern() && (this.state.duelRevision ?? 0) >= 5
  }
  private get localHits() {
    return this.modern() && (this.state.duelRevision ?? 0) >= 6
  }
  private get responsive() {
    return this.modern() && (this.state.duelRevision ?? 0) >= 7
  }
  private get v9Combat() {
    return this.responsive && (this.state.duelRevision ?? 0) >= 8 && (this.state.chapterRevision ?? 0) >= 3
  }
  private get v10Combat() {
    return this.v9Combat && (this.state.duelRevision ?? 0) >= 9
  }
  private clearStrikes() {
    const s = this.state
    if (ordinary(s.buffer)) {
      s.buffer = ''
      delete s.bufferAim
      delete s.bufferFrame
      delete s.bufferExpires
    }
    const queue = s.inputQueue
    if (!queue) return
    for (let i = queue.length - 1; i >= 0; i--) {
      if (ordinary(queue[i].key)) queue.splice(i, 1)
    }
  }
  private canRoll(p: Actor) {
    // The last eight frames of the judgment stance are follow-through. An early roll still exits at tick 12.
    if (this.v9Combat && p.mode === 'cast' && p.duration === 20 && p.age >= 12) return true
    return p.mode !== 'execute' && (!this.localHits || (p.mode !== 'stun' && p.mode !== 'cast'))
  }
  private stopOnHit(victim: Actor, attacker: Actor, heavy: boolean) {
    if (this.localHits) {
      const seconds = heavy ? heavyHitstop : lightHitstop
      victim.stop = Math.max(victim.stop, seconds)
      if (attacker.mode !== 'dodge') attacker.stop = Math.max(attacker.stop, seconds)
    } else {
      victim.stop = attacker.stop = this.modern() ? (heavy ? 0.125 : 0.07) : heavy ? 0.115 : 0.065
    }
  }
  private bufferAction(entry: BufferedAction) {
    const s = this.state
    s.buffer = entry.key
    if (this.preciseAim) {
      if (this.responsive) s.bufferExpires = entry.expires
      s.bufferFrame = entry.frame
      s.bufferAim = entry.aim
    }
  }
  private focus(change: Input['focus']) {
    const s = this.state
    const eligible = (a: Actor) => a.hp > 0 && distance(s.player, a) <= 23
    if (s.focusId && !s.enemies.some((a) => a.id === s.focusId && eligible(a))) delete s.focusId
    if (!change) return
    if (change === 'toggle' && s.focusId) {
      delete s.focusId
      return
    }
    const list = s.enemies.filter(eligible)
    if (!list.length) return
    const index = list.findIndex((a) => a.id === s.focusId)
    const next = index < 0
      ? list.reduce((a, b) => distance(s.player, a) <= distance(s.player, b) ? a : b)
      : list[(index + list.length + (change === 'previous' ? -1 : 1)) % list.length]
    s.focusId = next.id
  }
  private highlight(kind: NonNullable<World['highlight']>['kind'], at: Point) {
    const s = this.state
    if (this.duel && !(s.highlight?.frame === s.frame && s.highlight.kind === 'final'))
      s.highlight = { frame: s.frame, kind, x: at.x, z: at.z }
  }
  private meleeTarget(input: Input) {
    const s = this.state,
      p = s.player
    const focus = s.focusId && s.enemies.find((a) => a.id === s.focusId && a.hp > 0 && distance(p, a) < 5.8)
    if (focus) return focus
    const aim =
      Number.isFinite(input.aimX) && Number.isFinite(input.aimZ)
        ? direction(p, { x: input.aimX!, z: input.aimZ! })
        : p.facing
    return living(s)
      .filter((e) => distance(p, e) < 5.8 && Math.abs(wrap(direction(p, e) - aim)) < 1.45)
      .sort((a, b) => distance(p, a) - distance(p, b))[0]
  }
  private strikeTarget(input: Input, aim: StrikeAim | undefined, strike: 'light' | 'heavy' | 'counter') {
    const s = this.state, p = s.player
    const counter = strike === 'counter', reach = counter ? (this.v10Combat ? followUpReach : 6.3) : 5.8
    if (this.preciseAim && s.focusId) {
      const focus = s.enemies.find(e => e.id === s.focusId && e.hp > 0)
      if (focus && (!this.v10Combat || !counter || distance(p, focus) <= reach)) return focus
    }
    if (!aim) {
      const controls = this.preciseAim ? {} : input
      return counter ? this.target(controls, reach) : this.meleeTarget(controls)
    }
    let picked: Actor | undefined, aligned: Actor | undefined
    let nearestPoint = Infinity, bestCosine = Math.cos(0.72), nearestAlongRay = Infinity
    for (const enemy of s.enemies) {
      if (enemy.hp <= 0) continue
      const dx = enemy.x - p.x, dz = enemy.z - p.z, range = Math.hypot(dx, dz)
      const executable = this.v10Combat && strike === 'light' && enemy.parryWindow > 0
      if (range > (executable ? followUpReach : reach)) continue
      if (aim.aimX !== undefined && aim.aimZ !== undefined) {
        const pointDistance = Math.hypot(enemy.x - aim.aimX, enemy.z - aim.aimZ)
        if (pointDistance <= 2.2 && pointDistance < nearestPoint) {
          picked = enemy
          nearestPoint = pointDistance
        }
      }
      const cosine = (dx * aim.aimDX + dz * aim.aimDZ) / Math.max(0.0001, range)
      if (cosine > bestCosine || (cosine === bestCosine && range < nearestAlongRay)) {
        aligned = enemy
        bestCosine = cosine
        nearestAlongRay = range
      }
    }
    return picked ?? aligned
  }
  private recoil(a: Actor) {
    const r = a.recoil
    if (!r) return
    const step = r.remaining * 0.26
    this.move(a, Math.sin(r.angle) * step, Math.cos(r.angle) * step)
    r.remaining -= step
    if (r.remaining < 0.012) delete a.recoil
  }
  private contact(victim: Actor, attacker: Actor, damage: number, heavy: boolean, broken: boolean) {
    const attackAngle = direction(attacker, victim),
      execute = attacker.mode === 'execute'
    const impact = this.fx(
      'bladeImpact',
      victim,
      attackAngle,
      heavy ? 36 : 46,
      heavy ? 1.35 : 1,
      38,
      victim.id
    )
    impact.source = attacker.id
    // Posed skin refines this near-side capsule contact when the rig is available.
    if (this.localHits) {
      impact.x -= Math.sin(attackAngle) * victim.radius
      impact.z -= Math.cos(attackAngle) * victim.radius
    }
    impact.damage = Math.max(1, Math.round(damage))
    impact.emphasis = execute ? 'execute' : broken ? 'break' : heavy ? 'heavy' : undefined
    impact.cut = attacker.combo
    victim.freezeFrame = attacker.freezeFrame = this.state.frame
    victim.struckFrame = this.state.frame
    if (victim.mode !== 'cover')
      victim.recoil = {
        angle: attackAngle,
        remaining: (execute ? 1.1 : heavy ? 0.72 : 0.23) * (victim.kind === 'master' ? 0.26 : 1)
      }
  }
  private notice(message: string) {
    this.state.notice = message
    this.state.noticeTime = 75
  }
  private constrain(a: Actor) {
    const s = this.state
    if (s.ruleset === '2.0') stayOnRoute(a, a.radius, s.stage, s.stage === 2 && s.ai.law.arenaShrinkLightning)
    else constrain(a, a.radius, s.arenaLimit)
  }
  private move(a: Actor, dx: number, dz: number) {
    const s = this.state,
      oldX = a.x,
      oldZ = a.z
    a.x += dx
    a.z += dz
    this.constrain(a)
    const d = Math.hypot(a.x - oldX, a.z - oldZ)
    a.walk += d
    a.stride = Math.max(a.stride, d)
    if (Math.floor(a.walk / 0.98) !== Math.floor((a.walk - d) / 0.98)) {
      const mark = this.fx(
        s.ruleset === '2.0' && a.kind === 'student' ? 'footprint' : 'ripple',
        a,
        a.facing,
        206,
        Math.floor(a.walk / 0.98) % 2 ? 1 : -1,
        s.ruleset === '2.0' && a.kind === 'student' ? 210 : 32,
        a.id
      )
      if (mark.type === 'footprint') mark.force = d
    }
  }
  private target(i: Input, range = 24) {
    const s = this.state,
      p = s.player
    const focus = s.focusId && s.enemies.find((a) => a.id === s.focusId && a.hp > 0 && distance(p, a) <= range)
    if (focus) return focus
    const aimed = Number.isFinite(i.aimX) && Number.isFinite(i.aimZ)
    const theta = aimed ? direction(p, { x: i.aimX!, z: i.aimZ! }) : p.facing
    let best: Actor | undefined,
      score = Infinity
    for (const e of living(s)) {
      const d = distance(p, e),
        angle = Math.abs(wrap(direction(p, e) - theta))
      const cost = d + (aimed ? 4.2 : 0.45) * angle
      if (d <= range && cost < score) {
        score = cost
        best = e
      }
    }
    return best
  }
  private hurt(
    e: Actor,
    damage: number,
    posture: number,
    attacker: Actor,
    heavy = false,
    technique: 'normal' | 'pierce' | 'interrupt' | 'execute' | 'deflect' = 'normal'
  ) {
    const s = this.state,
      p = s.player
    if (e.hp <= 0 || e.mode === 'awaken') return false
    const back = technique !== 'deflect' && Math.abs(wrap(direction(e, attacker) - e.facing)) > Math.PI * 0.56
    if (e.kind === 'shield_guard' && !back && e.mode !== 'stun' && e.parryWindow <= 0 && technique === 'normal') {
      this.fx('shield', e, e.facing, 261, 1.3, 24)
      this.notice('正面封锁　·　弹反或绕背')
      attacker.stop = 0.065
      return false
    }
    const interrupt = technique === 'interrupt'
    if (e.kind === 'master' && e.feint && e.mode === 'windup' && !heavy && !interrupt && e.age < e.duration * 0.68) {
      if (this.duel) this.clash(e, attacker)
      else this.fx('parry', e, e.facing, 43, 1.6, 29)
      this.notice('师父横刀　·　收势再攻')
      if (!this.duel || e.posture > 0) action(e, 'strike', 17)
      e.feint = false
      return false
    }
    if (e.kind === 'storm_brute' || (s.stage === 2 && s.ai.law.thornsCounterAura)) {
      e.burst = heavy ? 0 : e.burst + 1
      if (e.burst >= 3) {
        e.burst = 0
        this.fx('recoil', e, 0, 265, 2.75, 34)
        if (distance(e, p) < 2.9) this.takeHit(e, 11)
      }
    }
    if (interrupt) {
      damage = Math.round(damage * 1.35)
      posture = Math.round(posture * 1.55)
    }
    if (s.ruleset === '2.0' && technique !== 'deflect') damage *= 1 + 0.06 * Math.min(9, s.gems)
    if (e.kind === 'elder' && e.mode === 'guard' && !heavy && !back) {
      if (this.duel) this.clash(e, attacker)
      else this.fx('shield', e, e.facing, 35, 1.1, 16)
      attacker.stop = 0.07
      return false
    }
    const actualDamage = Math.min(e.hp, damage * (back ? 1.18 : 1))
    const postureBreak = e.posture > 0 && posture >= e.posture
    e.hp = Math.max(0, e.hp - damage * (back ? 1.18 : 1))
    e.posture = Math.max(0, e.posture - posture)
    this.stopOnHit(e, attacker, heavy)
    s.stats.landedCount++
    if (back) s.stats.backHits++
    s.stats.backstabRatio = s.stats.backHits / s.stats.landedCount
    if (technique === 'execute') p.hp = Math.min(p.maxHp, p.hp + 14)
    s.energy = Math.min(100, s.energy + (technique === 'execute' ? 18 : heavy ? 9 : 5))
    if (this.modern()) this.contact(e, attacker, actualDamage, heavy, e.posture === 0)
    else
      this.fx(
        'hit',
        { x: (e.x * 2 + p.x) / 3, z: (e.z * 2 + p.z) / 3 },
        attacker.facing + (p.combo % 2 ? 1.03 : -1.03),
        heavy ? 36 : 47,
        heavy ? 1.4 : 1,
        26,
        e.id
      )
    if (interrupt) {
      e.counterHitFrame = s.frame
      this.fx('parry', e, p.facing, 32, 1.45, 20, e.id)
    }
    if (s.ruleset !== '1.0' && e.kind === 'master' && s.bossPhase === 1 && e.hp <= e.maxHp * 0.5) {
      s.bossPhase = 2
      if (this.modern()) {
        s.inputQueue = []
        s.buffer = ''
        s.bufferTime = 0
        if (this.responsive) {
          delete s.bufferFrame
          delete s.bufferAim
          delete s.bufferExpires
        }
        action(p, 'guard')
        p.facing = direction(p, e)
        p.stride = 0
      }
      if (s.ruleset === '2.0')
        for (const fx of s.effects)
          if (
            [
              'sword_judgment',
              'wave_triple',
              'thunder_chain',
              'vortex_pull',
              'frost_nova',
              'meteor_cleave'
            ].includes(fx.type)
          )
            fx.age = Math.max(fx.age, fx.life - 8)
      s.bossRush = 0
      s.token = e.id
      s.bullet = 0
      e.hp = e.maxHp * 0.5
      delete e.frostUntil
      e.posture = e.maxPosture
      e.parryWindow = 0
      e.stop = 0
      e.follow = e.feint = false
      action(e, 'awaken', 83)
      this.fx('ignition', e, e.facing, 24, 4.6, 84, e.id)
      this.notice('断刃二式　·　赤金焚脉')
      return true
    }
    if (e.posture <= 0 && s.brothers && !s.brothers.firstBreak) s.brothers.firstBreak = e.id
    if (e.hp <= 0 && s.wave === s.waveCount && !s.enemies.some((a) => a.hp > 0)) this.highlight('final', e)
    if (e.hp <= 0 && (e.kind === 'elder' || e.kind === 'swift')) {
      action(e, 'yield', 1000)
      e.stop = 0
      delete e.recoil
      e.parryWindow = 0
      if (s.token === e.id) s.token = ''
      const zz = Math.max(-9, Math.min(6, e.z))
      const rail = roadAt(zz, (e.kind === 'elder' ? -1 : 1) * (roadWidth(zz) - 1.06))
      e.dx = rail.x
      e.dz = rail.z
      e.facing = direction(e, p)
      this.fx(e.kind === 'elder' ? 'b1_defeated' : 'b2_defeated', e, 0, 42, 1, 100, e.id)
      return true
    }
    if (e.hp <= 0) {
      action(e, 'dead', 1000)
      if (s.ruleset === '2.0' && e.kind !== 'master') {
        const a = this.random() * Math.PI * 2,
          isFlask = (s.pickupSerial + s.drops.length) % 2 === 0
        const end = { x: e.x + Math.sin(a) * 0.92, z: e.z + Math.cos(a) * 0.92 }
        stayOnRoute(end, 0.2, s.stage)
        s.drops.push({
          id: ++s.serial,
          item: isFlask ? 'L01' : 'L02',
          x: e.x,
          z: e.z,
          dx: end.x - e.x,
          dz: end.z - e.z,
          age: 0,
          flight: -1
        })
      }
      if (s.token === e.id) s.token = ''
      this.fx('vanish', e, 0, e.kind === 'master' ? 42 : 339, 1.3, 38)
      return true
    }
    if (this.v10Combat && postureBreak && technique !== 'execute') this.openExecution(e)
    const interruptedMob = interrupt && e.kind !== 'master' && e.kind !== 'elder' && e.kind !== 'swift'
    if (
      !['rushAim', 'rush', 'waveAim', 'wave', 'cover'].includes(e.mode) &&
      (e.posture <= 0 || interruptedMob || (heavy && !interrupt && e.kind !== 'master' && e.kind !== 'storm_brute'))
    ) {
      const stun = e.posture <= 0 ? 62 : 27
      action(e, 'stun', interruptedMob ? Math.max(e.duration, 34, stun) : stun)
      e.cooldown = 36
      if (e.posture <= 0) e.posture = e.maxPosture * 0.65
      if (s.token === e.id) s.token = ''
    } else if (
      s.ruleset === '2.0' &&
      e.kind !== 'master' &&
      e.kind !== 'storm_brute' &&
      (e.mode === 'idle' || (this.modern() && e.mode === 'recover'))
    )
      action(e, 'stun', 10)
    return true
  }
  private openExecution(e: Actor, legacyFrames = 0) {
    if (this.v10Combat) {
      e.parryWindow = Math.max(e.parryWindow, 58)
      e.executionOpenedFrame = this.state.frame
    } else e.parryWindow = legacyFrames
  }
  private clash(defender: Actor, attacker: Actor) {
    const hit = this.fx('clash', defender, direction(defender, attacker), 42, 1.3, 27, defender.id)
    hit.source = attacker.id
    defender.posture = Math.max(0, defender.posture - 8)
    attacker.posture = Math.max(0, attacker.posture - 5)
    attacker.stop = defender.stop = 0.07
    attacker.freezeFrame = defender.freezeFrame = this.state.frame
    if (defender.posture === 0) {
      action(defender, 'stun', 48)
      this.openExecution(defender, 36)
      this.notice('架势已破　·　轻击一闪')
    } else if (attacker.posture === 0) {
      action(attacker, 'stun', 25)
      attacker.posture = 30
    }
  }
  private justDodge() {
    const s = this.state, p = s.player
    if (p.mode !== 'dodge' || p.burst) return
    const roll = s.roll
    if (this.duel ? !roll || s.frame - roll.frame > 10 : p.age > 9) return
    p.burst = 1
    if (this.v10Combat && roll) {
      s.bullet = Math.max(s.bullet, 16)
      roll.until = Math.max(roll.until, s.frame + 36)
    } else if (!this.localHits) s.bullet = 21
    s.energy = Math.min(100, s.energy + (this.v10Combat ? 15 : 16))
    this.fx('perfectDodge', roll || p, roll?.facing ?? p.facing, 41, 1.45, 27, p.id)
    this.highlight('dodge', roll || p)
    this.notice('踏隙　·　极限闪避')
  }
  // A clean sidestep can clear the blade entirely. Test the vacated capsule on the contact beat too.
  private missedRoll(e: Actor, reach: number) {
    const s = this.state, origin = s.roll
    if (origin && s.player.mode === 'dodge' && distance(e, origin) < reach &&
        Math.abs(wrap(direction(e, origin) - e.facing)) < 1.32) this.justDodge()
  }
  private takeHit(e: Actor, damage: number, guardDamage = 19, guardable = true) {
    const s = this.state,
      p = s.player
    if (p.mode === 'execute' || (this.localHits && p.mode === 'cast')) return
    if (p.mode === 'dodge' && p.age <= 15) {
      this.justDodge()
      return
    }
    if (guardable && p.mode === 'guard') {
      const perfect = this.v10Combat ? p.parryWindow <= 0.24 * 60 && !p.swingHit : p.age <= 0.24 * 60 && p.parryWindow === 0
      if (perfect) {
        s.stats.parrySuccessCount++
        if (this.v10Combat) p.swingHit = true
        else p.parryWindow = 1
        p.stop = e.stop = this.modern() ? 0.125 : 0.115
        if (this.modern()) p.freezeFrame = e.freezeFrame = s.frame
        if (!['rush', 'wave', 'waveAim'].includes(e.mode)) action(e, 'stun', 75)
        this.openExecution(e, 51)
        if (s.ruleset === '2.0') {
          e.posture = 0
          s.bullet = 51
        }
        e.feint = false
        s.token = ''
        if (s.brothers && !s.brothers.firstBreak) s.brothers.firstBreak = e.id
        const elder = s.enemies.find((x) => x.kind === 'elder' && x.hp > 0)
        if (e.kind === 'swift' && elder && distance(elder, e) < 7 && s.brothers) {
          action(elder, 'cover', 29)
          delete elder.recoil
          elder.facing = direction(elder, p)
          s.token = elder.id
          s.brothers.covers++
          this.fx('b1_cover', elder, elder.facing, 38, 1, 38, elder.id)
        }
        s.energy = Math.min(100, s.energy + 18)
        const parry = this.fx('parry', p, direction(p, e), 46, 2, 34, e.id)
        if (this.modern()) {
          if (this.localHits) parry.source = p.id
          parry.emphasis = 'parry'
          this.highlight('parry', e)
          for (const near of living(s))
            if (near !== e && near.mode !== 'cover' && distance(near, p) < 3.3) {
              near.recoil = { angle: direction(p, near), remaining: 0.78 }
              if (near.kind !== 'master') action(near, 'stun', 20)
            }
        }
        this.notice('完美弹反　·　轻击处决')
        this.trigger('on_parry')
        return
      }
      p.posture = Math.max(0, p.posture - guardDamage)
      this.fx('shield', p, p.facing, 205, 1, 21)
      if (p.posture > 0) return
      action(p, 'stun', 32)
      p.posture = 35
    }
    if (s.brothers) s.brothers.hitsTaken++
    if (p.mode === 'light' || p.mode === 'heavy') s.stats.greedyHitTaken++
    p.hp = Math.max(0, p.hp - damage)
    if (s.ruleset === '2.0' && p.hp > 0 && p.mode === 'idle') action(p, 'stun', 12)
    if (this.modern()) {
      const heavy = e.kind === 'storm_brute' || e.mode === 'rush' || e.mode === 'wave'
      this.stopOnHit(p, e, heavy)
      this.contact(p, e, damage, heavy, p.mode === 'stun' && p.posture === 35)
    } else this.fx('wound', p, direction(e, p), 354, 1.1, 26)
    if (p.hp <= 0) {
      action(p, 'dead')
      s.phase = 'defeat'
      s.sceneTick = 0
    }
  }
  private trigger(trigger: string) {
    const s = this.state
    for (let i = 0; i < s.souls.length; i++) if (s.souls[i].trigger === trigger) this.cast(i, false)
  }
  private cast(slot: number, manual: boolean) {
    const s = this.state,
      p = s.player,
      soul = s.souls[slot]
    const cost = manual ? 18 : 10
    const independent = this.v9Combat
    const timer = !manual && independent ? slot + 3 : slot
    if (!soul || s.soulCooldowns[timer] > 0 || (s.energy < cost && !(manual && this.responsive))) return
    s.energy = Math.max(0, s.energy - cost)
    if (independent) {
      while (s.soulCooldowns.length < timer) s.soulCooldowns.push(0)
      s.soulCooldowns[timer] = manual ? 210 : 185
    } else {
      s.soulCooldowns[timer] = s.ruleset === '1.0' ? (manual ? 100 : 128) : manual ? 265 : 225
    }
    const origin = { x: p.x, z: p.z },
      foes = living(s),
      front = this.target({})
    if (front) p.facing = direction(p, front)
    if (this.duel && soul.shape === 'vortex_pull') {
      origin.x += Math.sin(p.facing) * 2.15
      origin.z += Math.cos(p.facing) * 2.15
      stayOnRoute(origin, 0.18, s.stage)
    }
    if (this.duel && soul.shape === 'meteor_cleave') {
      const reach = front ? Math.min(distance(p, front), soul.radius * .64) : 1.8
      origin.x += Math.sin(p.facing) * reach
      origin.z += Math.cos(p.facing) * reach
      stayOnRoute(origin, .18, s.stage)
    }
    const spell = this.fx(soul.shape, origin, p.facing, soul.hue, soul.radius, 43, p.id)
    spell.secondaryHue = soul.secondaryHue
    if (front && distance(p, front) <= soul.radius) spell.target = front.id
    if (this.duel && (soul.shape === 'wave_triple' || soul.shape === 'meteor_cleave')) {
      spell.hits = {}
      spell.force = soul.knockback
    }
    this.notice(soul.name)
    if (soul.shape === 'phantom_clone') {
      const shadow = s.effects.at(-1)!
      shadow.life = 42
    }
    let chain: Point = origin
    const ordered = foes.sort((a, b) => distance(p, a) - distance(p, b))
    for (const e of ordered) {
      const d = distance(soul.shape === 'thunder_chain' ? chain : origin, e)
      if (d > soul.radius) continue
      const theta = direction(p, e),
        angle = Math.abs(wrap(theta - p.facing))
      if (soul.shape === 'wave_triple' && angle > 0.95 && d > 1.4) continue
      if (soul.shape === 'thunder_chain') {
        const link = this.fx('arc', chain, theta, soul.hue, 1, 24, p.id, e)
        link.source = 'id' in chain ? String(chain.id) : p.id
        link.target = e.id
        chain = e
      }
      if (soul.shape === 'phantom_clone') continue
      if (this.duel && (soul.shape === 'vortex_pull' || spell.hits)) continue
      const force = soul.knockback - soul.pull
      if (!this.hurt(e, soul.shape === 'meteor_cleave' ? 35 : 24, 30, p, true)) continue
      if (e.mode === 'cover') continue
      const weight = e.kind === 'master' && s.ruleset !== '1.0' ? 0.18 : 0.55
      this.move(e, Math.sin(theta) * force * weight, Math.cos(theta) * force * weight)
      if (soul.shape === 'frost_nova' && e.hp > 0 && (e.kind !== 'master' || s.ruleset === '1.0'))
        action(e, 'stun', 51)
      if (this.duel && soul.shape === 'frost_nova' && e.hp > 0 && e.mode !== 'awaken') e.frostUntil = s.frame + 95
    }
  }
  private playerTurn(input: Input) {
    const s = this.state,
      p = s.player
    const mx = Number.isFinite(input.x) ? Math.max(-1, Math.min(1, input.x!)) : 0,
      mz = Number.isFinite(input.z) ? Math.max(-1, Math.min(1, input.z!)) : 0
    const n = Math.hypot(mx, mz)
    if (this.localHits) p.cooldown = Math.max(0, p.cooldown - 1)
    const interruptible = ordinary(p.mode) || p.mode === 'counter' || p.mode === 'recover'
    let urgent = ''
    if (this.responsive) {
      if (ordinary(s.buffer) && s.bufferExpires !== undefined && s.frame > s.bufferExpires) this.clearStrikes()
      if (n > .1 && !input.light && !input.heavy) {
        this.clearStrikes()
        if (interruptible && p.age >= (p.mode === 'recover' ? 8 : strikeBeat(p).impact + 3)) {
          p.stop = 0
          delete p.recoil
          action(p, 'idle')
        }
      }
      if (interruptible || movingModes.includes(p.mode)) {
        if (input.dodge && (interruptible || p.cooldown <= 0)) urgent = 'dodge'
        else if (input.ult && s.energy >= 80 && !s.soulCooldowns[2]) urgent = 'ult'
        else if (input.q && s.souls[0] && !s.soulCooldowns[0]) urgent = 'q'
        else if (input.e && s.souls[1] && !s.soulCooldowns[1]) urgent = 'e'
        else if (input.parryPressed || (input.guard && !s.guardHeld)) urgent = input.parryPressed ? 'parry' : 'guard'
      }
      if (urgent) {
        this.clearStrikes()
        if (interruptible) {
          if (urgent === 'dodge') p.cooldown = 0
          p.stop = 0
          delete p.recoil
          action(p, 'idle')
        }
      }
    }
    const canUseItem = !this.localHits || (this.canRoll(p) && p.mode !== 'dodge' &&
      !(p.cooldown <= 0 && (input.dodge || s.buffer === 'dodge' || s.inputQueue?.some(a => a.key === 'dodge'))))
    if (canUseItem && s.ruleset === '2.0' && input.ult && s.energy >= 80 && s.soulCooldowns[2] === 0) {
      if (this.v9Combat) {
        action(p, 'cast', 20)
        s.bullet = Math.max(s.bullet, 16)
      } else if (this.localHits) action(p, 'cast', 12)
      s.energy -= 80
      s.soulCooldowns[2] = 520
      const foe = this.target(input, 6),
        at = foe || p
      this.fx('sword_judgment', at, p.facing, 43, 4.1, 95, p.id)
      for (const e of living(s)) {
        if (distance(e, at) >= 4.1 || !this.hurt(e, 65, 65, p, true, 'pierce')) continue
        if (this.duel && e.hp > 0 && e.mode !== 'awaken' && e.mode !== 'cover')
          e.recoil = { angle: distance(e, at) < 0.01 ? p.facing : direction(at, e), remaining: e.kind === 'master' ? 0.65 : 1.9 }
      }
      if (urgent === 'ult') p.stop = 0
      this.notice('八卦镇魂刀阵')
    }
    if (canUseItem && s.ruleset === '2.0' && input.drink && s.flasks > 0 && p.hp < p.maxHp &&
        (!this.localHits || (p.mode !== 'cast' && p.mode !== 'recover'))) {
      if (this.localHits) action(p, 'recover', 18)
      p.hp = Math.min(p.maxHp, p.hp + 45)
      s.flasks--
      this.fx('drink', p, 0, 163, 1.3, 36)
      this.notice('饮露回元')
    }
    if (this.modern()) {
      const queue = (s.inputQueue ??= [])
      const leavingAction = this.localHits && p.stop === 0 && p.duration > 0 && p.age + 1 >= p.duration
      const readyRoll = p.cooldown <= 0 && (this.canRoll(p) || leavingAction)
      const startingRoll = readyRoll && (input.dodge || (this.localHits &&
        (s.buffer === 'dodge' || queue.some(entry => entry.key === 'dodge'))))
      const canCounter = this.duel && (startingRoll ||
        (s.roll && s.frame <= s.roll.until && (p.mode === 'dodge' || p.mode === 'idle')))
      for (const [key, pressed] of [
        ['dodge', input.dodge],
        ['q', input.q],
        ['e', input.e],
        ['heavy', input.heavy],
        [canCounter ? 'counter' : 'light', input.light],
        [input.parryPressed ? 'parry' : 'guard', input.parryPressed || (input.guard && !s.guardHeld)]
      ] as const) {
        if (!pressed || (urgent && key !== urgent && !(urgent === 'dodge' && key === 'counter'))) continue
        if (this.responsive && ordinary(key)) {
          const swinging = ordinary(p.mode)
          if (swinging && p.stop <= 0 && p.age < Math.min(p.duration - 4,
            Math.max(strikeBeat(p).impact + 1, Math.floor(p.duration * .56)))) continue
          const replaced = ordinary(s.buffer) || queue.some(e => ordinary(e.key))
          this.clearStrikes()
          const aim = strikeAim(input, p)
          // A deliberate retarget may wait for this swing to finish, including its hitstop.
          const window = swinging && aim && !replaced ? Math.max(12, p.duration - p.age + Math.ceil(p.stop * 60)) : 12
          queue.push({ key, frame: s.frame, aim, expires: s.frame + window })
          continue
        }
        const last = queue.at(-1)
        const aim = this.preciseAim && (key === 'light' || key === 'heavy' || key === 'counter') ? strikeAim(input, p) : undefined
        if (aim || key === 'parry' || !last || last.key !== key || s.frame - last.frame > 5)
          queue.push({ key, frame: s.frame, ...(aim && { aim }) })
      }
      const priority = startingRoll ? 'dodge' : urgent && urgent !== 'ult' ? urgent : canCounter && queue.some((e) => e.key === 'counter') ? 'counter' : ''
      if (priority && s.buffer !== priority) {
        const i = queue.findIndex((e) => e.key === priority)
        if (i >= 0) {
          const next = queue.splice(i, 1)[0]
          if (s.buffer) queue.unshift({ key: s.buffer, frame: s.bufferFrame ?? s.frame, aim: s.bufferAim, ...(this.responsive && { expires: s.bufferExpires }) })
          this.bufferAction(next)
        }
      }
      while (queue.length && (s.frame - queue[0].frame > 72 || (queue[0].expires ?? Infinity) < s.frame)) queue.shift()
      if (!s.buffer && queue.length) this.bufferAction(queue.shift()!)
      s.bufferTime = 72
    } else if (input.dodge) {
      s.buffer = 'dodge'
      s.bufferTime = 14
    } else if (input.q || input.e) {
      s.buffer = input.q ? 'q' : 'e'
      s.bufferTime = 15
    } else if (input.heavy || input.light) {
      s.buffer = input.heavy ? 'heavy' : 'light'
      s.bufferTime = 16
    } else if ((input.parryPressed || (input.guard && !s.guardHeld)) && !s.buffer) {
      s.buffer = input.parryPressed ? 'parry' : 'guard'
      s.bufferTime = 12
    }
    s.guardHeld = !!input.guard
    if (this.localHits && s.buffer === 'dodge' && p.cooldown <= 0 && this.canRoll(p)) {
      p.stop = 0
      delete p.recoil
    }
    if (this.v10Combat && p.mode === 'guard') p.parryWindow++
    if (p.stop > 0) {
      if (p.freezeFrame !== s.frame) {
        p.stop = Math.max(0, p.stop - DT)
        if (this.v10Combat && p.stop < Number.EPSILON) p.stop = 0
      }
      return
    }
    this.recoil(p)
    p.age++
    if (!this.localHits) p.cooldown = Math.max(0, p.cooldown - 1)
    p.chain = Math.max(0, p.chain - 1)
    p.posture = Math.min(p.maxPosture, p.posture + (p.mode === 'guard' ? 0.05 : 0.17))
    p.stride = 0
    if (p.mode !== 'guard') {
      p.parryWindow = 0
      s.guardProtection = false
    }
    const guardExpired = this.v10Combat ? p.parryWindow >= 16 : p.age >= Math.ceil(0.24 * 60)
    if (p.mode === 'guard' && !input.guard && (!s.guardProtection || guardExpired)) {
      action(p, 'idle')
      s.guardProtection = false
    }
    if (p.duration && p.age >= p.duration) {
      if (this.v10Combat && p.mode === 'dodge' && p.burst && s.roll) s.roll.until = s.frame + 36
      action(p, 'idle')
    }
    if (s.buffer === 'dodge' && p.cooldown <= 0 && this.canRoll(p)) {
      const angle = n > 0.1 ? Math.atan2(mx, mz) : p.facing + Math.PI
      p.dx = Math.sin(angle)
      p.dz = Math.cos(angle)
      p.burst = 0
      p.cooldown = 30
      action(p, 'dodge', 22)
      if (this.duel) s.roll = { x: p.x, z: p.z, facing: p.facing, frame: s.frame, until: s.frame + p.duration + 22 }
      s.stats.dodgeCount++
      if (p.dx < -0.18) s.stats.dodgeLeft++
      if (p.dx > 0.18) s.stats.dodgeRight++
      this.fx('dodge', p, angle, 205, 1, 20)
      s.buffer = ''
      this.trigger('on_dodge')
      if (this.localHits) p.stop = 0
    }
    if (s.buffer === 'counter') {
      if (s.roll && s.frame <= s.roll.until && (p.mode === 'dodge' || p.mode === 'idle')) {
        const target = this.strikeTarget(input, s.bufferAim, 'counter')
        if (target) p.facing = direction(p, target)
        else if (s.bufferAim) p.facing = Math.atan2(s.bufferAim.aimDX, s.bufferAim.aimDZ)
        p.lockedTarget = target?.id
        p.combo = 2
        p.chain = 50
        action(p, 'counter', strikes.counter.frames)
        s.stats.lightAttackCount++
        this.notice('回身　·　追风斩')
        delete s.roll
        s.buffer = ''
      } else s.buffer = 'light'
    }
    if (s.buffer === 'q' || s.buffer === 'e') {
      if (this.responsive && (urgent === 'q' || urgent === 'e')) action(p, 'cast', 12)
      this.cast(s.buffer === 'q' ? 0 : 1, true)
      if (urgent === 'q' || urgent === 'e') p.stop = 0
      s.buffer = ''
    }
    const available = movingModes.includes(p.mode)
    const queuedParry = s.buffer === 'parry'
    if (
      (input.guard || s.buffer === 'guard' || queuedParry) &&
      available &&
      (p.mode !== 'guard' || queuedParry) &&
      (!this.modern() || !s.buffer || s.buffer === 'guard' || queuedParry)
    ) {
      action(p, 'guard')
      p.parryWindow = 0
      s.guardProtection = queuedParry
      s.stats.parryAttemptCount++
      s.buffer = ''
      const t = this.target(input)
      if (t) p.facing = direction(p, t)
    } else if (
      (s.buffer === 'light' || s.buffer === 'heavy') &&
      (available || (p.mode === 'light' && p.age >= p.duration - 6))
    ) {
      const target = this.modern() ? this.strikeTarget(input, s.bufferAim, s.buffer) : this.target(input)
      const directed = this.preciseAim && (s.bufferAim || s.focusId)
      const marked = s.buffer === 'light' && living(s).find(e =>
        e.parryWindow > 0 && (this.v10Combat ? distance(p, e) <= followUpReach : distance(p, e) < 6) &&
        (!directed || e === target))
      if (marked) {
        if (directed || this.v10Combat) p.lockedTarget = marked.id
        p.facing = direction(p, marked)
        if (this.modern()) this.fx('blink', p, p.facing, 45, 1, 22, p.id, marked)
        const gap = distance(p, marked) - p.radius - marked.radius - 0.12
        this.move(p, Math.sin(p.facing) * gap, Math.cos(p.facing) * gap)
        action(p, 'execute', 35)
        this.fx('execute', p, p.facing, 43, 2.4, 39)
        s.bullet = 28
        marked.parryWindow = 0
        if (s.ruleset === '2.0') {
          p.follow = true
          s.token = marked.id
          this.fx('executionSeal', marked, p.facing, 43, 1.55, 28, p.id)
          if (this.modern()) this.fx('judgmentBlades', marked, p.facing, 43, 1.8, 44, p.id)
        } else this.hurt(marked, 63, 80, p, true, 'pierce')
        if (marked.mode !== 'awaken') this.notice('一闪　·　断金')
        s.stats.lightAttackCount++
      } else {
        const heavy = s.buffer === 'heavy'
        if (this.modern()) p.lockedTarget = target?.id
        if (target) p.facing = direction(p, target)
        else if (s.bufferAim) p.facing = Math.atan2(s.bufferAim.aimDX, s.bufferAim.aimDZ)
        else if (!this.preciseAim && this.duel && Number.isFinite(input.aimX) && Number.isFinite(input.aimZ))
          p.facing = Math.atan2(input.aimX! - p.x, input.aimZ! - p.z)
        p.combo = heavy ? 0 : p.chain > 0 ? (p.combo % 3) + 1 : 1
        p.chain = 63
        action(p, heavy ? 'heavy' : 'light', heavy ? 53 : [0, 27, 29, 35][p.combo])
        if (heavy) s.stats.heavyAttackCount++
        else s.stats.lightAttackCount++
      }
      delete s.roll
      s.buffer = ''
    }
    if (s.ruleset === '2.0' && p.mode === 'execute' && p.age === strikes.judgment.impact && p.follow) {
      const marked = this.v10Combat ? living(s).find(e => e.id === (p.lockedTarget ?? s.token)) :
        living(s).find(e => e.id === s.token) || this.target(input, 3)
      if (marked) {
        this.highlight('execute', marked)
        this.hurt(marked, 63, 80, p, true, this.v10Combat ? 'execute' : 'pierce')
      }
      p.follow = false
    }
    if (p.mode === 'light' || p.mode === 'heavy' || p.mode === 'counter') {
      const heavy = p.mode === 'heavy',
        counter = p.mode === 'counter',
        hit = strikeBeat(p).impact
      if (this.modern() && p.age <= hit) {
        const e = living(s).find((a) => a.id === p.lockedTarget)
        if (e) {
          p.facing = direction(p, e)
          const gap = Math.max(0, distance(p, e) - idealCombatSpacing)
          let stepSlide = counter ? 0.54 : heavy ? 0.15 : 0.21
          if (this.v10Combat && counter) {
            const maxStep = (followUpReach - idealCombatSpacing) / (hit + 1)
            stepSlide = Math.min(maxStep, Math.max(stepSlide, gap / (hit - p.age + 1)))
          }
          const slide = Math.min(stepSlide, gap)
          this.move(p, Math.sin(p.facing) * slide, Math.cos(p.facing) * slide)
        } else if (counter) this.move(p, Math.sin(p.facing) * 0.27, Math.cos(p.facing) * 0.27)
      } else if (
        !this.modern() &&
        p.age <= hit + 2 &&
        (s.ruleset !== '2.0' || p.age >= strikeBeat(p).slideStart)
      ) {
        const e = this.target(input, 4.5)
        if (e) {
          p.facing += wrap(direction(p, e) - p.facing) * 0.45
          const slide = Math.max(
            0,
            Math.min(heavy ? 0.15 : 0.21, distance(p, e) - p.radius - e.radius - 0.16)
          )
          this.move(p, Math.sin(p.facing) * slide, Math.cos(p.facing) * slide)
        }
      }
      if (p.age === hit) {
        const slash = this.fx(
          heavy ? 'heavySlash' : 'slash',
          p,
          p.facing,
          heavy ? 35 : p.combo === 3 ? 351 : s.ruleset === '2.0' ? 44 : 202,
          heavy ? 2.4 : 1.9,
          this.modern() ? 33 : heavy ? 25 : 17,
          p.id
        )
        if (this.modern()) {
          slash.cut = heavy ? 0 : p.combo
          if (heavy || counter || p.combo === 3) this.fx('bladeWave', p, p.facing, heavy ? 35 : 193, 1.8, 28, p.id)
        }
        let interrupted = false
        for (const e of living(s)) {
          if (distance(p, e) > (heavy ? 2.7 : 2.18) ||
              Math.abs(wrap(direction(p, e) - p.facing)) >= (counter ? Math.PI : heavy ? 2.05 : 1.65)) continue
          const interrupt = this.v10Combat && (heavy || counter || p.combo === 3) &&
            (e.mode === 'windup' || e.mode === 'cast') && e.duration > 0 && e.age >= Math.floor(e.duration * 0.45)
          const damage = heavy ? 34 : counter ? 28 : p.combo === 3 ? 24 : 15
          const posture = heavy ? 46 : counter ? 28 : 12
          const landed = this.hurt(e, damage, posture, p, heavy, interrupt ? 'interrupt' : 'normal')
          if (landed && interrupt && e.mode !== 'awaken') interrupted = true
        }
        if (!this.v10Combat) s.orbs = s.orbs.filter((o) => {
          if (distance(p, o) < 2.65) {
            this.fx('hit', o, p.facing, 198, 1, 18)
            s.energy = Math.min(100, s.energy + 8)
            return false
          }
          return true
        })
        if (!heavy && p.combo === 3) this.trigger('combo_finisher')
        if (interrupted) this.notice('截脉　·　破招')
      }
    } else if (p.mode === 'dodge') {
      const speed = p.age < 10 ? 0.257 : 0.103
      this.move(p, p.dx * speed, p.dz * speed)
    } else if (movingModes.includes(p.mode) && n > 0.05) {
      const speed = p.mode === 'guard' ? 0.044 : 0.094
      this.move(p, (mx / Math.max(1, n)) * speed, (mz / Math.max(1, n)) * speed)
      if (p.mode === 'idle' && !s.focusId) p.facing += wrap(Math.atan2(mx, mz) - p.facing) * 0.36
    }
    if (this.modern() && s.buffer === 'guard' && !input.guard && p.mode === 'guard') s.buffer = ''
    if (s.bufferTime > 0) s.bufferTime--
    else s.buffer = ''
    if (!s.buffer && s.bufferFrame !== undefined) {
      delete s.bufferExpires
      delete s.bufferAim
      delete s.bufferFrame
    }
  }
  private enemyTurn(e: Actor, mult: number) {
    const s = this.state,
      p = s.player
    if (e.hp <= 0 && (!this.localHits || e.stop <= 0)) {
      if (e.mode === 'yield') this.retireBrother(e)
      e.age++
      return
    }
    if (e.stop > 0) {
      if (e.freezeFrame !== s.frame) e.stop = Math.max(0, e.stop - DT)
      return
    }
    e.stride = 0
    this.recoil(e)
    e.cooldown = Math.max(0, e.cooldown - mult)
    const old = e.age
    e.age += mult
    const d = distance(p, e),
      angle = direction(e, p)
    if (e.kind === 'elder' || e.kind === 'swift') {
      this.brotherTurn(e, mult, angle, d)
      return
    }
    if (s.ruleset === '2.0' && d > 10.75 && s.stage < 3 && !(this.v10Combat && e.mode === 'cast')) return
    const gateCaster = this.v10Combat && s.stage === 1 && e.kind === 'sentinel' && e.tactic === 1
    if ((e.kind === 'caster' && e.mode !== 'stun') ||
        (gateCaster && (e.mode === 'cast' || (e.mode === 'idle' && e.cooldown <= 0 && d > 4.1 && d < 10.2)))) {
      e.facing += wrap(angle - e.facing) * 0.14
      if (e.mode === 'cast') {
        if (!e.swingHit && e.age >= 32) {
          e.swingHit = true
          const angles = gateCaster ? [0] : this.v10Combat ? [-0.075, 0.075] : [-0.16, 0, 0.16]
          const speed = this.v10Combat ? 0.118 : 0.105
          for (const offset of angles)
            s.orbs.push({
              id: ++s.serial,
              x: e.x,
              z: e.z,
              dx: Math.sin(e.facing + offset) * speed,
              dz: Math.cos(e.facing + offset) * speed,
              age: 0,
              owner: e.id
            })
          this.fx('orbCast', e, e.facing, 274, 1.6, 25)
        }
        if (e.age >= e.duration) {
          action(e, 'idle')
          e.cooldown = 100
        }
      } else if (e.cooldown <= 0 && d < 12) {
        action(e, 'cast', this.v10Combat ? 44 : 53)
        if (this.v10Combat) {
          this.fx('orbCast', e, angle, 274, 1, 32, e.id)
          if (s.token === e.id) s.token = ''
        }
      } else if (d > 8 || d < 3.6) {
        const k = d > 8 ? 0.043 : -0.032
        this.move(e, Math.sin(angle) * k, Math.cos(angle) * k)
      }
      return
    }
    if (e.kind === 'master' && s.bossPhase === 2) {
      s.bossCycle = Math.max(0, s.bossCycle - mult)
      if (e.mode === 'awaken') {
        e.facing += wrap(angle - e.facing) * 0.1
        if (e.age >= e.duration) this.aimRush(e)
        return
      }
      if (e.mode === 'rushAim') {
        if (e.age < e.duration - 7) e.facing += wrap(angle - e.facing) * 0.23
        if (e.age >= e.duration) {
          action(e, 'rush', 14)
          e.dx = Math.sin(e.facing)
          e.dz = Math.cos(e.facing)
          this.fx('thrust', e, e.facing, 24, 3.1, 19, e.id)
        }
        return
      }
      if (e.mode === 'rush') {
        this.move(e, e.dx * 0.265 * mult, e.dz * 0.265 * mult)
        const ax = p.x - e.x,
          az = p.z - e.z,
          along = ax * e.dx + az * e.dz
        if (!e.swingHit && s.roll && p.mode === 'dodge') {
          const x = s.roll.x - e.x, z = s.roll.z - e.z, forward = x * e.dx + z * e.dz
          if (forward > -.3 && forward < 1.75 && Math.abs(x * e.dz - z * e.dx) < .82) this.justDodge()
        }
        if (!e.swingHit && along > -0.3 && along < 1.75 && Math.abs(ax * e.dz - az * e.dx) < 0.82) {
          e.swingHit = true
          this.takeHit(e, 15, 31)
        }
        if (e.age >= e.duration) {
          if (s.bossRush < 3) this.aimRush(e)
          else {
            action(e, 'waveAim', 44)
            this.fx('waveTell', e, e.facing, 28, 3.6, 44, e.id)
            this.notice('破势剑波　·　踏隙越锋')
          }
        }
        return
      }
      if (e.mode === 'waveAim') {
        if (e.age >= e.duration) {
          action(e, 'wave', 48)
          s.swordWaves.push({ x: e.x, z: e.z, age: 0, hit: false })
          this.fx('swordWave', e, e.facing, 33, 10.5, 65, e.id)
        }
        return
      }
      if (e.mode === 'wave') {
        if (e.age >= e.duration) {
          s.bossCycle = 335
          s.bossRush = 0
          action(e, 'recover', 32)
        }
        return
      }
      if (e.mode === 'idle' && s.bossCycle <= 0 && d < 7) {
        s.bossRush = 0
        this.aimRush(e)
        return
      }
    }
    if (e.mode === 'stun') {
      if (e.age >= e.duration) {
        action(e, 'idle')
        e.cooldown = 24
      }
      return
    }
    if (e.mode === 'windup') {
      if (e.age < e.duration * 0.75) {
        const side = e.kind === 'master' ? s.ai.boss.dashInterceptSide : 'center'
        const predicted =
          side === 'center' || d < 1.4
            ? angle
            : direction(e, { x: p.x + (side === 'right' ? 0.53 : -0.53), z: p.z })
        e.facing += wrap(predicted - e.facing) * 0.1
      }
      if (e.feint && e.age < e.duration * 0.38 && p.mode === 'dodge') {
        const side = s.ai.boss.dashInterceptSide,
          offset = side === 'center' ? 0 : side === 'left' ? -0.8 : 0.8
        e.facing = direction(e, { x: p.x + offset, z: p.z + p.dz * 0.5 })
      }
      if (e.age >= e.duration) {
        action(e, 'strike', e.kind === 'master' ? 21 : 16)
        this.fx('enemySlash', e, e.facing, e.kind === 'master' ? 33 : 336, 1.8, 19, e.id)
      }
      return
    }
    if (e.mode === 'strike') {
      if (!e.swingHit && old < 5 && e.age >= 5) this.missedRoll(e, e.kind === 'master' ? 2.45 : 2.1)
      if (e.age < 10) {
        const slide = Math.max(
          0,
          Math.min(e.kind === 'master' ? 0.36 : 0.17, d - e.radius - p.radius - 0.035)
        )
        this.move(e, Math.sin(e.facing) * slide * mult, Math.cos(e.facing) * slide * mult)
      }
      if (
        !e.swingHit &&
        e.age >= 5 &&
        e.age <= 13 &&
        d < (e.kind === 'master' ? 2.45 : 2.1) &&
        Math.abs(wrap(angle - e.facing)) < 1.37
      ) {
        e.swingHit = true
        this.takeHit(
          e,
          e.kind === 'master' ? (s.ruleset === '1.0' ? 18 : 20) : e.kind === 'storm_brute' ? 16 : 11
        )
      }
      if (e.mode === 'strike' && e.age >= e.duration) {
        if (e.follow) {
          e.follow = false
          action(e, 'windup', e.kind === 'master' ? 18 : 20)
        } else {
          action(e, 'recover', e.kind === 'master' ? 29 : 40)
          e.feint = false
        }
      }
      return
    }
    if (e.mode === 'recover') {
      if (e.age >= e.duration) {
        action(e, 'idle')
        e.cooldown = e.kind === 'master' ? 12 : 70
        if (s.token === e.id) s.token = ''
      }
      return
    }
    e.facing += wrap(angle - e.facing) * (e.kind === 'shield_guard' ? 0.035 : 0.095) * mult
    const leader = s.token === e.id
    if (leader && d < (e.kind === 'master' ? 3.65 : 2.45) && e.cooldown <= 0) {
      e.feint = e.kind === 'master' && this.random() < s.ai.boss.feintParryRate
      if (e.feint) this.fx('feint', e, e.facing, 42, 1, 22, e.id)
      action(
        e,
        'windup',
        e.kind === 'master'
          ? (e.feint ? 53 : 36) / s.ai.boss.aggressionTempo
          : e.kind === 'storm_brute'
            ? 47
            : e.kind === 'shield_guard'
              ? 42
              : 32
      )
      if (e.kind === 'sentinel' && e.tactic === 2) e.duration = 46
      e.follow =
        (e.kind === 'sentinel' && e.tactic === 0) ||
        e.kind === 'claw' ||
        (e.kind === 'master' && e.hp < e.maxHp * 0.51)
      return
    }
    const side = e.id.endsWith('1') ? -1 : 1
    const wish = leader ? Math.max(0, Math.min(1, d - 1.5)) : Math.max(-0.7, Math.min(0.7, (d - 4.7) * 0.55))
    const orbit = leader ? 0 : side * 0.56,
      speed = (e.kind === 'master' ? 0.09 : e.kind === 'shield_guard' ? 0.04 : 0.064) * mult
    let vx = Math.sin(angle) * wish + Math.cos(angle) * orbit,
      vz = Math.cos(angle) * wish - Math.sin(angle) * orbit
    // Tangent steering around broken columns keeps chasing enemies on the navigable side.
    for (const col of s.ruleset === '2.0' ? colliders : pillars) {
      const cx = col.x - e.x,
        cz = col.z - e.z,
        gap = Math.hypot(cx, cz)
      if (gap < col.r + e.radius + 1.0 && cx * vx + cz * vz > 0) {
        const hand = Math.sign(cx * vz - cz * vx) || side
        vx += (-cz / gap) * hand * 0.92
        vz += (cx / gap) * hand * 0.92
      }
    }
    this.move(e, vx * speed, vz * speed)
    if (
      s.ruleset !== '2.0' &&
      !leader &&
      d > 3.4 &&
      Math.floor((s.stageTick + Number(e.id.slice(-1)) * 89) / 240) !==
        Math.floor((s.stageTick - 1 + Number(e.id.slice(-1)) * 89) / 240) &&
      old > 10
    ) {
      s.orbs.push({
        id: ++s.serial,
        x: e.x,
        z: e.z,
        dx: Math.sin(angle) * 0.072,
        dz: Math.cos(angle) * 0.072,
        age: 0,
        owner: e.id
      })
      this.fx('orbCast', e, angle, 270, 1, 27, e.id)
    }
  }
  private retireBrother(e: Actor) {
    const dx = e.dx - e.x,
      dz = e.dz - e.z,
      d = Math.hypot(dx, dz)
    if (d > 0.01) {
      const step = Math.min(0.11, d)
      this.move(e, (dx / d) * step, (dz / d) * step)
    }
    const student =
      this.state.chapterRevision === 3 && this.state.phase === 'bridgeYield'
        ? roadAt((e.dz || 0) + 5.8, -1.6)
        : this.state.player
    e.facing += wrap(direction(e, student) - e.facing) * 0.07
  }
  private brotherTurn(a: Actor, rate: number, angle: number, d: number) {
    const s = this.state,
      p = s.player,
      elder = a.kind === 'elder',
      moveAlong = (side: number, forward: number) => {
        this.move(
          a,
          (Math.sin(angle) * forward + Math.cos(angle) * side) * rate,
          (Math.cos(angle) * forward - Math.sin(angle) * side) * rate
        )
      }
    const closeTurn = (delay: number) => {
      action(a, 'recover', delay)
      if (s.token === a.id) s.token = ''
      if (s.brothers) s.brothers.lastLead = a.id
    }
    if (a.mode === 'stun' || a.mode === 'recover' || a.mode === 'guard') {
      if (a.mode === 'recover' && !elder && a.age < 13) moveAlong(0.02, -0.085)
      if (a.age >= a.duration) {
        action(a, 'idle')
        a.cooldown = elder ? 32 : 25
      }
      return
    }
    a.facing += wrap(angle - a.facing) * 0.22
    if (a.mode === 'cover') {
      if (a.age < 15) moveAlong(0, Math.min(0.29, Math.max(0, d - 1.28)))
      if (a.age >= 15 && !a.swingHit) {
        a.swingHit = true
        this.fx('enemySlash', a, a.facing, 43, 2.1, 20, a.id)
        if (d < 2.65 && p.mode !== 'dodge' && p.mode !== 'execute')
          p.recoil = { angle: direction(a, p), remaining: 1.1 }
      }
      if (a.age >= a.duration) closeTurn(25)
      return
    }
    if (a.mode === 'windup') {
      if (a.age >= a.duration) {
        action(a, 'strike', elder ? 27 : 36)
        a.burst = 0
      }
      return
    }
    if (a.mode === 'strike') {
      const times = elder ? [7] : [5, 15, 27],
        n = a.burst
      if (!elder && a.age < 27) moveAlong(0.014, Math.min(0.19, Math.max(0, d - 1.16)))
      if (elder && a.tactic === 2 && a.age < 7) {
        moveAlong(0, Math.min(0.16, Math.max(0, d - 1.24)))
        a.y = Math.sin((a.age / 7) * Math.PI) * 0.56
      }
      if (n < times.length && a.age >= times[n]) {
        this.missedRoll(a, elder ? 2.65 : 2.05)
        a.burst++
        a.y = 0
        this.fx(
          elder && a.tactic === 2 ? 'swordWave' : 'enemySlash',
          a,
          a.facing,
          elder ? 38 : 185,
          elder ? 2.25 : 1.75,
          20,
          a.id
        )
        if (!elder && a.tactic === 2 && n === 2) {
          moveAlong(0, -0.37)
          s.orbs.push({
            id: ++s.serial,
            owner: a.id,
            x: a.x,
            z: a.z,
            dx: Math.sin(a.facing) * 0.104,
            dz: Math.cos(a.facing) * 0.104,
            age: 0
          })
          this.fx('b2_taunt', a, 0, 180, 1, 36, a.id)
        }
        if (d < (elder ? 2.65 : 2.05) && Math.abs(wrap(angle - a.facing)) < 1.32)
          this.takeHit(a, elder ? 13 : 6, elder ? 27 : 11)
      }
      if (a.mode === 'strike' && a.age >= a.duration) closeTurn(elder ? 37 : 27)
      return
    }
    if (d > 12 && !s.brothers?.intro) return
    if (s.token === a.id && d < (elder ? 3.25 : 3.65) && a.cooldown <= 0) {
      a.tactic = ((a.tactic || 0) + 1) % 3
      if (elder && a.tactic === 0) {
        action(a, 'guard', 29)
        if (s.brothers) s.brothers.lastLead = a.id
        s.token = ''
        return
      }
      action(a, 'windup', elder ? 43 : 28)
    } else if (s.token === a.id)
      moveAlong(elder ? 0 : 0.021, Math.max(-0.03, Math.min(elder ? 0.071 : 0.099, (d - 1.65) * 0.09)))
    else moveAlong(elder ? 0.011 : 0.045, Math.max(-0.07, Math.min(0.067, (d - (elder ? 3.3 : 3.8)) * 0.065)))
  }
  private aimRush(e: Actor) {
    const s = this.state
    s.token = e.id
    s.bossRush++
    e.facing = direction(e, s.player)
    action(e, 'rushAim', s.bossRush === 1 ? 37 : 23)
    this.fx('rushTell', e, e.facing, 18, 4.4, e.duration, e.id)
  }
  private advanceOrb(o: Orb, mult: number) {
    const s = this.state, p = s.player, v10 = this.v10Combat
    o.x += o.dx * mult
    o.z += o.dz * mult
    o.age++
    if (v10 && o.owner === p.id) {
      const foe = s.enemies.find(e => e.hp > 0 && distance(e, o) < e.radius + 0.58)
      if (foe && s.phase === 'battle') {
        this.hurt(foe, 38, 46, p, true, 'deflect')
        this.fx('parry', foe, Math.atan2(o.dx, o.dz), 42, 1.65, 24, foe.id)
        return false
      }
      return o.age < 220
    }
    const gap = distance(p, o)
    if (v10 && (ordinary(p.mode) || p.mode === 'counter') && Math.abs(p.age - strikeBeat(p).impact) <= 3 &&
        gap < 2.75 && Math.abs(wrap(direction(p, o) - p.facing)) < 1.55) {
      this.fx('hit', o, p.facing, 198, 1.25, 18)
      s.energy = Math.min(100, s.energy + 10)
      return false
    }
    if (gap < (v10 ? p.radius + 0.68 : 0.58)) {
      const source = s.enemies.find(e => e.id === o.owner)
      if (v10 && s.phase === 'battle' && p.mode === 'guard') {
        if (p.parryWindow < 16) {
          const target = source && source.hp > 0 ? source : living(s).sort((a, b) => distance(o, a) - distance(o, b))[0]
          const angle = target ? direction(o, target) : Math.atan2(-o.dx, -o.dz)
          const speed = Math.hypot(o.dx, o.dz) * 1.85
          o.owner = p.id
          o.age = 0
          o.dx = Math.sin(angle) * speed
          o.dz = Math.cos(angle) * speed
          s.energy = Math.min(100, s.energy + 16)
          s.stats.parrySuccessCount++
          p.stop = Math.max(p.stop, 3 * DT)
          p.freezeFrame = s.frame
          this.fx('parry', o, p.facing, 45, 1.5, 22, p.id)
          this.highlight('parry', p)
          this.notice('剑反　·　破法')
          return true
        }
        if (Math.abs(wrap(direction(p, o) - p.facing)) < Math.PI / 2) {
          p.posture = Math.max(0, p.posture - 14)
          this.fx('block', o, p.facing, 205, 1, 18, p.id)
          return false
        }
      }
      if (source && s.phase === 'battle') this.takeHit(source, 7, 19, !v10)
      this.fx('orbCast', o, 0, 266, 0.65, 14)
      return false
    }
    return o.age < 220
  }
  private separate() {
    const s = this.state,
      actors = [s.player, ...living(s)]
    for (let i = 0; i < actors.length; i++)
      for (let j = i + 1; j < actors.length; j++) {
        const a = actors[i],
          b = actors[j],
          d = distance(a, b),
          over = a.radius + b.radius - d
        if (over <= 0) continue
        const nx = d > 0.0001 ? (b.x - a.x) / d : 1,
          nz = d > 0.0001 ? (b.z - a.z) / d : 0
        if (this.localHits && a.stop > 0 && b.stop > 0) continue
        const share = a.stop > 0 ? 0 : b.stop > 0 ? 1 : 0.5
        a.x -= nx * over * share
        a.z -= nz * over * share
        b.x += nx * over * (1 - share)
        b.z += nz * over * (1 - share)
        this.constrain(a)
        this.constrain(b)
      }
  }
  private tick(i: Input) {
    const s = this.state
    s.frame++
    s.sceneTick++
    if (i.command === 'start' && s.phase === 'title') {
      this.begin(1, false)
      return
    }
    if (i.command === 'retry' && s.phase === 'defeat') {
      this.begin(s.stage, s.stage === 3)
      return
    }
    if (i.command === 'trial' && s.phase === 'victory') {
      s.freeTrial = true
      if (s.ruleset === '2.0' && (s.chapterRevision ?? 0) >= 3 && s.souls.length < 2) {
        s.souls[0] ??= starterSoul()
        s.souls[1] ??= trialThunder()
      }
      this.begin(3, true)
      return
    }
    if (i.command === 'judge' && i.verdict && ['interlude', 'ending', 'victory'].includes(s.phase)) {
      s.lastVerdict = copy(i.verdict)
      s.ai = copy(i.verdict)
    }
    if (i.command === 'forge' && i.soul && s.phase === 'interlude') s.pendingSoul = copy(i.soul)
    if (i.command === 'continue' && s.phase === 'interlude' && s.pendingSoul && s.lastVerdict) {
      s.souls[s.stage - 1] = s.pendingSoul
      this.begin((s.stage + 1) as Stage, s.stage === 2 && s.ruleset !== '2.0', s.ruleset === '2.0')
      return
    }
    for (const e of s.effects) e.age++
    s.effects = s.effects.filter((e) => e.age < e.life)
    if (i.command === 'filmEnd' && this.modern()) {
      if (s.phase === 'bridgeIntro') s.sceneTick = 218
      else if (s.phase === 'draw') s.sceneTick = s.chapterRevision === 3 ? 804 : 913
      else if (s.phase === 'ending') s.sceneTick = s.chapterRevision === 3 ? 116 : 574
    }
    if (s.phase === 'bridgeIntro' || s.phase === 'bridgeYield') {
      if (s.phase === 'bridgeYield') {
        s.player.age++
        s.bullet = Math.max(0, s.bullet - 1)
        for (const d of s.drops) {
          d.age++
          if (d.age === 37)
            this.fx('lootLanded', { x: d.x + d.dx, z: d.z + d.dz }, 0, d.item === 'L01' ? 150 : 43, 1.3, 31)
          if (this.v9Combat && s.chapterRevision === 3 && s.sceneTick >= 118) d.flight = s.sceneTick - 118
        }
      }
      for (const e of s.enemies)
        if (e.mode === 'yield') {
          this.retireBrother(e)
          e.age++
        }
      if (s.phase === 'bridgeYield' && s.chapterRevision === 3 && s.sceneTick >= 150) {
        for (const d of s.drops) {
          if (d.item === 'L01') s.flasks++
          else s.gems++
          s.pickupSerial++
          if (this.v9Combat) this.fx('pickup', s.player, 0, d.item === 'L01' ? 150 : 43, 1, 18, '',
            { x: d.x + d.dx, z: d.z + d.dz })
        }
        s.drops = []
        s.history[1] = copy(s.stats)
        s.phase = 'interlude'
        s.sceneTick = 0
      } else if (s.sceneTick >= (s.phase === 'bridgeIntro' ? 218 : 244)) {
        s.phase = 'battle'
        s.sceneTick = 0
      }
      return
    }
    if (s.phase === 'draw') {
      const filmTick = s.sceneTick - (s.ruleset === '2.0' ? 775 : 0)
      const n = Math.max(0, Math.min(1, (filmTick - 52) / 65)),
        q = n * n * (3 - 2 * n)
      s.master.x = 0.15 * q
      s.master.z = -8.85 + 6.45 * q
      s.master.y = 0.633 * (1 - q) + Math.sin(q * Math.PI) * 2.04
      if (s.ruleset === '2.0') {
        s.master.x = centerX(-46) * (1 - q) + s.enemies[0].x * q
        s.master.z = -46 * (1 - q) + s.enemies[0].z * q
        s.master.y = (1 - q) * 2.48 + Math.sin(q * Math.PI) * 3.25
      }
      if (filmTick === 32)
        this.fx('staff', s.ruleset === '2.0' ? roadAt(-39.5, -1.4) : { x: -1.7, z: -1.6 }, 0, 44, 2.3, 40)
      if (filmTick === 81) this.fx('heavySlash', s.enemies[0], Math.PI, 36, 2.8, 32, 'master')
      if (filmTick >= 138) {
        s.phase = 'battle'
        s.sceneTick = 0
        s.master = s.enemies[0]
      }
      return
    }
    if (s.phase === 'ending') {
      const a = s.master,
        p = s.player,
        f = p.facing,
        k = Math.min(1, s.sceneTick / 25),
        approach = k * k * (3 - 2 * k)
      p.x = p.dx + (a.dx - Math.sin(f) * 1.43 - p.dx) * approach
      p.z = p.dz + (a.dz - Math.cos(f) * 1.43 - p.dz) * approach
      const retreat = Math.max(0, Math.min(1, (s.sceneTick - 64) / 47))
      a.x = a.dx + Math.sin(f) * retreat * 0.72
      a.z = a.dz + Math.cos(f) * retreat * 0.72
      s.gateOpen = Math.min(
        1,
        Math.max(0, s.ruleset === '2.0' ? (s.sceneTick - 133) / 170 : (s.sceneTick - 74) / 112)
      )
      if (s.chapterRevision === 3) {
        const travel = Math.max(0, Math.min(1, (s.sceneTick - 132) / 260))
        a.x = a.dx + (-10.65 - a.dx) * travel
        a.z = a.dz + (-35.7 - a.dz) * travel
        a.y = 0
        a.facing = Math.PI
        const fromX = a.dx - Math.sin(f) * 1.43,
          fromZ = a.dz - Math.cos(f) * 1.43
        if (travel > 0) {
          p.x = fromX + (-11.7 - fromX) * travel
          p.z = fromZ + (-52.7 - fromZ) * travel
          p.y = Math.max(0, (-p.z - 45) / 11) * 2.05
        }
        if (s.sceneTick === 134) this.fx('abyssGateOpen', a, 0, 32, 1, 35)
      }
      if (s.sceneTick >= (s.ruleset === '2.0' ? 574 : 198)) {
        s.phase = 'victory'
        s.sceneTick = 0
        if (s.ruleset === '2.0') this.fx('releaseSeal', roadAt(-40, -2.45), 0, 39, 3.15, 200, 'master')
      }
      return
    }
    if (s.phase !== 'battle') return
    s.stageTick++
    if (this.duel) {
      this.focus(i.focus)
      if (s.roll && s.frame > s.roll.until) delete s.roll
      const target = s.focusId && s.enemies.find((e) => e.id === s.focusId)
      if (target && (!this.localHits || s.player.stop <= 0) && movingModes.includes(s.player.mode))
        s.player.facing += wrap(direction(s.player, target) - s.player.facing) * 0.32
    }
    s.bullet = Math.max(0, s.bullet - 1)
    s.noticeTime = Math.max(0, s.noticeTime - 1)
    s.energy = Math.min(100, s.energy + 0.055)
    s.soulCooldowns = s.soulCooldowns.map((v) => Math.max(0, v - 1))
    s.arenaLimit =
      s.stage === 2 && s.ai.law.arenaShrinkLightning ? Math.max(5.45, 9.6 - s.stageTick * 0.0018) : 20
    this.constrain(s.player)
    if (!this.v10Combat) for (const e of s.enemies) e.parryWindow = Math.max(0, e.parryWindow - 1)
    if (this.modern() && s.stage === 3 && s.enemies[0]?.mode === 'awaken') {
      s.player.age++
      s.player.stop = Math.max(0, s.player.stop - DT)
    } else this.playerTurn(i)
    // Every new opening offers 58 subsequent input ticks, including the last tick of the window.
    if (this.v10Combat) for (const e of s.enemies) {
      if (e.parryWindow > 0 && e.executionOpenedFrame !== s.frame) e.parryWindow--
    }
    if (s.ruleset === '2.0') {
      for (const d of s.drops) {
        d.age++
        const land = { x: d.x + d.dx, z: d.z + d.dz }
        if (d.age === 37) this.fx('lootLanded', land, 0, d.item === 'L01' ? 150 : 43, 1.3, 31)
        if (d.age >= 52 && d.flight < 0 && distance(s.player, land) < 3.15) d.flight = 0
        if (d.flight >= 0 && ++d.flight === 32) {
          if (d.item === 'L01') s.flasks++
          else {
            s.gems++
            s.energy = Math.min(100, s.energy + 25)
          }
          s.pickupSerial++
          this.fx('pickup', s.player, 0, d.item === 'L01' ? 150 : 43, 1, 18, '', this.v9Combat ? land : undefined)
          this.notice(d.item === 'L01' ? '灵丹入囊　·　饮药 +1' : '赤金魂玉　·　刀势增强')
        }
      }
      s.drops = s.drops.filter((d) => d.flight < 32)
      if (s.brothers && !s.brothers.intro) {
        if (s.player.z < 12.6) {
          s.brothers.intro = true
          s.phase = 'bridgeIntro'
          s.sceneTick = 0
        }
        return
      }
      if (s.stage === 3 && !s.bossEntered) {
        if (s.player.z <= -23) {
          s.phase = 'draw'
          s.sceneTick = 0
          s.bossEntered = true
        }
        return
      }
    }
    if (s.phase !== 'battle') return
    if (!s.token) {
      const next = living(s)
        .filter((e) => e.kind !== 'caster' && e.mode === 'idle' && e.cooldown < 35)
        .sort(
          (a, b) =>
            Number(s.brothers?.lastLead === a.id) - Number(s.brothers?.lastLead === b.id) ||
            distance(a, s.player) - distance(b, s.player)
        )[0]
      if (next) s.token = next.id
    }
    const mult = s.bullet > 0 ? 0.35 : 1
    for (const e of s.enemies) {
      if (s.phase === 'battle') this.enemyTurn(e, (e.frostUntil ?? 0) > s.frame ? mult * 0.72 : mult)
    }
    s.orbs = s.orbs.filter(o => this.advanceOrb(o, mult))
    for (const e of s.effects)
      if (e.hits && e.type === 'wave_triple') {
        const co = Math.cos(e.angle), si = Math.sin(e.angle), u = e.age / e.life
        for (let i = 0; i < 3; i++) {
          const progress = (u - i * .18) / .64
          if (progress < 0 || progress >= 1) continue
          const front = 1 + progress * e.size
          for (const foe of s.enemies) {
            const dx = foe.x - e.x, dz = foe.z - e.z, bit = 1 << i
            if (foe.hp <= 0 || (e.hits[foe.id] & bit) || Math.abs(dx * co - dz * si) > 1.4 + progress ||
              Math.abs(dx * si + dz * co - front) > .65 + foe.radius) continue
            e.hits[foe.id] = (e.hits[foe.id] || 0) | bit
            if (this.hurt(foe, i === 2 ? 14 : 9, i === 2 ? 15 : 8, s.player, i === 2) && foe.mode !== 'cover')
              this.move(foe, si * (e.force || 0) * .12, co * (e.force || 0) * .12)
          }
        }
      } else if (e.hits && e.type === 'meteor_cleave' && e.age === 18) {
        for (const foe of s.enemies) if (distance(foe, e) <= e.size)
          this.hurt(foe, 35, 36, s.player, true)
        this.fx('earthStrike', e, e.angle, e.hue, 1, 10)
      } else if (this.duel && e.type === 'sword_judgment' && e.age === 38) {
        const strike = this.fx('earthStrike', e, e.angle, e.hue, 1, 10)
        if (this.v9Combat) strike.source = e.type
        for (const foe of s.enemies)
          if (foe.hp > 0 && foe.mode !== 'cover' && foe.mode !== 'awaken' && distance(foe, e) <= e.size)
            foe.recoil = { angle: direction(e, foe), remaining: foe.kind === 'master' ? .24 : .79 }
      } else if (this.duel && e.type === 'vortex_pull' && e.age > 0 && e.age <= 30) {
        for (const foe of s.enemies) {
          const d = distance(foe, e)
          if (foe.hp <= 0 || foe.mode === 'awaken' || foe.mode === 'cover' || d > e.size) continue
          if (e.age < 30) {
            if (d < 0.001) continue
            const pull = Math.min(d, 0.17) * (foe.kind === 'master' ? 0.27 : 1)
            this.move(foe, (e.x - foe.x) * pull / d, (e.z - foe.z) * pull / d)
          } else if (this.hurt(foe, 28, 32, s.player, true) && foe.hp > 0 && !(foe.kind === 'master' && s.bossPhase === 2))
            foe.recoil = { angle: direction(e, foe), remaining: foe.kind === 'master' ? 0.22 : 0.84 }
        }
      } else if (e.type === 'phantom_clone' && e.age === 28) {
        this.fx('recoil', e, e.angle, e.hue, e.size, 22)
        for (const foe of living(s))
          if (distance(foe, e) < e.size) {
            this.hurt(foe, 28, 25, s.player, true)
            const a = direction(e, foe)
            this.move(foe, Math.sin(a) * 0.85, Math.cos(a) * 0.85)
          }
      }
    if (s.stage === 3 && s.phase === 'battle') {
      const master = s.enemies[0]
      s.swordWaves = s.swordWaves.filter((w) => {
        const previous = 0.43 + w.age * 0.16
        w.age += mult
        const radius = 0.43 + w.age * 0.16,
          d = distance(w, s.player)
        if (!w.hit && s.roll && s.player.mode === 'dodge') {
          const origin = distance(w, s.roll)
          if (origin >= previous - .49 && origin <= radius + .49) this.justDodge()
        }
        if (!w.hit && d >= previous - 0.49 && d <= radius + 0.49) {
          w.hit = true
          this.takeHit(master, 23, 75)
        }
        return w.age < 64
      })
    }
    if (s.ruleset === '2.0' && s.stage === 2 && s.ai.law.arenaShrinkLightning) {
      for (const [idx, z] of [4, -6].entries()) {
        if ((s.stageTick + idx * 101) % 196 === 145 && Math.abs(s.player.z - z) < 0.72) {
          const source = s.enemies.find((e) => e.hp > 0)
          if (source) this.takeHit(source, 8, 12)
        }
      }
    }
    this.separate()
    if (s.stage === 3) s.master = s.enemies[0]
    s.stats.clearTimeSec = Math.round((s.stageTick / 60) * 100) / 100
    s.stats.hpRemainingPct = Math.round((s.player.hp / s.player.maxHp) * 100)
    if (!living(s).length && s.phase === 'battle') {
      if (s.wave < s.waveCount) {
        s.wave++
        s.token = ''
        s.orbs = []
        const primary: Kind = s.ai.law.primaryEnemy === 'storm_brute' ? 'storm_brute' : 'shield_guard'
        const kinds: Kind[] =
          s.stage === 1 ? ['claw', 'claw'] : [primary, primary === 'shield_guard' ? 'storm_brute' : 'claw']
        if (s.wave === 3) kinds.push(s.stage === 1 ? 'claw' : primary)
        s.enemies = kinds.map((kind, j) => {
          const a = actor(
            'shade-' + s.wave + '-' + j,
            kind,
            [-3.75, 3.3, -0.6][j],
            [-3.6, -1.0, 3.8][j],
            s.ruleset
          )
          if (s.stage === 1 && s.wave === 3 && j === 0) {
            a.maxHp += 63
            a.hp = a.maxHp
          }
          a.cooldown = 35 + j * 18
          this.fx('orbCast', a, 0, 266, 1.6, 43, a.id)
          return a
        })
        this.notice(s.wave === 2 ? '封印再动　·　第二阵' : '余烬醒转　·　终阵')
        return
      }
      if (s.brothers && !s.brothers.saluted) {
        action(s.player, 'idle')
        s.player.stride = 0
        s.player.stop = 0
        s.buffer = ''
        delete s.bufferAim
        delete s.bufferFrame
        delete s.bufferExpires
        s.inputQueue = []
        s.brothers.saluted = true
        s.phase = 'bridgeYield'
        if (s.chapterRevision === 3) {
          const z = Math.max(-8, Math.min(5, s.player.z))
          for (const brother of s.enemies) {
            const side = brother.kind === 'elder' ? -1 : 1
            const railZ = z - side * 0.4
            brother.dx = centerX(railZ) + side * (roadWidth(railZ) - 1.1)
            brother.dz = railZ
          }
        }
        s.sceneTick = 0
        s.bullet = 40
        s.orbs = []
        const gift = roadAt(Math.min(3, Math.max(-9, s.player.z - 0.9)))
        for (const [i, item] of (['L02', 'L01'] as const).entries())
          s.drops.push({ id: ++s.serial, item, ...gift, dx: i ? 0.42 : -0.42, dz: 0, age: 21, flight: -1 })
        s.brothers.rewards = true
        return
      }
      if (s.ruleset === '2.0' && s.stage < 3 && s.player.z > seals[s.stage] + 1.9) return
      s.history[s.stage - 1] = copy(s.stats)
      s.phase = s.stage === 3 ? 'ending' : 'interlude'
      s.sceneTick = 0
      s.orbs = []
      if (s.stage === 3) {
        s.player.facing = direction(s.player, s.master)
        s.master.facing = direction(s.master, s.player)
        s.player.dx = s.player.x
        s.player.dz = s.player.z
        s.master.dx = s.master.x
        s.master.dz = s.master.z
        this.fx('execute', s.player, s.player.facing, 42, 2, 30)
      }
    }
  }
}
