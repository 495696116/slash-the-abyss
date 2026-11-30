import * as T from 'three'
import { thumbAxis } from './sockets'

const vector = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const up = vector(0, 1, 0)
const pitchAxis = vector(1, 0, 0)
const radians = T.MathUtils.degToRad
const world = (joint: T.Object3D) => joint.getWorldPosition(vector())
const rotation = (joint: T.Object3D) => joint.getWorldQuaternion(new T.Quaternion())

// C01's source positions are in bind-pose metres. Select the loose material there,
// then displace the posed skin in world metres (the imported armature is scaled .01).
const clothVertex = `
  #include <skinning_vertex>
  #ifdef USE_SKINNING
    vec3 rest = position;
    float hair = smoothstep(1.48, 1.515, rest.y) * (1. - smoothstep(1.60, 1.75, rest.y))
      * smoothstep(.064, .153, -rest.z) * (1. - smoothstep(.085, .14, abs(rest.x)));
    float hem = smoothstep(.35, .47, rest.y) * (1. - smoothstep(.72, .92, rest.y))
      * smoothstep(.103, .182, length(rest.xz * vec2(.81, 1.2)))
      * (1. - smoothstep(.25, .31, abs(rest.x)));
    float loose = max(hair, .82 * hem);
    float gust = sin(clothTime * 3.1 + rest.y * 8. + rest.x * 9.);
    vec3 drift = vec3(clothOffset.x + .008 * gust, .003 * gust, clothOffset.y
      + .005 * sin(clothTime * 2.3 + rest.z * 11.));
    drift *= min(1., .14 / max(.0001, length(drift)));
    transformed += mat3(bindMatrixInverse) * (loose * drift);
  #endif`

export class HeroClothSpring {
  readonly offset = { value: new T.Vector2() }
  private clock = { value: 0 }
  private velocity = new T.Vector2()
  private supportVelocity = new T.Vector2()
  private lastSupport = new T.Vector2()
  private speed = new T.Vector2()
  private target = new T.Vector2()
  private displacement = new T.Vector2()
  private head: T.Object3D | undefined
  private hand: T.Object3D | undefined
  private point = new T.Vector3()
  private lastHeading = 0
  private lastFrame = -1

  constructor(rig: T.Object3D) {
    this.head = rig.getObjectByName('Head')
    this.hand = rig.getObjectByName('RightHand')
    const dress = (material: T.Material) => {
      const original = material.onBeforeCompile.bind(material)
      const key = material.customProgramCacheKey()
      material.onBeforeCompile = (shader, renderer) => {
        original(shader, renderer)
        shader.uniforms.clothOffset = this.offset
        shader.uniforms.clothTime = this.clock
        shader.vertexShader = 'uniform vec2 clothOffset; uniform float clothTime;\n' +
          shader.vertexShader.replace('#include <skinning_vertex>', clothVertex)
      }
      material.customProgramCacheKey = () => key + '-cloth-inertia'
      material.needsUpdate = true
    }
    rig.traverse(mesh => {
      if (!(mesh instanceof T.SkinnedMesh)) return
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      materials.forEach(dress)
      const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking })
      dress(depth)
      mesh.customDepthMaterial = depth
      materials[0].addEventListener('dispose', () => depth.dispose())
    })
  }

  update(x: number, z: number, heading: number, frame: number, time: number) {
    this.clock.value = time
    if (frame === this.lastFrame) return
    // The tied hair follows the skull, and the sword arm tugs the mantle on resheathing.
    let sx = x, sz = z
    if (this.head) {
      this.head.getWorldPosition(this.point)
      sx += .32 * (this.point.x - x)
      sz += .32 * (this.point.z - z)
    }
    if (this.hand) {
      this.hand.getWorldPosition(this.point)
      sx += .075 * (this.point.x - x)
      sz += .075 * (this.point.z - z)
    }
    const dt = (frame - this.lastFrame) / 60
    this.speed.set(sx - this.lastSupport.x, sz - this.lastSupport.y)
    const reset = this.lastFrame < 0 || dt <= 0 || dt > .16 || this.speed.length() > Math.max(1.5, dt * 32)
    const yaw = Math.atan2(Math.sin(heading - this.lastHeading), Math.cos(heading - this.lastHeading))
    this.lastSupport.set(sx, sz)
    this.lastHeading = heading
    this.lastFrame = frame
    if (reset) {
      this.offset.value.set(0, 0)
      this.velocity.set(0, 0)
      this.supportVelocity.set(0, 0)
      return
    }
    const turn = .16 * T.MathUtils.clamp(yaw / dt, -16, 16)
    this.speed.multiplyScalar(1 / dt)
    this.speed.x -= turn * Math.cos(heading)
    this.speed.y += turn * Math.sin(heading)
    const offset = this.offset.value, velocity = this.velocity
    velocity.addScaledVector(this.supportVelocity, .47).addScaledVector(this.speed, -.47)
    this.supportVelocity.copy(this.speed)
    this.target.copy(this.speed).multiplyScalar(-.008).clampLength(0, .075)

    // Exact damped oscillator over this simulation interval. Re-rendering a frozen
    // frame, changing refresh rate or skipping a couple of ticks consumes no extra impulse.
    const omega = 14, damping = .48 * omega, wd = Math.sqrt(omega * omega - damping * damping)
    const decay = Math.exp(-damping * dt), sine = Math.sin(wd * dt) / wd, cosine = Math.cos(wd * dt)
    this.displacement.subVectors(offset, this.target)
    offset.copy(this.target).addScaledVector(this.displacement, decay * (cosine + damping * sine))
      .addScaledVector(velocity, decay * sine)
    velocity.multiplyScalar(decay * (cosine - damping * sine))
      .addScaledVector(this.displacement, -decay * omega * omega * sine)
    if (offset.lengthSq() > .14 ** 2) {
      offset.setLength(.14)
      velocity.addScaledVector(offset, -Math.max(0, velocity.dot(offset)) / offset.lengthSq())
    }
  }
}

function setRotation(joint: T.Object3D, desired: T.Quaternion) {
  joint.quaternion.copy(rotation(joint.parent!).invert().multiply(desired)).normalize()
  joint.updateWorldMatrix(false, true)
}

function aim(joint: T.Object3D, child: T.Object3D, direction: T.Vector3) {
  const from = world(child).sub(world(joint)).normalize()
  const turn = new T.Quaternion().setFromUnitVectors(from, direction.normalize())
  setRotation(joint, turn.multiply(rotation(joint)))
}

// Two-bone IK with a pole to keep the elbow or knee bending on the authored side.
function placeLimb(upper: T.Object3D, lower: T.Object3D, end: T.Object3D, target: T.Vector3, pole: T.Vector3) {
  const base = world(upper), middle = world(lower)
  const a = base.distanceTo(middle), b = middle.distanceTo(world(end))
  const axis = target.clone().sub(base)
  const d = T.MathUtils.clamp(axis.length(), Math.abs(a - b) + .0001, a + b - .0001)
  axis.normalize()
  const along = (a * a - b * b + d * d) / (2 * d)
  const bend = pole.clone().sub(base).projectOnPlane(axis)
  if (bend.lengthSq() < 1e-8) return
  aim(upper, lower, bend.normalize().multiplyScalar(Math.sqrt(Math.max(0, a * a - along * along))).addScaledVector(axis, along))
  aim(lower, end, base.addScaledVector(axis, d).sub(world(lower)))
}

export class HeroFooting {
  private legs
  constructor(rig: T.Object3D) {
    const bone = (name: string) => rig.getObjectByName(name)!
    this.legs = ['Left', 'Right'].map(side => ({
      thigh: bone(side + 'UpLeg'), knee: bone(side + 'Leg'), foot: bone(side + 'Foot'), toe: bone(side + 'ToeBase'),
      offset: 0, normal: up.clone()
    }))
  }
  apply(root: T.Vector3, ground: (x: number, z: number) => number, elapsed: number) {
    const base = ground(root.x, root.z), blend = 1 - .5 ** (elapsed / .046)
    for (const leg of this.legs) {
      const ankle = world(leg.foot), toe = world(leg.toe)
      const height = Math.min(ankle.y - .15, toe.y - .055) - root.y
      const contact = 1 - T.MathUtils.smoothstep(height, .055, .18)
      const { x, z } = ankle
      const normal = vector(ground(x - .1, z) - ground(x + .1, z), .2, ground(x, z - .1) - ground(x, z + .1)).normalize()
      leg.offset = T.MathUtils.lerp(leg.offset, T.MathUtils.clamp(ground(x, z) - base, -.13, .13) * contact, blend)
      leg.normal.lerp(normal.lerp(up, 1 - contact), blend).normalize()
      if (leg.normal.y > .999999 && Math.abs(leg.offset) < .0001) continue
      const sole = new T.Quaternion().setFromUnitVectors(up, leg.normal).multiply(rotation(leg.foot))
      if (Math.abs(leg.offset) > .0001) {
        ankle.y += leg.offset
        placeLimb(leg.thigh, leg.knee, leg.foot, ankle, world(leg.knee))
      }
      setRotation(leg.foot, sole)
    }
  }
}

function poseTree(node: T.Object3D) {
  const copy = new T.Object3D()
  copy.name = node.name
  copy.position.copy(node.position)
  copy.quaternion.copy(node.quaternion)
  copy.scale.copy(node.scale)
  for (const child of node.children) if (!(child instanceof T.Mesh)) copy.add(poseTree(child))
  return copy
}

const thumb = thumbAxis(false), fingers = up
const palm = vector(-thumb.z, 0, thumb.x)
const gripInHand = palm.clone().multiplyScalar(2.15).addScaledVector(up, 6.15)

function gripDirection(tip?: number[]) {
  if (!tip) return thumb.clone()
  return thumb.clone().multiplyScalar(tip[1]).addScaledVector(fingers, tip[0])
    .addScaledVector(fingers.clone().cross(thumb), tip[2]).normalize()
}

export class HeroDashPose {
  private takeoffHeight = 0
  private hips
  private spine
  private neck
  private head
  private headBasis
  private tip
  private limbs

  constructor(private rig: T.Object3D, measuredTip?: number[]) {
    const bone = (name: string) => rig.getObjectByName(name)!
    this.hips = bone('Hips')
    this.spine = ['Spine02', 'Spine01', 'Spine'].map(bone)
    this.neck = bone('neck')
    this.head = bone('Head')
    // The exported head axes aren't quite anatomical. Use its actual eye line and crown.
    const forward = bone('headfront').position.clone().normalize()
    const across = bone('head_end').position.clone().cross(forward).normalize()
    this.headBasis = new T.Quaternion().setFromRotationMatrix(
      new T.Matrix4().makeBasis(across, forward.clone().cross(across), forward)).invert()
    this.tip = gripDirection(measuredTip)
    this.limbs = ['Left', 'Right'].map(side => ({
      lead: side === 'Left', arm: bone(side + 'Arm'), elbow: bone(side + 'ForeArm'), hand: bone(side + 'Hand'),
      thigh: bone(side + 'UpLeg'), knee: bone(side + 'Leg'), foot: bone(side + 'Foot'), toe: bone(side + 'ToeBase')
    }))
  }

  begin() {
    const root = this.rig.parent ?? this.rig
    this.takeoffHeight = root.worldToLocal(world(this.hips)).y
  }

  apply(age: number, sheathed: boolean, ground?: (x: number, z: number) => number) {
    const root = this.rig.parent ?? this.rig, frame = rotation(root), inverse = frame.clone().invert()
    const direction = (x: number, y: number, z: number) => vector(x, y, z).applyQuaternion(frame)
    const flight = T.MathUtils.smoothstep(age, 0, 4), plant = T.MathUtils.smoothstep(age, 10, 15)
    const rise = T.MathUtils.smoothstep(age, 14, 21), drive = 1 - T.MathUtils.smoothstep(age, 11, 21)
    const hips = world(this.hips)
    // Compress from the actual takeoff pose, including an already crouching guard.
    const low = root.getWorldPosition(vector()).y + this.takeoffHeight - .117 + .005 * flight - .022 * plant
    hips.y = T.MathUtils.lerp(low, hips.y - .018, rise)
    this.hips.position.copy(this.hips.parent!.worldToLocal(hips.clone()))

    const targetLean = radians(9 + 23 * drive)
    const pitch = direction(1, 0, 0)
    for (let pass = 0; pass < 2; pass++) {
      const back = world(this.neck).sub(hips).applyQuaternion(inverse)
      const correction = 1.62 * (targetLean - Math.atan2(back.z, back.y))
      this.spine.forEach((joint, i) => setRotation(joint,
        new T.Quaternion().setFromAxisAngle(pitch, correction * [.49, .33, .18][i]).multiply(rotation(joint))))
    }
    const level = frame.clone().multiply(new T.Quaternion().setFromAxisAngle(pitchAxis, radians(2) * drive)).multiply(this.headBasis)
    const turn = level.clone().multiply(rotation(this.head).invert())
    setRotation(this.neck, new T.Quaternion().slerp(turn, .62).multiply(rotation(this.neck)))
    setRotation(this.head, level)

    for (const { lead, arm, elbow, hand, thigh, knee, foot, toe } of this.limbs) {
      const ankle = root.worldToLocal(world(foot))
      // The front knee leads the flight. Both soles meet the slope as the hips compress.
      ankle.z = lead ? .12 + .24 * flight - .16 * rise : -.31 - .18 * flight + .28 * plant
      ankle.y = lead ? .17 + .135 * flight - .155 * plant : .16 + .057 * flight - .066 * plant
      root.localToWorld(ankle)
      if (ground) ankle.y += ground(ankle.x, ankle.z) - ground(root.position.x, root.position.z)
      placeLimb(thigh, knee, foot, ankle, world(thigh).add(direction(lead ? .09 : -.08, 0, 1)))
      aim(foot, toe, direction(lead ? .08 : -.08, lead ? -.50 : -.60, 1))
      const scout = lead && !sheathed
      const side = lead ? 1 : -1
      aim(arm, elbow, direction(side * .29, -.88, scout ? .65 * drive : -.82 * drive))
      aim(elbow, hand, direction(side * .10, -.35 + (scout ? .5 : 0) * drive,
        scout ? .88 : -.34 - .58 * drive))
      if (!lead && !sheathed) {
        const blade = this.tip.clone().transformDirection(hand.matrixWorld)
        const trail = direction(-.23, -.26, -.94).normalize()
        setRotation(hand, new T.Quaternion().setFromUnitVectors(blade, trail).multiply(rotation(hand)))
      }
    }
  }
}

// Fit one reference sample, then apply its constant joint-space offsets to the
// original keys. Their timestamps, breathing, footwork and wrist variation survive.
export function fitHeroGuards(rig: T.Object3D, clips: Map<string, T.AnimationClip>, tip?: number[]) {
  const idle = clips.get('combat_idle')
  if (idle && !clips.has('idle')) clips.set('idle', idle) // untouched, including on older deliveries
  for (const key of ['combat_idle', 'ready_idle', 'combat_walk']) {
    const source = key === 'combat_walk' ? clips.get(key) : idle
    if (!source) continue
    const pose = poseTree(rig), mixer = new T.AnimationMixer(pose)
    mixer.clipAction(source).play()
    mixer.setTime(0)
    const bone = (name: string) => pose.getObjectByName(name)!
    const names = ['Spine02', 'Spine01', 'Spine', 'neck', 'Head', 'RightArm', 'RightForeArm', 'RightHand', 'LeftArm', 'LeftForeArm']
    const offsets = new Map(names.map(n => [n + '.quaternion', bone(n).quaternion.clone().invert()]))
    const pitch = (joint: T.Object3D, angle: number) =>
      setRotation(joint, new T.Quaternion().setFromAxisAngle(pitchAxis, angle).multiply(rotation(joint)))
    const neck = bone('neck'), head = bone('Head'), hips = bone('Hips')
    const ready = key === 'ready_idle'
    for (let pass = 0; pass < 3; pass++) {
      const back = world(neck).sub(world(hips))
      const correction = (radians(ready ? 8.4 : 7.4) - Math.atan2(back.z, back.y)) * 1.65
      for (const [i, share] of [.45, .35, .20].entries()) pitch(bone(names[i]), correction * share)
    }
    const gaze = world(bone('headfront')).sub(world(head))
    const level = Math.atan2(gaze.y, Math.hypot(gaze.x, gaze.z))
    pitch(neck, level * .6)
    pitch(head, level * .4)
    const arm = bone('RightArm'), elbow = bone('RightForeArm'), hand = bone('RightHand')
    aim(arm, elbow, vector(-.13, -.98, -.12))
    aim(elbow, hand, vector(-.035, ready ? -.38 : -.57, .82))
    const left = bone('LeftArm'), fore = bone('LeftForeArm')
    aim(left, fore, vector(.27, -.88, .06))
    aim(fore, bone('LeftHand'), vector(-.45, ready ? .57 : .37, .72))
    // W01 measures 1.003 m from the gold grip to its curved tip. Aim the
    // measured tip, keeping the shaft in the thumb web and its edge clear of the legs.
    const yaw = radians(ready ? 30 : 27)
    const down = T.MathUtils.clamp((hand.localToWorld(gripInHand.clone()).y - .28) / 1.003, .2, .88)
    const horizontal = Math.sqrt(1 - down * down)
    const desired = vector(-Math.sin(yaw) * horizontal, -down, Math.cos(yaw) * horizontal)
    const blade = gripDirection(tip).transformDirection(hand.matrixWorld)
    setRotation(hand, new T.Quaternion().setFromUnitVectors(blade, desired).multiply(rotation(hand)))
    for (const n of names) offsets.get(n + '.quaternion')!.premultiply(bone(n).quaternion)
    const clip = source.clone(), sample = new T.Quaternion()
    for (const track of clip.tracks) {
      const offset = offsets.get(track.name)
      if (!offset) continue
      for (let i = 0; i < track.values.length; i += 4)
        sample.fromArray(track.values, i).premultiply(offset).normalize().toArray(track.values, i)
    }
    clip.name = key
    clips.set(key, clip)
    mixer.stopAllAction()
    mixer.uncacheRoot(pose)
  }
}

export class HeroGuardLimits {
  private spine
  private hip
  private neck
  private head
  private gaze
  private hand
  private tip
  constructor(private rig: T.Object3D, measuredTip?: number[]) {
    const joint = (n: string) => rig.getObjectByName(n)!
    this.spine = ['Spine02', 'Spine01', 'Spine'].map(joint)
    this.hip = joint('Hips')
    this.neck = joint('neck')
    this.head = joint('Head')
    this.gaze = joint('headfront')
    this.hand = joint('RightHand')
    this.tip = gripDirection(measuredTip)
  }
  apply(weight: number, ground?: (x: number, z: number) => number) {
    if (weight <= .001) return
    const frame = rotation(this.rig.parent ?? this.rig), inverse = frame.clone().invert()
    const axis = pitchAxis.clone().applyQuaternion(frame)
    const pitch = (j: T.Object3D, angle: number) =>
      setRotation(j, new T.Quaternion().setFromAxisAngle(axis, angle * weight).multiply(rotation(j)))
    const torso = world(this.neck).sub(world(this.hip)).applyQuaternion(inverse)
    const lean = Math.atan2(torso.z, torso.y)
    const adjust = 1.65 * (T.MathUtils.clamp(lean, radians(6.6), radians(8.4)) - lean)
    if (Math.abs(adjust) > .0001) this.spine.forEach((j, i) => pitch(j, adjust * [.45, .35, .2][i]))
    const gaze = world(this.gaze).sub(world(this.head)).applyQuaternion(inverse)
    const tilt = Math.atan2(gaze.y, Math.hypot(gaze.x, gaze.z))
    const level = tilt - T.MathUtils.clamp(tilt, -radians(2), radians(2))
    if (Math.abs(level) > .0001) { pitch(this.neck, level * .6); pitch(this.head, level * .4) }

    const grip = this.hand.localToWorld(gripInHand.clone())
    const blade = this.tip.clone().transformDirection(this.hand.matrixWorld)
    const end = grip.clone().addScaledVector(blade, 1.003)
    const floor = ground?.(end.x, end.z) ?? this.rig.parent?.position.y ?? 0
    const clearance = end.y - floor
    const local = blade.clone().applyQuaternion(inverse), yaw = Math.atan2(-local.x, local.z)
    const azimuth = T.MathUtils.clamp(yaw, radians(24.5), radians(31.5))
    const height = T.MathUtils.clamp(clearance, .23, .33)
    if (height === clearance && azimuth === yaw) return
    const y = T.MathUtils.clamp((floor + height - grip.y) / 1.003, -.95, .95)
    const h = Math.sqrt(1 - y * y)
    const direction = vector(-Math.sin(azimuth) * h, y, Math.cos(azimuth) * h).applyQuaternion(frame)
    const wrist = rotation(this.hand)
    setRotation(this.hand, wrist.clone().slerp(new T.Quaternion().setFromUnitVectors(blade, direction).multiply(wrist), weight))
  }
}

const handBasis = new T.Quaternion().setFromRotationMatrix(
  new T.Matrix4().makeBasis(fingers, thumb, fingers.clone().cross(thumb))
).invert()

// Twisting the humerus about its own length cannot move the elbow. Counter it
// in the forearm and share the roll between both joints along their shortest arcs.
function shareTwist(parent: T.Object3D, child: T.Object3D, parentRest: T.Quaternion, childRest: T.Quaternion) {
  const axis = child.position.clone().normalize()
  const twist = new T.Quaternion(axis.x, axis.y, axis.z, 0)
  const a = parentRest.dot(parent.quaternion), b = parentRest.dot(parent.quaternion.clone().multiply(twist))
  const c = childRest.dot(child.quaternion), d = childRest.dot(child.quaternion.clone().premultiply(twist.invert()))
  let best = Math.min(Math.abs(a), Math.abs(c)), cosine = 1, sine = 0
  // The minimum of the two dot products peaks at an extremum or an intersection.
  for (const [x, y] of [[a, b], [c, d], [b - d, c - a], [b + d, -a - c]]) {
    const length = Math.hypot(x, y)
    if (length < 1e-7) continue
    const score = Math.min(Math.abs(a * x + b * y), Math.abs(c * x + d * y)) / length
    if (score > best) { best = score; cosine = x / length; sine = y / length }
  }
  twist.set(axis.x * sine, axis.y * sine, axis.z * sine, cosine)
  parent.quaternion.multiply(twist)
  child.quaternion.premultiply(twist.invert())
}

// The hand follows the live scabbard, including the actor's yaw and bank.
export function reachBackGrip(rig: T.Object3D, backSocket: T.Object3D, weight: number) {
  if (weight <= 0) return
  const joints = ['RightShoulder', 'RightArm', 'RightForeArm', 'RightHand'].map(n => rig.getObjectByName(n)!)
  const [collar, arm, elbow, hand] = joints, native = joints.map(j => j.quaternion.clone())
  const facing = rotation(rig), socketRotation = rotation(backSocket)
  // Roll around the hilt as it seats; this brings the thumb web to the
  // outside of the shoulder without winding the forearm across the chest.
  const wristRoll = new T.Quaternion().setFromAxisAngle(up.clone().applyQuaternion(socketRotation), -radians(118))
  const desired = socketRotation.multiply(handBasis).premultiply(wristRoll)
  const wrist = world(backSocket).sub(gripInHand.clone().multiply(hand.getWorldScale(vector())).applyQuaternion(desired))
  const raise = new T.Quaternion().setFromAxisAngle(vector(0, 0, 1).applyQuaternion(facing), -radians(22))
  setRotation(collar, raise.multiply(rotation(collar)))
  const pole = world(arm).add(vector(-.32, .12, .015).applyQuaternion(facing))
  placeLimb(arm, elbow, hand, wrist, pole)
  setRotation(hand, desired)
  for (let pass = 0; pass < 2; pass++) {
    shareTwist(arm, elbow, native[1], native[2])
    shareTwist(elbow, hand, native[2], native[3])
  }
  joints.forEach((joint, i) => joint.quaternion.slerp(native[i], 1 - weight))
}
