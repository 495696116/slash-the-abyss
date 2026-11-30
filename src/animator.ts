import * as T from 'three'
import { strikeBeat } from './beats'
import { makeHeroCarry } from './hero-motion'
import type { Actor } from './types'

const V = new T.Vector3()
export function inPlaceClip(clip: T.AnimationClip, rig: T.Object3D) {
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
    const basis = new T.Matrix4().multiplyMatrices(inverse, node.parent?.matrixWorld || new T.Matrix4()),
      back = basis.clone().invert()
    const rest = node.position.clone().applyMatrix4(basis),
      first = new T.Vector3().fromArray(track.values).applyMatrix4(basis)
    for (let i = 0; i < track.values.length; i += 3) {
      V.fromArray(track.values, i).applyMatrix4(basis)
      V.set(rest.x, rest.y + V.y - first.y, rest.z)
        .applyMatrix4(back)
        .toArray(track.values, i)
    }
    return true
  })
  return clean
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
export class CharacterAnimator {
  readonly mixer: T.AnimationMixer
  readonly actions = new Map<string, T.AnimationAction>()
  private semantic = new Map<string, string>()
  private active: T.AnimationAction | null = null
  private signature = ''
  private lastAge = -1
  private clock = -1
  current = ''
  get clipPhase() { return this.active ? this.active.time / this.active.getClip().duration : 0 }
  readonly firstPose = { clip: '', sample: 0, rightArmRadians: 0, leftArmRadians: 0 }
  constructor(
    private rig: T.Object3D,
    library: Map<string, T.AnimationClip>,
    student = false
  ) {
    this.mixer = new T.AnimationMixer(rig)
    const clips = new Map<string, T.AnimationClip>()
    for (const [key, c] of library) {
      const clip = inPlaceClip(c, rig)
      if (clip.tracks.length) clips.set(key, clip)
    }
    if (student) makeHeroCarry(rig, clips)
    for (const [key, clip] of clips) this.actions.set(key, this.mixer.clipAction(clip))
    for (const [role, re] of Object.entries(roles)) {
      const exact =
        [...this.actions.keys()].find((k) => k === role) || [...this.actions.keys()].find((k) => re.test(k))
      if (exact) this.semantic.set(role, exact)
    }
    const idle = this.actions.get('combat_idle')
    if (idle) {
      const arms = ['RightArm', 'LeftArm'].map((name) => rig.getObjectByName(name)!)
      const bind = arms.map((arm) => arm.quaternion.clone())
      idle.reset().setEffectiveWeight(1).setLoop(T.LoopRepeat, Infinity).play()
      this.active = idle
      this.current = 'combat_idle'
      this.mixer.update(0.1)
      rig.updateMatrixWorld(true)
      this.firstPose = {
        clip: this.current,
        sample: idle.time,
        rightArmRadians: bind[0].angleTo(arms[0].quaternion),
        leftArmRadians: bind[1].angleTo(arms[1].quaternion)
      }
    }
  }
  update(a: Actor, t: number, observer = false, override?: string) {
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
        act.reset().setEffectiveWeight(1).setEffectiveTimeScale(1).play()
        if (this.active) this.active.crossFadeTo(act, 0.095, false)
      } else if (!looping) act.reset().play()
      act.setLoop(looping ? T.LoopRepeat : T.LoopOnce, looping ? Infinity : 1)
      act.clampWhenFinished = !looping
      this.active = act
      this.signature = sig
      this.current = key
    }
    this.lastAge = a.age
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
        phase =
          phase <= contact
            ? (phase / contact) * beat.clipImpact
            : beat.clipImpact + ((phase - contact) / (1 - contact)) * (1 - beat.clipImpact)
      }
      act.time = Math.max(0, phase * dur)
      act.paused = true
    } else act.paused = false
    this.mixer.update(elapsed)
  }
}
