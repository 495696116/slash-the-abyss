import * as T from 'three'
import { strikeBeat } from './beats'
import { fitHeroGuards, HeroDashPose, HeroFooting, HeroGuardLimits } from './hero-motion'
import type { Actor, Mode } from './types'

export type FigurePose = Actor & { farewell?: true }

const V = new T.Vector3()
type RootMotion = 'relativeHeight' | 'strike' | 'stance' | 'inplace'
export function inPlaceClip(clip: T.AnimationClip, rig: T.Object3D, motion: RootMotion = 'relativeHeight') {
  const clean = clip.clone()
  rig.updateWorldMatrix(true, true)
  const inverse = new T.Matrix4().copy(rig.matrixWorld).invert()
  clean.tracks = clean.tracks.filter((track) => {
    const binding = T.PropertyBinding.parseTrackName(track.name)
    const name = binding.objectIndex || binding.nodeName
    if (!name) return false
    const node = rig.getObjectByName(name)
    if (!node) return false
    if (
      binding.propertyName !== 'position' ||
      !(
        /hips|pelvis|root|armature/i.test(name) ||
        (node instanceof T.Bone && !(node.parent instanceof T.Bone))
      )
    )
      return true
    if (motion === 'inplace') return true
    const basis = new T.Matrix4().multiplyMatrices(inverse, node.parent?.matrixWorld || new T.Matrix4()),
      back = basis.clone().invert()
    const rest = node.position.clone().applyMatrix4(basis),
      first = new T.Vector3().fromArray(track.values).applyMatrix4(basis)
    for (let i = 0; i < track.values.length; i += 3) {
      V.fromArray(track.values, i).applyMatrix4(basis)
      V.set(rest.x + (motion === 'stance' ? V.x - first.x : 0), motion === 'relativeHeight' ? rest.y + V.y - first.y : V.y,
        rest.z + (motion === 'stance' ? V.z - first.z : 0))
        .applyMatrix4(back)
        .toArray(track.values, i)
    }
    return true
  })
  return clean
}

function fitStudentParry(clip: T.AnimationClip) {
  // Fold C01's upper arm back and bring the forearm across the chest.
  // Counter-rotate the child tracks so the recorded wrist roll survives.
  const upper = new T.Quaternion().setFromAxisAngle(new T.Vector3(-.993, 0, -.123).normalize(), .63)
  const fore = new T.Quaternion().setFromAxisAngle(new T.Vector3(.676, 0, .737).normalize(), .248)
  const freeArm = new T.Quaternion().setFromAxisAngle(new T.Vector3(-.793, .09, .605).normalize(), 1.1)
  const identity = new T.Quaternion(), sample = new T.Quaternion()
  const offsets = new Map([
    ['RightArm.quaternion', [identity, upper]],
    ['RightForeArm.quaternion', [upper.clone().invert(), fore]],
    ['RightHand.quaternion', [fore.clone().invert(), identity]],
    ['LeftArm.quaternion', [identity, freeArm]]
  ])
  for (const track of clip.tracks) {
    const turns = offsets.get(track.name)
    if (!turns) continue
    for (let i = 0; i < track.values.length; i += 4) {
      sample.fromArray(track.values, i).premultiply(turns[0]).multiply(turns[1]).normalize().toArray(track.values, i)
    }
  }
}

// Normalized source samples where W01's bevel leads the tip's travel at the
// gameplay impact tick. The shorter counter uses the same clip as slash_left.
const studentContact: Record<string, number> = {
  slash_right: .402, slash_left: .428, combo_triple: .382, sword_judgment: .226, counter: .396
}

const roles: Record<string, RegExp> = {
  idle: /sword.*idle|combat.*stance|combat.*idle|idle.*sword|^idle|stance/,
  walk: /walk/,
  run: /running|^run/,
  right: /right.*slash|slash.*right|right.*attack|slash_?0?1|attack_?0?1|sword.*slash$/,
  left: /left.*slash|slash.*left|left.*attack|slash_?0?2|attack_?0?2/,
  triple: /triple|combo|chain/,
  heavy: /heavy|charged|power.*attack|overhead/,
  judgment: /judgment|judgement|execution|finisher|special.*slash/,
  guard: /parry|block|guard|defend/,
  roll: /roll|dodge|evad/,
  leap: /jump|leap/,
  quake: /ground|slam|shock|stomp/,
  cast: /cast|magic|spell|range/,
  shield: /shield|block|guard/,
  hurt: /hit|hurt|damage|impact|stagger/,
  dead: /death|dead|dying/,
  rush: /thrust|stab|dash|lunge/,
  attack: /slash|attack|strike|claw|punch|swing/
}

const radians = T.MathUtils.degToRad
const smooth = T.MathUtils.smoothstep
const wrapPhase = (x: number) => x - Math.floor(x)
const drawModes = new Set<Mode>(['light', 'heavy', 'guard', 'counter', 'execute', 'cast'])
const cuts = new Set<Mode>(['light', 'heavy', 'counter', 'execute'])
const nativeGaits = new Set(['sheathed_idle', 'sheathed_idle_alt', 'idle', 'casual_walk', 'walk', 'run',
  'sprint_lean', 'sprint_charge', 'sprint_fast', 'combat_walk'])

export function strikeSample(phase: number, contact: number, impact: number) {
  if (phase === contact) return impact
  // Equal physical slope on both sides of contact, even for a six-tick counter.
  const speed = Math.min(2.073 * impact / contact, 2.15 * (1 - impact) / (1 - contact))
  if (phase < contact) {
    const u = Math.max(0, phase) / contact
    return impact * (.26 * u + .74 * u ** ((speed * contact / impact - .26) / .74))
  }
  const v = (Math.min(1, phase) - contact) / (1 - contact)
  return impact + (1 - impact) * (1 - (1 - v) ** (speed * (1 - contact) / (1 - impact)))
}

export class HeroBladeState {
  sheathed = true
  smoothStride = 0
  combatLinger = 0
  resheathePhase = -1 // elapsed seconds, grip crosses the shoulder at .12
  drawAge = Infinity
  private running = 0
  private lastFacing?: number
  private yawRate = 0
  bankRoll = 0
  lookYaw = 0
  weights = { idle: 1, walk: 0, run: 0 }

  advance(a: Actor, dt: number, forceBack: boolean, guardHeld: boolean) {
    const moving = a.mode === 'idle'
    const stride = moving ? Math.max(0, a.stride) : 0
    const previousStride = this.smoothStride
    const halfLife = stride > this.smoothStride ? .052 : .082
    this.smoothStride = forceBack ? stride : this.smoothStride + (stride - this.smoothStride) * (1 - .5 ** (dt / halfLife))
    const u = Math.min(1, this.smoothStride / .094)
    this.weights.idle = 1 - smooth(u, 0, .38)
    this.weights.run = forceBack ? 0 : smooth(u, .38, 1)
    this.weights.walk = 1 - this.weights.idle - this.weights.run
    const turn = this.lastFacing === undefined ? 0 : a.facing - this.lastFacing
    this.lastFacing = a.facing
    const rate = dt > 0 && moving ? Math.atan2(Math.sin(turn), Math.cos(turn)) / dt : 0
    const follow = 1 - .5 ** (dt / .075)
    this.yawRate = forceBack ? 0 : this.yawRate + (rate - this.yawRate) * follow
    this.bankRoll = T.MathUtils.clamp(-this.yawRate * .022 * u, -radians(6.8), radians(6.8))
    this.lookYaw = T.MathUtils.clamp(this.yawRate * .035 * u, -radians(8), radians(8))

    if (forceBack) {
      this.sheathed = true
      this.drawAge = Infinity
      this.resheathePhase = -1
      this.combatLinger = this.running = 0
      return
    }
    this.drawAge += dt
    if (drawModes.has(a.mode)) {
      if (this.sheathed) this.drawAge = 0
      this.sheathed = false
      this.resheathePhase = -1
      this.combatLinger = this.running = 0
      return
    }
    if (this.resheathePhase >= 0 && (!moving || guardHeld)) {
      this.resheathePhase = -1
      this.combatLinger = this.running = 0
    } else if (this.resheathePhase >= 0) {
      this.resheathePhase += dt
    } else if (!this.sheathed) {
      if (!moving || guardHeld) this.combatLinger = this.running = 0
      else {
        this.combatLinger += dt
        if (this.smoothStride > .068) {
          const below = previousStride < .068 ? halfLife * Math.log2((stride - previousStride) / (stride - .068)) : 0
          this.running += Math.max(0, dt - below)
        } else this.running = 0
        const over = Math.max(this.combatLinger - 2.2, this.running - .32)
        if (over >= -1e-9) this.resheathePhase = Math.max(0, over)
      }
    }
    if (this.resheathePhase >= .12 - 1e-9) this.sheathed = true
    if (this.resheathePhase >= .24 - 1e-9) {
      this.resheathePhase = -1
      this.combatLinger = this.running = 0
    }
  }

  get shoulderReach() {
    if (this.resheathePhase >= 0) {
      const t = Math.min(1, this.resheathePhase / .118), edge = .065
      const rise = t < edge ? t * t / (2 * edge * (1 - edge)) : t > 1 - edge
        ? 1 - (1 - t) ** 2 / (2 * edge * (1 - edge)) : (t - edge / 2) / (1 - edge)
      return rise * (1 - smooth(this.resheathePhase, .12, .24))
    }
    return .76 * smooth(this.drawAge, 0, .046) * (1 - smooth(this.drawAge, .046, .14))
  }
}

const identity = new T.Quaternion()
function shortest(q: T.Quaternion) {
  q.normalize()
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w)
  return q
}
function rotationVector(q: T.Quaternion, v: T.Vector3) {
  shortest(q)
  const sin = Math.hypot(q.x, q.y, q.z)
  return v.set(q.x, q.y, q.z).multiplyScalar(sin > 1e-8 ? 2 * Math.atan2(sin, q.w) / sin : 2)
}

// Keep three distinct poses: what Three last wrote, the incoming corrected target,
// and what the player actually saw. Interrupted decays always restart from the last.
export class BoneInertializer {
  private joints
  private hips?: T.Object3D
  private rawHips = new T.Vector3()
  private shownHips = new T.Vector3()
  private targetHips = new T.Vector3()
  private contactHips = new T.Vector3()
  private hipOffset = new T.Vector3()
  private hipVelocity = new T.Vector3()
  private hipImpulse = new T.Vector3()
  private inverse = new T.Quaternion()
  private delta = new T.Quaternion()
  private nearest = new T.Quaternion()
  private trial = new T.Quaternion()
  private vector = new T.Vector3()
  private hasPose = false
  private age = Infinity
  private halfLife = .095
  constructor(rig: T.Object3D) {
    this.hips = rig.getObjectByName('Hips')
    this.joints = (rig.getObjectsByProperty('isBone', true) as T.Bone[]).map(bone => ({
      bone, raw: bone.quaternion.clone(), shown: bone.quaternion.clone(), target: new T.Quaternion(),
      offset: new T.Quaternion(), contact: new T.Quaternion(), contactRate: 0, velocity: new T.Vector3(), impulse: new T.Vector3()
    }))
    if (this.hips) this.rawHips.copy(this.hips.position)
  }
  restoreMixerPose() {
    for (const j of this.joints) j.bone.quaternion.copy(j.raw)
    if (this.hips) this.hips.position.copy(this.rawHips)
  }
  saveMixerPose() {
    for (const j of this.joints) j.raw.copy(j.bone.quaternion)
    if (this.hips) this.rawHips.copy(this.hips.position)
  }
  saveContact(windup: number) {
    for (const j of this.joints) {
      j.contact.copy(j.bone.quaternion).normalize()
      // Six-tick counters and executions can begin on the opposite side of
      // the body. Spread the necessary rotation over their entire windup.
      j.contactRate = Math.max(radians(895), j.shown.angleTo(j.contact) / Math.max(1 / 60, windup))
    }
    if (this.hips) this.contactHips.copy(this.hips.position)
  }
  hold() {
    for (const j of this.joints) j.velocity.set(0, 0, 0)
    this.hipVelocity.set(0, 0, 0)
  }
  cutToPose() {
    this.hasPose = false
    this.age = Infinity
    this.hold()
  }
  private approachContact(q: T.Quaternion, shown: T.Quaternion, contact: T.Quaternion, step: number, radius: number) {
    // Stay inside both reachable arcs: this frame's angular budget and the
    // distance the joint can still cover by the authored collision sample.
    if (q.angleTo(contact) <= radius) return
    this.nearest.copy(shown).rotateTowards(contact, step)
    if (this.nearest.angleTo(contact) >= radius - .00001) { q.copy(this.nearest); return }
    let lo = 0, hi = 1
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2
      if (this.trial.slerpQuaternions(q, this.nearest, mid).angleTo(contact) > radius) lo = mid
      else hi = mid
    }
    q.slerp(this.nearest, hi)
  }
  apply(cut: boolean, dt: number, halfLife: number, untilContact = -1) {
    const start = cut && this.hasPose
    if (start) { this.age = 0; this.halfLife = halfLife }
    const warm = !start && this.age === 0 && dt > 0
    const decay = .5 ** (dt / this.halfLife), lambda = Math.LN2 / this.halfLife
    if (!start && this.hasPose) this.age += dt
    // A short velocity impulse makes the derivative match at the splice. The
    // positional part still slerps exactly one half of its angle per half-life.
    const impulseTime = this.age < 1.5 ? this.age * .5 ** (this.age / (.42 * this.halfLife)) : 0
    for (const j of this.joints) {
      const q = j.bone.quaternion.normalize()
      if (start) {
        j.target.copy(q)
        shortest(j.offset.copy(j.shown).multiply(this.inverse.copy(q).invert()))
        q.copy(j.shown)
      } else if (this.hasPose) {
        if (warm) {
          rotationVector(this.delta.copy(q).multiply(this.inverse.copy(j.target).invert()), this.vector)
            .multiplyScalar(1 / dt).applyQuaternion(j.offset)
          j.impulse.copy(j.velocity).sub(this.vector)
          j.impulse.addScaledVector(rotationVector(this.delta.copy(j.offset), this.vector), lambda)
        }
        if (this.age < 1.5) {
          j.offset.slerp(identity, 1 - decay)
          q.premultiply(j.offset)
          const speed = j.impulse.length()
          if (speed > .0001 && impulseTime)
            q.premultiply(this.delta.setFromAxisAngle(this.vector.copy(j.impulse).multiplyScalar(1 / speed), speed * impulseTime))
        }
        // A long recorded strike can be compressed into nine gameplay ticks.
        // Carry exceptionally fast joints forward at a bounded angular speed.
        const maxAngle = dt * Math.max(radians(920), untilContact >= 0 ? j.contactRate : 0)
        const angle = j.shown.angleTo(q)
        if (angle > maxAngle && angle > 1e-6) q.slerp(j.shown, 1 - maxAngle / angle)
        if (untilContact >= 0) this.approachContact(q, j.shown, j.contact, maxAngle, j.contactRate * untilContact)
        if (dt > 0) rotationVector(this.delta.copy(q).multiply(this.inverse.copy(j.shown).invert()), j.velocity).multiplyScalar(1 / dt)
      }
      j.shown.copy(q)
    }
    if (this.hips) {
      const p = this.hips.position
      if (start) {
        this.targetHips.copy(p)
        this.hipOffset.subVectors(this.shownHips, p)
        p.copy(this.shownHips)
      } else if (this.hasPose) {
        if (warm) this.hipImpulse.copy(this.hipVelocity)
          .sub(this.vector.subVectors(p, this.targetHips).multiplyScalar(1 / dt)).addScaledVector(this.hipOffset, lambda)
        if (this.age < 1.5) p.add(this.hipOffset.multiplyScalar(decay)).addScaledVector(this.hipImpulse, impulseTime)
        if (untilContact >= 0) p.lerp(this.contactHips, 1 - smooth(untilContact, 0, .045))
        if (dt > 0) this.hipVelocity.subVectors(p, this.shownHips).multiplyScalar(1 / dt)
      }
      this.shownHips.copy(p)
    }
    this.hasPose = true
  }
}

// Left boot at maximum forward extension in each delivered recording. Casual
// Walk contains three complete steps of the same foot, with different timings.
const leftFootPeaks: Record<string, number[]> = {
  casual_walk: [.033, .358, .7], combat_walk: [.542], walk: [.283], sprint_lean: [.233], run: [.25]
}
function closeGaitLoop(clip: T.AnimationClip) {
  const first = new T.Quaternion(), last = new T.Quaternion()
  let gap = 0
  for (const t of clip.tracks) if (t.name.endsWith('.quaternion')) {
    first.fromArray(t.values).normalize()
    last.fromArray(t.values, t.values.length - 4).normalize()
    gap = Math.max(gap, first.angleTo(last))
  }
  if (gap < radians(.35)) return
  // Some takes stop one sample before the loop closes (9.4° on the sprint
  // thigh). Interpolate from the last recorded sample to the first on repeat.
  const end = clip.duration + T.MathUtils.clamp(gap / radians(680), 1 / 60, 1 / 30)
  for (const t of clip.tracks) {
    if (t.times.length === 1) continue
    const size = t.getValueSize(), times = Array.from(t.times), values = Array.from(t.values)
    if (times[times.length - 1] < clip.duration) {
      times.push(clip.duration)
      values.push(...t.values.slice(-size))
    }
    times.push(end)
    values.push(...t.values.slice(0, size))
    t.times = new Float32Array(times)
    t.values = new Float32Array(values)
  }
  clip.duration = end
}
class GaitTrack {
  readonly period: number
  maxCadence = 1.15
  private cycles
  constructor(readonly action: T.AnimationAction, key: string, recordedDuration: number) {
    const clip = action.getClip(), peaks = leftFootPeaks[key].map(p => p * recordedDuration / clip.duration)
    this.period = clip.duration / peaks.length
    const joints = clip.tracks.filter(t => t.name.endsWith('.quaternion')).map(track => ({
      curve: track.InterpolantFactoryMethodLinear(), prev: new T.Quaternion(), next: new T.Quaternion()
    }))
    this.cycles = peaks.map((start, i) => {
      const span = (peaks[i + 1] ?? peaks[0] + 1) - start
      const steps = Math.max(2, Math.round(span * clip.duration * 120)), costs = new Float32Array(steps)
      for (let j = 0; j <= steps; j++) {
        const time = wrapPhase(start + span * j / steps) * clip.duration
        for (const joint of joints) {
          joint.next.fromArray(joint.curve.evaluate(time)).normalize()
          if (j) costs[j - 1] = Math.max(costs[j - 1], joint.prev.angleTo(joint.next) / radians(745))
          joint.prev.copy(joint.next)
        }
      }
      // Spend a little more of the stride on a fast knee extension. Changing
      // the sample time preserves every original local rotation and foot path.
      const timeline = new Float32Array(steps + 1)
      let lo = 0, hi = this.period / steps
      for (let pass = 0; pass < 12; pass++) {
        const floor = (lo + hi) / 2
        const sum = costs.reduce((n, cost) => n + Math.max(cost, floor), 0)
        if (sum > this.period) hi = floor
        else lo = floor
      }
      for (let j = 0; j < steps; j++) timeline[j + 1] = timeline[j] + Math.max(costs[j], hi)
      for (let j = 1; j <= steps; j++) timeline[j] /= timeline[steps]
      return { start, span, timeline, steps }
    })
    // Measure the actual retimed curve across a display tick. A single fast
    // ankle key on the legacy run needs a slightly slower cadence than C01 V8.
    const probes = Math.ceil(clip.duration * 240)
    let peak = 0
    for (let i = 0; i < probes; i++) {
      const cycle = peaks.length * i / probes
      const a = this.time(cycle), b = this.time(cycle + 1.15 / (60 * this.period))
      for (const j of joints) {
        j.prev.fromArray(j.curve.evaluate(a)).normalize()
        j.next.fromArray(j.curve.evaluate(b)).normalize()
        peak = Math.max(peak, j.prev.angleTo(j.next))
      }
    }
    this.maxCadence = Math.min(1.15, 1.15 * radians(14.8) / Math.max(.001, peak))
  }
  time(cycles: number) {
    const { start, span, timeline, steps } = this.cycles[Math.floor(cycles) % this.cycles.length]
    const phase = wrapPhase(cycles)
    let lo = 0, hi = steps
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2)
      if (timeline[mid] <= phase) lo = mid
      else hi = mid
    }
    const t = lo + (phase - timeline[lo]) / (timeline[hi] - timeline[lo])
    return wrapPhase(start + span * t / steps) * this.action.getClip().duration
  }
}

export interface HeroPoseContext {
  forceBack?: boolean
  guardHeld?: boolean
  nearFoe?: boolean
  ground?: (x: number, z: number) => number
  socketPose?: (state: HeroBladeState, reach: number) => void
}
export class CharacterAnimator {
  readonly mixer: T.AnimationMixer
  readonly actions = new Map<string, T.AnimationAction>()
  private semantic = new Map<string, string>()
  private active: T.AnimationAction | null = null
  private signature = ''
  private forcedBack = false
  private lastAge = -1
  private clock = -1
  private fadeFrom = new Map<T.AnimationAction, number>()
  private fadeTime = 0
  private fadeDuration = 0
  hero?: HeroBladeState
  private inertia?: BoneInertializer
  private footing?: HeroFooting
  private guardLimits?: HeroGuardLimits
  private dashPose?: HeroDashPose
  private gait = new Map<string, GaitTrack>()
  private cycles = 0
  private lastMode?: Mode
  private spine?: T.Object3D
  private head?: T.Object3D
  private bankFrame = new T.Quaternion()
  private lookTurn = new T.Quaternion()
  current = ''
  get clipPhase() { return this.active ? this.active.time / this.active.getClip().duration : 0 }
  readonly firstPose = { clip: '', sample: 0, rightArmRadians: 0, leftArmRadians: 0 }
  constructor(
    private rig: T.Object3D,
    library: Map<string, T.AnimationClip>,
    student = false,
    tipDirection?: number[]
  ) {
    this.mixer = new T.AnimationMixer(rig)
    const clips = new Map<string, T.AnimationClip>()
    for (const [key, c] of library) {
      const motion = !student ? 'relativeHeight' : nativeGaits.has(key) ? 'inplace' : key === 'combat_idle' ? 'stance' : 'strike'
      const clip = inPlaceClip(c, rig, motion)
      if (student && key in leftFootPeaks) closeGaitLoop(clip)
      if (clip.tracks.length) clips.set(key, clip)
    }
    if (student) {
      fitHeroGuards(rig, clips, tipDirection)
      this.hero = new HeroBladeState()
      this.spine = rig.getObjectByName('Spine')
      this.head = rig.getObjectByName('Head')
      this.footing = new HeroFooting(rig)
      this.guardLimits = new HeroGuardLimits(rig, tipDirection)
      this.dashPose = new HeroDashPose(rig, tipDirection)
      const parry = clips.get('sword_parry')
      if (parry) fitStudentParry(parry)
    }
    for (const [key, clip] of clips) this.actions.set(key, this.mixer.clipAction(clip))
    for (const [role, re] of Object.entries(roles)) {
      const exact =
        [...this.actions.keys()].find((k) => k === role) || [...this.actions.keys()].find((k) => re.test(k))
      if (exact) this.semantic.set(role, exact)
    }
    const idleKey = student ? this.firstKey('sheathed_idle', 'idle', 'combat_idle') : 'combat_idle'
    const idle = this.actions.get(idleKey)
    if (idle) {
      const arms = ['RightArm', 'LeftArm'].map((name) => rig.getObjectByName(name)!)
      const bind = arms.map((arm) => arm.quaternion.clone())
      idle.reset().setEffectiveWeight(1).setLoop(T.LoopRepeat, Infinity).play()
      this.active = idle
      this.current = idleKey
      this.mixer.update(0.1)
      rig.updateMatrixWorld(true)
      this.firstPose = {
        clip: this.current,
        sample: idle.time,
        rightArmRadians: bind[0].angleTo(arms[0].quaternion),
        leftArmRadians: bind[1].angleTo(arms[1].quaternion)
      }
    }
    if (student) {
      this.inertia = new BoneInertializer(rig)
      for (const key of Object.keys(leftFootPeaks)) {
        const action = this.actions.get(key)
        if (action) this.gait.set(key, new GaitTrack(action, key, library.get(key)!.duration))
      }
    }
  }
  private firstKey(...keys: string[]) {
    return keys.find(key => this.actions.has(key)) ?? this.actions.keys().next().value ?? ''
  }
  resetHero() {
    if (!this.hero) return
    this.hero = new HeroBladeState()
    this.signature = ''
    this.forcedBack = false
    this.clock = -1
    this.cycles = 0
    this.lastMode = undefined
    this.inertia!.restoreMixerPose()
    this.inertia = new BoneInertializer(this.rig)
    this.footing = new HeroFooting(this.rig)
  }
  update(a: FigurePose, t: number, observer = false, override?: string, context: HeroPoseContext = {}) {
    if (this.hero) {
      if (this.clock > t) this.resetHero()
      this.updateHero(a, t, override, context)
      return
    }
    const looping = a.mode === 'idle' || a.mode === 'guard' || (a.kind==='swift' && a.mode==='yield') || observer
    let role = observer
      ? 'idle'
      : {
          idle: a.stride > 0.08 ? 'run' : a.stride > 0.01 ? 'walk' : 'idle',
          light: a.combo === 3 ? 'triple' : a.combo === 2 ? 'left' : 'right',
          heavy: 'heavy',
          counter: 'left',
          execute: 'judgment',
          guard: 'guard',
          dodge: 'roll',
          stun: 'hurt',
          yield: 'guard',
          cover: 'attack',
          dead: 'dead',
          awaken: 'quake',
          wave: 'quake',
          waveAim: 'cast',
          rushAim: 'guard',
          rush: 'rush',
          windup: a.kind === 'shield_guard' ? 'shield' : 'guard',
          strike: 'attack',
          recover: 'idle',
          cast: 'cast'
        }[a.mode]
    if (!observer && a.mode === 'idle' && a.stride < 0.01 && a.kind === 'shield_guard') role = 'shield'
    const key =
      (override && this.actions.has(override) ? override : undefined) ||
      this.semantic.get(role) ||
      this.semantic.get(
        ['left', 'right', 'triple', 'heavy', 'judgment', 'rush', 'leap', 'quake'].includes(role)
          ? 'attack'
          : 'idle'
      ) ||
      this.semantic.get('idle') ||
      this.actions.keys().next().value
    if (!key) return
    const sig = a.mode + '/' + key + '/' + a.combo,
      act = this.actions.get(key)!
    const elapsed = this.clock < 0 ? 0 : Math.max(0, Math.min(0.075, t - this.clock))
    this.clock = t
    if (a.stop > 0 && this.signature === sig && a.age === this.lastAge) return
    if (this.signature !== sig || (!looping && a.age < this.lastAge)) {
      if (this.active !== act) {
        // A cancel may reverse an unfinished fade. Start from the weights on
        // screen, including an interrupted action that is now coming back in.
        this.fadeFrom.clear()
        for (const action of this.actions.values()) {
          if (!action.isScheduled()) continue
          const weight = action.getEffectiveWeight()
          if (weight > 0) this.fadeFrom.set(action, weight)
          else action.stop()
        }
        this.fadeTime = 0
        this.fadeDuration = ['idle', 'walk', 'run'].includes(role) ? .15 : .065
        const incoming = this.fadeFrom.get(act) ?? 0
        const time = looping && incoming > 0 ? act.time : 0
        act.reset().setEffectiveWeight(this.fadeFrom.size ? incoming : 1).setEffectiveTimeScale(1).play()
        act.time = time
      } else if (!looping) act.reset().play()
      act.setLoop(looping ? T.LoopRepeat : T.LoopOnce, looping ? Infinity : 1)
      act.clampWhenFinished = !looping
      this.active = act
      this.signature = sig
      this.current = key
    }
    this.lastAge = a.age
    if (this.fadeFrom.size) {
      this.fadeTime += elapsed
      const mix = a.farewell ? 1 : T.MathUtils.smoothstep(this.fadeTime, 0, this.fadeDuration)
      for (const [action, weight] of this.fadeFrom) {
        if (action === act) continue
        if (mix === 1) action.stop()
        else action.setEffectiveWeight(weight * (1 - mix))
      }
      act.setEffectiveWeight(T.MathUtils.lerp(this.fadeFrom.get(act) ?? 0, 1, mix))
      if (mix === 1) this.fadeFrom.clear()
    }
    if (!looping) {
      const dur = act.getClip().duration,
        length = a.mode === 'dead' ? Math.max(1, dur * 60) : Math.max(1, a.duration)
      let phase = Math.min(0.9999, a.age / length)
      if (['sentinel', 'elder', 'swift', 'master'].includes(a.kind)) {
        // Gather the blade early, hang for a beat, then pass the contact pose on the actual damage tick.
        const ready = a.feint ? 0.34 : 0.40
        if (a.mode === 'windup') phase = ready * (1 - (1 - phase) ** 2.8)
        else if (a.mode === 'strike') {
          const contact = (a.kind === 'elder' ? 7 : 5) / length
          phase = phase < contact ? ready + (0.64 - ready) * (phase / contact) ** 1.75 :
            0.64 + 0.36 * (1 - ((1 - phase) / (1 - contact)) ** 1.6)
        }
      }
      if (['light', 'heavy', 'execute', 'counter'].includes(a.mode)) {
        const beat = strikeBeat(a),
          contact = beat.impact / beat.frames
        const clipImpact = beat.clipImpact
        phase =
          phase <= contact
            ? (phase / contact) * clipImpact
            : clipImpact + ((phase - contact) / (1 - contact)) * (1 - clipImpact)
      }
      act.time = Math.max(0, phase * dur)
      act.paused = true
    } else act.paused = false
    this.mixer.update(elapsed)
  }

  private updateHero(a: Actor, t: number, override: string | undefined, context: HeroPoseContext) {
    const state = this.hero!, inertia = this.inertia!
    const dt = this.clock < 0 ? 0 : Math.max(0, t - this.clock)
    this.clock = t
    if (context.forceBack && !this.forcedBack) inertia.cutToPose()
    this.forcedBack = !!context.forceBack
    if (!this.forcedBack && a.stop > 0 && this.lastMode === a.mode && this.lastAge === a.age) {
      inertia.hold()
      return
    }
    state.advance(a, dt, !!context.forceBack, !!context.guardHeld)
    const walking = a.mode === 'idle' && !override
    const idle = state.sheathed ? this.firstKey('sheathed_idle', 'idle', 'combat_idle') :
      this.firstKey(context.nearFoe ? 'ready_idle' : 'combat_idle', 'combat_idle', 'idle')
    const walk = this.firstKey(state.sheathed ? 'casual_walk' : 'combat_walk', 'walk', idle)
    const run = this.firstKey('sprint_lean', 'run', walk)
    const w = state.weights
    const dominant = w.run > w.walk && w.run > w.idle ? run : w.walk > w.idle ? walk : idle
    const strike = a.combo === 3 ? 'combo_triple' : a.combo === 2 ? 'slash_left' : 'slash_right'
    const actionKey: Partial<Record<Mode, string>> = {
      light: strike, heavy: 'heavy_slash', counter: 'slash_left', execute: 'sword_judgment',
      cast: 'sword_judgment', guard: this.firstKey('two_hand_parry', 'sword_parry', idle),
      dodge: this.firstKey('sprint_charge', 'sprint_lean', 'run', idle), stun: 'hit_react', dead: 'dead'
    }
    const key = walking ? dominant : this.firstKey(override ?? '', actionKey[a.mode] ?? '', idle)
    const act = this.actions.get(key)
    if (!act) return
    const gaitIntent = a.stride > .068 ? 'run' : a.stride > .0001 ? 'walk' : 'idle'
    const sig = walking ? [idle, gaitIntent, state.sheathed].join('/') : [a.mode, key, a.combo].join('/')
    const changed = sig !== this.signature || (!walking && a.age < this.lastAge)
    if (changed && a.mode === 'dodge') this.dashPose!.begin()
    const halfLife = a.mode === 'dodge' ? .011 : this.lastMode === 'dodge' ? .075
      : walking ? (this.lastMode && this.lastMode !== 'idle' ? .088 : .095)
      : a.mode === 'light' && this.lastMode === 'light' ? .048 : .036
    inertia.restoreMixerPose()
    const mixDt = changed ? 0 : dt
    let untilContact = -1
    if (walking) {
      const weights = new Map<string, number>()
      for (const [k, part] of [[idle, w.idle], [walk, w.walk], [run, w.run]] as const)
        weights.set(k, (weights.get(k) ?? 0) + part)
      for (const [k, action] of this.actions) if (action.isScheduled() && !weights.has(k)) action.stop()
      const walkingTrack = this.gait.get(walk), runningTrack = this.gait.get(run)
      const ceiling = T.MathUtils.lerp(walkingTrack?.maxCadence ?? 1.15, runningTrack?.maxCadence ?? 1.15, w.run)
      const cadence = Math.max(.86, Math.min(ceiling, .86 + .29 * Math.min(1, state.smoothStride / .094)))
      const period = T.MathUtils.lerp(walkingTrack?.period ?? 1, runningTrack?.period ?? .6, w.run)
      this.cycles += dt * cadence / period
      for (const [k, weight] of weights) {
        const action = this.actions.get(k)!
        if (!action.isScheduled()) action.reset().play()
        action.setLoop(T.LoopRepeat, Infinity).setEffectiveWeight(weight)
        action.clampWhenFinished = action.paused = false
        const gait = this.gait.get(k)
        if (gait) {
          action.setEffectiveTimeScale(cadence)
          const duration = action.getClip().duration
          action.time = T.MathUtils.euclideanModulo(gait.time(this.cycles) - mixDt * cadence, duration)
        } else action.setEffectiveTimeScale(1)
      }
    } else {
      const loop = a.mode === 'guard'
      if (changed) {
        this.mixer.stopAllAction()
        act.reset().setEffectiveWeight(1).setEffectiveTimeScale(1)
          .setLoop(loop ? T.LoopRepeat : T.LoopOnce, loop ? Infinity : 1).play()
        act.clampWhenFinished = !loop
      }
      act.paused = !loop
      if (!loop) {
        const duration = act.getClip().duration
        let phase = T.MathUtils.clamp(a.age / Math.max(1, a.mode === 'dead' ? duration * 60 : a.duration), 0, 1)
        if (cuts.has(a.mode)) {
          const beat = strikeBeat(a)
          const impact = studentContact[a.mode === 'counter' ? 'counter' : key] ?? beat.clipImpact
          untilContact = (beat.impact - a.age) / 60
          if (changed && untilContact >= 0) {
            act.time = impact * duration
            this.mixer.update(0)
            inertia.saveMixerPose()
            context.socketPose?.(state, 0)
            inertia.saveContact(untilContact)
            inertia.restoreMixerPose()
          }
          phase = strikeSample(phase, beat.impact / beat.frames, impact)
        } else if (a.mode === 'dodge') {
          // One left-foot drive: takeoff, suspended extension, then front-foot plant.
          phase = .036 + .085 * smooth(a.age, 0, 4) + .067 * smooth(a.age, 4, 11) + .158 * smooth(a.age, 11, 21)
        }
        act.time = phase * duration
      }
    }
    this.mixer.update(mixDt)
    inertia.saveMixerPose()
    this.rig.rotation.z = a.mode === 'dodge' ? 0 : state.bankRoll
    if (a.mode === 'dodge') this.dashPose!.apply(a.age, state.sheathed, context.ground)
    else if (Math.abs(state.lookYaw) > 1e-6) {
      for (const [joint, amount] of [[this.spine, .36], [this.head, .64]] as const) {
        if (!joint?.parent) continue
        const axis = V.set(0, 1, 0).applyQuaternion(joint.parent.getWorldQuaternion(this.bankFrame).invert())
        joint.quaternion.premultiply(this.lookTurn.setFromAxisAngle(axis, state.lookYaw * amount))
      }
    }
    if (walking && context.ground && this.rig.parent && a.y < .02)
      this.footing!.apply(this.rig.parent.position, context.ground, dt)
    if (walking && !state.sheathed) this.guardLimits!.apply(1 - w.run, context.ground)
    const reach = a.mode === 'dodge' ? 0 : cuts.has(a.mode) ? state.shoulderReach * smooth(untilContact, 0, .045) : state.shoulderReach
    context.socketPose?.(state, reach)
    inertia.apply(changed, dt, halfLife, untilContact)
    this.active = act
    this.current = key
    this.signature = sig
    this.lastAge = a.age
    this.lastMode = a.mode
  }
}
