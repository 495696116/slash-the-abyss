import { blankStats, localJudge } from '../shared/rules.mjs'
import { constrain, pillars, playerRadius, type Point } from './arena'
import {
  copy,
  direction,
  distance,
  wrap,
  type Actor,
  type Effect,
  type Input,
  type Kind,
  type Mode,
  type Replay,
  type Soul,
  type Stage,
  type World
} from './types'

const DT = 1 / 60
const health: Record<Kind, number> = {
  student: 120,
  claw: 188,
  shield_guard: 311,
  storm_brute: 308,
  master: 2470
}
const originalHealth: Record<Kind, number> = {
  student: 120,
  claw: 58,
  shield_guard: 82,
  storm_brute: 100,
  master: 360
}
function actor(id: string, kind: Kind, x: number, z: number, ruleset: World['ruleset'] = '1.1'): Actor {
  const hp = (ruleset === '1.0' ? originalHealth : health)[kind],
    posture = kind === 'master' ? 90 : kind === 'student' ? 100 : 65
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
function fresh(seed: number, stage: Stage, phase: World['phase']): World {
  const master = actor('master', 'master', 0, -8.85)
  master.y = 0.633
  return {
    ruleset: '1.1',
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
    player: actor('student', 'student', 0, 3.6),
    enemies: [],
    master,
    stats: blankStats(),
    history: [],
    ai: localJudge({}),
    lastVerdict: null,
    pendingSoul: null,
    souls: [],
    effects: [],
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
    this.state = fresh(seed, stage, opts.initialState?.phase ?? 'battle')
    this.state.ai.mind = { concern: 85, approval: 12, memory: [], flaw: 'untested' }
    this.state.ruleset = opts.initialState?.ruleset ?? '1.1'
    this.begin(stage, false)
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
      initialState: { ...bundle.initialState, ruleset: bundle.initialState.ruleset ?? '1.0' }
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
    return i.light || i.heavy || i.dodge || i.q || i.e || i.command
  }
  private random() {
    const s = this.state
    s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0
    return s.rng / 4294967296
  }
  private begin(stage: Stage, cinematic: boolean) {
    const s = this.state
    s.stage = stage
    s.phase = cinematic ? 'draw' : 'battle'
    s.stageTick = 0
    s.sceneTick = 0
    s.stats = blankStats()
    s.player = actor('student', 'student', 0, stage === 3 ? 2.8 : 3.5, s.ruleset)
    s.master = actor('master', 'master', 0, -8.85, s.ruleset)
    s.master.y = 0.633
    s.wave = 1
    s.waveCount = stage === 3 ? 1 : s.ruleset === '1.0' ? 2 : 3
    s.bossPhase = 1
    s.bossRush = 0
    s.bossCycle = 0
    s.swordWaves = []
    s.enemies = []
    s.effects = []
    s.orbs = []
    s.token = ''
    s.bullet = 0
    s.energy = 85
    s.soulCooldowns = [0, 0]
    s.buffer = ''
    s.bufferTime = 0
    s.guardHeld = false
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
      e.cooldown = 15 + 12 * i
      return e
    })
    if (stage === 3 && !cinematic) s.master = s.enemies[0]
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
  }
  private notice(message: string) {
    this.state.notice = message
    this.state.noticeTime = 75
  }
  private move(a: Actor, dx: number, dz: number) {
    const s = this.state,
      oldX = a.x,
      oldZ = a.z
    a.x += dx
    a.z += dz
    constrain(a, a.radius, s.arenaLimit)
    const d = Math.hypot(a.x - oldX, a.z - oldZ)
    a.walk += d
    a.stride = Math.max(a.stride, d)
    if (Math.floor(a.walk / 0.98) !== Math.floor((a.walk - d) / 0.98))
      this.fx('ripple', a, a.facing, a.kind === 'student' ? 204 : 43, 0.75, 32, a.id)
  }
  private target(i: Input, range = 24) {
    const s = this.state,
      p = s.player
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
    ignoreShield = false
  ) {
    const s = this.state,
      p = s.player
    if (e.hp <= 0 || e.mode === 'awaken') return false
    const back = Math.abs(wrap(direction(e, attacker) - e.facing)) > Math.PI * 0.56
    if (e.kind === 'shield_guard' && !back && e.mode !== 'stun' && e.parryWindow <= 0 && !ignoreShield) {
      this.fx('shield', e, e.facing, 261, 1.3, 24)
      this.notice('正面封锁　·　弹反或绕背')
      attacker.stop = 0.065
      return false
    }
    if (e.kind === 'master' && e.feint && e.mode === 'windup' && !heavy && e.age < e.duration * 0.68) {
      this.fx('parry', e, e.facing, 43, 1.6, 29)
      this.notice('师父识破起手')
      action(e, 'strike', 17)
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
    e.hp = Math.max(0, e.hp - damage * (back ? 1.18 : 1))
    e.posture = Math.max(0, e.posture - posture)
    e.stop = attacker.stop = heavy ? 0.115 : 0.065
    s.stats.landedCount++
    if (back) s.stats.backHits++
    s.stats.backstabRatio = s.stats.backHits / s.stats.landedCount
    s.energy = Math.min(100, s.energy + (heavy ? 9 : 5))
    this.fx(
      'hit',
      { x: (e.x * 2 + p.x) / 3, z: (e.z * 2 + p.z) / 3 },
      attacker.facing + (p.combo % 2 ? 1.03 : -1.03),
      heavy ? 36 : 47,
      heavy ? 1.4 : 1,
      26,
      e.id
    )
    if (s.ruleset === '1.1' && e.kind === 'master' && s.bossPhase === 1 && e.hp <= e.maxHp * 0.5) {
      s.bossPhase = 2
      s.bossRush = 0
      s.token = e.id
      s.bullet = 0
      e.hp = e.maxHp * 0.5
      e.posture = e.maxPosture
      e.parryWindow = 0
      e.stop = 0
      e.follow = e.feint = false
      action(e, 'awaken', 83)
      this.fx('ignition', e, e.facing, 24, 4.6, 84, e.id)
      this.notice('断刃二式　·　赤金焚脉')
      return true
    }
    if (e.hp <= 0) {
      action(e, 'dead', 1000)
      if (s.token === e.id) s.token = ''
      this.fx('vanish', e, 0, e.kind === 'master' ? 42 : 339, 1.3, 38)
      return true
    }
    if (
      !['rushAim', 'rush', 'waveAim', 'wave'].includes(e.mode) &&
      (e.posture <= 0 || (heavy && e.kind !== 'master' && e.kind !== 'storm_brute'))
    ) {
      action(e, 'stun', e.posture <= 0 ? 62 : 27)
      e.cooldown = 36
      if (e.posture <= 0) e.posture = e.maxPosture * 0.65
      if (s.token === e.id) s.token = ''
    }
    return true
  }
  private takeHit(e: Actor, damage: number, guardDamage = 19) {
    const s = this.state,
      p = s.player
    if (p.mode === 'execute') return
    if (p.mode === 'dodge' && p.age <= 15) {
      if (p.age <= 9 && p.burst === 0) {
        p.burst = 1
        s.bullet = 21
        s.energy = Math.min(100, s.energy + 16)
        this.fx('perfectDodge', p, p.facing, 200, 1.45, 25)
        this.notice('踏隙　·　极限闪避')
      }
      return
    }
    if (p.mode === 'guard') {
      if (p.age <= 0.24 * 60 && p.parryWindow === 0) {
        s.stats.parrySuccessCount++
        p.parryWindow = 1
        p.stop = e.stop = 0.115
        if (!['rush', 'wave', 'waveAim'].includes(e.mode)) action(e, 'stun', 75)
        e.parryWindow = 51
        e.feint = false
        s.token = ''
        s.energy = Math.min(100, s.energy + 18)
        this.fx('parry', p, direction(p, e), 46, 2, 34, e.id)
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
    if (p.mode === 'light' || p.mode === 'heavy') s.stats.greedyHitTaken++
    p.hp = Math.max(0, p.hp - damage)
    this.fx('wound', p, direction(e, p), 354, 1.1, 26)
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
    if (!soul || s.soulCooldowns[slot] > 0 || s.energy < (manual ? 18 : 10)) return
    s.energy -= manual ? 18 : 10
    s.soulCooldowns[slot] = s.ruleset === '1.0' ? (manual ? 100 : 128) : manual ? 265 : 225
    const origin = { x: p.x, z: p.z },
      foes = living(s),
      front = this.target({})
    if (front) p.facing = direction(p, front)
    this.fx(soul.shape, origin, p.facing, soul.hue, soul.radius, 43, p.id)
    this.notice(soul.name)
    if (soul.shape === 'phantom_clone') {
      const shadow = s.effects.at(-1)!
      shadow.life = 42
    }
    let chain: Point = origin
    const ordered = foes.sort((a, b) => distance(p, a) - distance(p, b))
    for (const e of ordered) {
      const d = distance(soul.shape === 'thunder_chain' ? chain : p, e)
      if (d > soul.radius) continue
      const theta = direction(p, e),
        angle = Math.abs(wrap(theta - p.facing))
      if (soul.shape === 'wave_triple' && angle > 0.95 && d > 1.4) continue
      if (soul.shape === 'thunder_chain') {
        this.fx('arc', chain, theta, soul.hue, 1, 24, p.id, e)
        chain = e
      }
      if (soul.shape === 'phantom_clone') continue
      const force = soul.knockback - soul.pull
      if (!this.hurt(e, soul.shape === 'meteor_cleave' ? 35 : 24, 30, p, true)) continue
      const weight = e.kind === 'master' && s.ruleset === '1.1' ? 0.18 : 0.55
      this.move(e, Math.sin(theta) * force * weight, Math.cos(theta) * force * weight)
      if (soul.shape === 'frost_nova' && e.hp > 0 && (e.kind !== 'master' || s.ruleset === '1.0'))
        action(e, 'stun', 51)
    }
  }
  private playerTurn(input: Input) {
    const s = this.state,
      p = s.player
    const mx = Number.isFinite(input.x) ? Math.max(-1, Math.min(1, input.x!)) : 0,
      mz = Number.isFinite(input.z) ? Math.max(-1, Math.min(1, input.z!)) : 0
    const n = Math.hypot(mx, mz)
    if (input.dodge) {
      s.buffer = 'dodge'
      s.bufferTime = 14
    } else if (input.q || input.e) {
      s.buffer = input.q ? 'q' : 'e'
      s.bufferTime = 15
    } else if (input.heavy || input.light) {
      s.buffer = input.heavy ? 'heavy' : 'light'
      s.bufferTime = 16
    } else if (input.guard && !s.guardHeld && !s.buffer) {
      s.buffer = 'guard'
      s.bufferTime = 12
    }
    s.guardHeld = !!input.guard
    if (p.stop > 0) {
      p.stop = Math.max(0, p.stop - DT)
      return
    }
    p.age++
    p.cooldown = Math.max(0, p.cooldown - 1)
    p.chain = Math.max(0, p.chain - 1)
    p.posture = Math.min(p.maxPosture, p.posture + (p.mode === 'guard' ? 0.05 : 0.17))
    p.stride = 0
    if (p.mode !== 'guard') p.parryWindow = 0
    if (p.mode === 'guard' && !input.guard) action(p, 'idle')
    if (p.duration && p.age >= p.duration) action(p, 'idle')
    if (s.buffer === 'dodge' && p.cooldown <= 0 && p.mode !== 'execute') {
      const angle = n > 0.1 ? Math.atan2(mx, mz) : p.facing + Math.PI
      p.dx = Math.sin(angle)
      p.dz = Math.cos(angle)
      p.burst = 0
      p.cooldown = 30
      action(p, 'dodge', 22)
      s.stats.dodgeCount++
      if (p.dx < -0.18) s.stats.dodgeLeft++
      if (p.dx > 0.18) s.stats.dodgeRight++
      this.fx('dodge', p, angle, 205, 1, 20)
      s.buffer = ''
      this.trigger('on_dodge')
    }
    if (s.buffer === 'q' || s.buffer === 'e') {
      this.cast(s.buffer === 'q' ? 0 : 1, true)
      s.buffer = ''
    }
    const available = movingModes.includes(p.mode)
    if (input.guard && available && p.mode !== 'guard') {
      action(p, 'guard')
      s.stats.parryAttemptCount++
      s.buffer = ''
      const t = this.target(input)
      if (t) p.facing = direction(p, t)
    } else if (
      (s.buffer === 'light' || s.buffer === 'heavy') &&
      (available || (p.mode === 'light' && p.age >= p.duration - 6))
    ) {
      const target = this.target(input)
      const marked =
        s.buffer === 'light' ? living(s).find((e) => e.parryWindow > 0 && distance(p, e) < 6) : null
      if (marked) {
        p.facing = direction(p, marked)
        const gap = distance(p, marked) - p.radius - marked.radius - 0.12
        this.move(p, Math.sin(p.facing) * gap, Math.cos(p.facing) * gap)
        action(p, 'execute', 35)
        this.fx('execute', p, p.facing, 43, 2.4, 39)
        s.bullet = 28
        marked.parryWindow = 0
        this.hurt(marked, 63, 80, p, true, true)
        if (marked.mode !== 'awaken') this.notice('一闪　·　断金')
        s.stats.lightAttackCount++
      } else {
        const heavy = s.buffer === 'heavy'
        if (target) p.facing = direction(p, target)
        p.combo = heavy ? 0 : p.chain > 0 ? (p.combo % 3) + 1 : 1
        p.chain = 63
        action(p, heavy ? 'heavy' : 'light', heavy ? 53 : [0, 27, 29, 35][p.combo])
        if (heavy) s.stats.heavyAttackCount++
        else s.stats.lightAttackCount++
      }
      s.buffer = ''
    }
    if (p.mode === 'light' || p.mode === 'heavy') {
      const heavy = p.mode === 'heavy',
        hit = heavy ? 25 : 9 + (p.combo === 3 ? 2 : 0)
      if (p.age <= hit + 2) {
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
        this.fx(
          heavy ? 'heavySlash' : 'slash',
          p,
          p.facing,
          heavy ? 37 : p.combo === 3 ? 351 : 202,
          heavy ? 2.4 : 1.9,
          heavy ? 25 : 17,
          p.id
        )
        for (const e of living(s)) {
          if (
            distance(p, e) <= (heavy ? 2.7 : 2.18) &&
            Math.abs(wrap(direction(p, e) - p.facing)) < (heavy ? 2.05 : 1.65)
          )
            this.hurt(e, heavy ? 34 : p.combo === 3 ? 24 : 15, heavy ? 46 : 12, p, heavy)
        }
        s.orbs = s.orbs.filter((o) => {
          if (distance(p, o) < 2.65) {
            this.fx('hit', o, p.facing, 198, 1, 18)
            s.energy = Math.min(100, s.energy + 8)
            return false
          }
          return true
        })
        if (!heavy && p.combo === 3) this.trigger('combo_finisher')
      }
    } else if (p.mode === 'dodge') {
      const speed = p.age < 10 ? 0.257 : 0.103
      this.move(p, p.dx * speed, p.dz * speed)
    } else if (movingModes.includes(p.mode) && n > 0.05) {
      const speed = p.mode === 'guard' ? 0.044 : 0.094
      this.move(p, (mx / Math.max(1, n)) * speed, (mz / Math.max(1, n)) * speed)
      if (p.mode === 'idle') p.facing += wrap(Math.atan2(mx, mz) - p.facing) * 0.36
    }
    if (s.bufferTime > 0) s.bufferTime--
    else s.buffer = ''
  }
  private enemyTurn(e: Actor, mult: number) {
    const s = this.state,
      p = s.player
    if (e.hp <= 0) {
      e.age++
      return
    }
    if (e.stop > 0) {
      e.stop = Math.max(0, e.stop - DT)
      return
    }
    e.stride = 0
    e.cooldown = Math.max(0, e.cooldown - mult)
    const old = e.age
    e.age += mult
    const d = distance(p, e),
      angle = direction(e, p)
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
      e.follow = e.kind === 'claw' || (e.kind === 'master' && e.hp < e.maxHp * 0.51)
      return
    }
    const side = e.id.endsWith('1') ? -1 : 1
    const wish = leader
      ? Math.max(0, Math.min(1, d - 1.5))
      : Math.max(-0.7, Math.min(0.7, (d - 4.7) * 0.55))
    const orbit = leader ? 0 : side * 0.56,
      speed = (e.kind === 'master' ? 0.09 : e.kind === 'shield_guard' ? 0.04 : 0.064) * mult
    let vx = Math.sin(angle) * wish + Math.cos(angle) * orbit,
      vz = Math.cos(angle) * wish - Math.sin(angle) * orbit
    // Tangent steering around broken columns keeps chasing enemies on the navigable side.
    for (const col of pillars) {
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
  private aimRush(e: Actor) {
    const s = this.state
    s.token = e.id
    s.bossRush++
    e.facing = direction(e, s.player)
    action(e, 'rushAim', s.bossRush === 1 ? 37 : 23)
    this.fx('rushTell', e, e.facing, 18, 4.4, e.duration, e.id)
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
        const share = a.stop > 0 ? 0 : b.stop > 0 ? 1 : 0.5
        a.x -= nx * over * share
        a.z -= nz * over * share
        b.x += nx * over * (1 - share)
        b.z += nz * over * (1 - share)
        constrain(a, a.radius, s.arenaLimit)
        constrain(b, b.radius, s.arenaLimit)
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
      this.begin((s.stage + 1) as Stage, s.stage === 2)
      return
    }
    for (const e of s.effects) e.age++
    s.effects = s.effects.filter((e) => e.age < e.life)
    if (s.phase === 'draw') {
      const n = Math.max(0, Math.min(1, (s.sceneTick - 52) / 65)),
        q = n * n * (3 - 2 * n)
      s.master.x = 0.15 * q
      s.master.z = -8.85 + 6.45 * q
      s.master.y = 0.633 * (1 - q) + Math.sin(q * Math.PI) * 2.04
      if (s.sceneTick === 32) this.fx('staff', { x: -1.7, z: -1.6 }, 0, 44, 2.3, 40)
      if (s.sceneTick === 81) this.fx('heavySlash', s.enemies[0], Math.PI, 36, 2.8, 32, 'master')
      if (s.sceneTick >= 138) {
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
      s.gateOpen = Math.min(1, Math.max(0, (s.sceneTick - 74) / 112))
      if (s.sceneTick >= 198) {
        s.phase = 'victory'
        s.sceneTick = 0
      }
      return
    }
    if (s.phase !== 'battle') return
    s.stageTick++
    s.bullet = Math.max(0, s.bullet - 1)
    s.noticeTime = Math.max(0, s.noticeTime - 1)
    s.energy = Math.min(100, s.energy + 0.055)
    s.soulCooldowns = s.soulCooldowns.map((v) => Math.max(0, v - 1))
    s.arenaLimit =
      s.stage === 2 && s.ai.law.arenaShrinkLightning ? Math.max(5.45, 9.6 - s.stageTick * 0.0018) : 20
    constrain(s.player, s.player.radius, s.arenaLimit)
    for (const e of s.enemies) e.parryWindow = Math.max(0, e.parryWindow - 1)
    this.playerTurn(i)
    if (s.phase !== 'battle') return
    if (!s.token) {
      const next = living(s)
        .filter((e) => e.mode === 'idle' && e.cooldown < 35)
        .sort((a, b) => distance(a, s.player) - distance(b, s.player))[0]
      if (next) s.token = next.id
    }
    const mult = s.bullet > 0 ? 0.35 : 1
    for (const e of s.enemies) {
      if (s.phase === 'battle') this.enemyTurn(e, mult)
    }
    s.orbs = s.orbs.filter((o) => {
      o.x += o.dx * mult
      o.z += o.dz * mult
      o.age++
      if (distance(o, s.player) < 0.58) {
        const source = s.enemies.find((e) => e.id === o.owner)
        if (source && s.phase === 'battle') this.takeHit(source, 7)
        this.fx('orbCast', o, 0, 266, 0.65, 14)
        return false
      }
      return o.age < 220
    })
    for (const e of s.effects)
      if (e.type === 'phantom_clone' && e.age === 28) {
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
        if (!w.hit && d >= previous - 0.49 && d <= radius + 0.49) {
          w.hit = true
          this.takeHit(master, 23, 75)
        }
        return w.age < 64
      })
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
          s.stage === 1
            ? ['claw', 'claw']
            : [primary, primary === 'shield_guard' ? 'storm_brute' : 'claw']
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
