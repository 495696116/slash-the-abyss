import * as T from 'three'
import { thumbAxis } from './sockets'

const vector = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const radians = T.MathUtils.degToRad
const degrees = T.MathUtils.radToDeg
const world = (joint: T.Object3D) => joint.getWorldPosition(vector())
const rotation = (joint: T.Object3D) => joint.getWorldQuaternion(new T.Quaternion())
const setRotation = (joint: T.Object3D, desired: T.Quaternion) => {
  joint.quaternion.copy(rotation(joint.parent!).invert().multiply(desired))
  joint.updateWorldMatrix(false, true)
}
function turn(joint: T.Object3D, pitch: number, yaw: number, roll = 0) {
  const offset = new T.Euler(radians(pitch), radians(yaw), radians(roll), 'YXZ')
  setRotation(joint, new T.Quaternion().setFromEuler(offset).multiply(rotation(joint)))
}
function aim(joint: T.Object3D, child: T.Object3D, destination: T.Vector3) {
  const origin = world(joint), from = world(child).sub(origin).normalize(), to = destination.clone().sub(origin).normalize()
  setRotation(joint, new T.Quaternion().setFromUnitVectors(from, to).multiply(rotation(joint)))
}
function reach(upper: T.Object3D, lower: T.Object3D, end: T.Object3D, target: T.Vector3, pole: T.Vector3, minFlex = 0) {
  const base = world(upper), middle = world(lower), a = base.distanceTo(middle), b = middle.distanceTo(world(end))
  const maxReach = Math.sqrt(a * a + b * b + 2 * a * b * Math.cos(radians(minFlex)))
  const axis = target.clone().sub(base), d = T.MathUtils.clamp(axis.length(), Math.abs(a - b) + .0002, maxReach - .0002)
  axis.normalize()
  const along = (a * a - b * b + d * d) / (2 * d)
  const bend = pole.clone().sub(base).projectOnPlane(axis).normalize()
  aim(upper, lower, base.clone().addScaledVector(axis, along).addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along))))
  aim(lower, end, base.clone().addScaledVector(axis, d))
}
function frame(x: T.Vector3, y: T.Vector3) {
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, x.clone().cross(y)))
}
function boneTree(node: T.Object3D) {
  const out = new T.Object3D()
  out.name = node.name
  out.position.copy(node.position)
  out.quaternion.copy(node.quaternion)
  out.scale.copy(node.scale)
  for (const child of node.children) if (!(child instanceof T.Mesh)) out.add(boneTree(child))
  return out
}

// The baked gait is on level ground. Fit a contacting boot to the road under that
// boot, keeping the airborne leg and the height and pitch of the torso in the clip.
export class HeroFooting {
  private legs
  constructor(rig: T.Object3D) {
    const bone = (name: string) => rig.getObjectByName(name)!
    this.legs = ['Left', 'Right'].map(side => ({
      thigh: bone(side + 'UpLeg'), knee: bone(side + 'Leg'), foot: bone(side + 'Foot'), toe: bone(side + 'ToeBase'),
      thighRotation: new T.Quaternion(), kneeRotation: new T.Quaternion(), footRotation: new T.Quaternion(), adjusted: false
    }))
  }
  restore() {
    for (const leg of this.legs) {
      if (!leg.adjusted) continue
      leg.thigh.quaternion.copy(leg.thighRotation)
      leg.knee.quaternion.copy(leg.kneeRotation)
      leg.foot.quaternion.copy(leg.footRotation)
      leg.adjusted = false
    }
  }
  apply(root: T.Vector3, ground: (x: number, z: number) => number) {
    const base = ground(root.x, root.z)
    for (const leg of this.legs) {
      const ankle = world(leg.foot), toe = world(leg.toe)
      const height = Math.min(ankle.y - .15, toe.y - .055) - root.y
      const contact = 1 - T.MathUtils.smoothstep(height, .055, .18)
      if (!contact) continue
      const { x, z } = ankle, offset = ground(x, z) - base
      const normal = vector(ground(x - .1, z) - ground(x + .1, z), .2, ground(x, z - .1) - ground(x, z + .1)).normalize()
      if (normal.y > .9999 && Math.abs(offset) < .002) continue
      leg.thighRotation.copy(leg.thigh.quaternion)
      leg.kneeRotation.copy(leg.knee.quaternion)
      leg.footRotation.copy(leg.foot.quaternion)
      leg.adjusted = true
      const sole = rotation(leg.foot)
      const tilt = new T.Quaternion().setFromUnitVectors(vector(0, 1, 0), normal)
      sole.slerp(tilt.multiply(sole.clone()), contact)
      ankle.y += offset * contact
      reach(leg.thigh, leg.knee, leg.foot, ankle, world(leg.knee))
      setRotation(leg.foot, sole)
    }
  }
}

// C01 has one bone for the entire hand. Keep the two guiding fingers extended
// and curl the ring and little fingers, measured across the native palm in centimetres.
function makeGuardHand(rig: T.Object3D, thumb: T.Vector3, palm: T.Vector3) {
  rig.traverse(mesh => {
    if (!(mesh instanceof T.SkinnedMesh) || mesh.morphTargetDictionary?.relaxLeft === undefined ||
      mesh.morphTargetDictionary.guardLeft !== undefined) return
    const index = mesh.skeleton.bones.findIndex(b => b.name === 'LeftHand')
    if (index < 0) return
    const geometry = mesh.geometry.clone()  // Other C01 actors share the prepared mesh.
    const points = geometry.getAttribute('position'), skin = geometry.getAttribute('skinIndex')
    const weights = geometry.getAttribute('skinWeight'), offsets = new Float32Array(points.count * 3)
    const toWrist = mesh.skeleton.boneInverses[index].clone().multiply(mesh.bindMatrix), toMesh = toWrist.clone().invert()
    const original = vector(), local = vector()
    for (let i = 0; i < points.count; i++) {
      let weight = 0
      for (let j = 0; j < 4; j++) if (skin.getComponent(i, j) === index) weight += weights.getComponent(i, j)
      if (weight < .01) continue
      original.fromBufferAttribute(points, i)
      local.copy(original).applyMatrix4(toWrist)
      if (local.y <= 7) continue
      const lateral = local.dot(thumb), depth = local.dot(palm)
      // The distal finger strips fan diagonally across the wrist. Keep each strip
      // together and start the bend beyond the webbing shared by adjacent fingers.
      const fold = 1 - T.MathUtils.smoothstep(lateral - .65 * depth, .84, 1.33)
      const length = Math.max(0, local.y - 11.5), radius = 2.7
      const bend = Math.min(length / radius, 2.4), tail = length - radius * bend
      const jointDepth = T.MathUtils.clamp(-1.1 - lateral, -1.8, 3.0)
      const arcRadius = radius - (depth - jointDepth)
      const tuck = T.MathUtils.smoothstep(lateral, 2.7, 4.1) * T.MathUtils.smoothstep(depth, 2.6, 4.5)
      local.addScaledVector(thumb, -.50 * (local.y - 7) * tuck)
      local.y += fold * (arcRadius * Math.sin(bend) + tail * Math.cos(bend) - length)
      local.addScaledVector(palm, fold * (arcRadius * (1 - Math.cos(bend)) + tail * Math.sin(bend)))
        .applyMatrix4(toMesh).sub(original).multiplyScalar(weight).toArray(offsets, i * 3)
    }
    const guard = new T.Float32BufferAttribute(offsets, 3)
    guard.name = 'guardLeft'
    geometry.morphAttributes.position.push(guard)
    mesh.geometry = geometry
    mesh.updateMorphTargets()
  })
}

// Bake in the normalized C01 character frame (+Z forward, -X to the swordsman's right).
// Only regular mixer clips survive loading. Gait timing stays with the delivered walk/run.
export function makeHeroCarry(rig: T.Object3D, clips: Map<string, T.AnimationClip>) {
  const pose = boneTree(rig), motion = boneTree(rig)
  pose.updateMatrixWorld(true)
  // C01's lumbar, middle and upper chest bones are numbered from the shoulders down.
  const names = ['Hips', 'Spine02', 'Spine01', 'Spine', 'neck', 'Head',
    ...['Left', 'Right'].flatMap(side => ['Shoulder','Arm','ForeArm','Hand','UpLeg','Leg','Foot','ToeBase'].map(n => side + n))]
  const joints = names.map(n => pose.getObjectByName(n)).filter((n): n is T.Object3D => !!n)
  const rest = joints.map(j => ({ joint: j, moving: motion.getObjectByName(j.name)!, pos: j.position.clone(), rot: j.quaternion.clone() }))
  const bone = (name: string) => pose.getObjectByName(name)!
  const hip = bone('Hips'), baseHip = world(hip)
  const spine = [
    { joint: bone('Spine02'), share: .50, relaxedRoll: -4.5 },
    { joint: bone('Spine01'), share: .32, relaxedRoll: 5 },
    { joint: bone('Spine'), share: .18, relaxedRoll: 11.5 }
  ]
  const neck = bone('neck'), head = bone('Head'), restNeck = rotation(neck), restHead = rotation(head)
  const feet = ['Left','Right'].map(side => ({ left: side === 'Left',
    thigh: bone(side + 'UpLeg'), knee: bone(side + 'Leg'), foot: bone(side + 'Foot'),
    height: world(bone(side + 'Foot')).y, rotation: rotation(bone(side + 'Foot')),
    toe: bone(side + 'ToeBase'), toeHeight: world(bone(side + 'ToeBase')).y,
    toeLine: world(bone(side + 'ToeBase')).sub(world(bone(side + 'Foot'))) }))
  const [leftArm, rightArm] = ['Left', 'Right'].map(side => ({
    shoulder: bone(side + 'Shoulder'), arm: bone(side + 'Arm'), elbow: bone(side + 'ForeArm'), hand: bone(side + 'Hand')
  }))
  const wristBasis = frame(thumbAxis(false), vector(0, 1, 0)).invert()
  const leftThumb = thumbAxis(false)
  leftThumb.x *= -1
  const leftPalm = vector(leftThumb.z, 0, -leftThumb.x)
  const leftPalmBasis = frame(leftPalm, vector(0, 1, 0)).invert()
  makeGuardHand(rig, leftThumb, leftPalm)
  for (const key of ['combat_idle','ready_idle','walk','run']) {
    const gait = key === 'walk' || key === 'run', ready = key === 'ready_idle', run = key === 'run'
    const source = gait ? clips.get(key) : undefined
    if (gait && !source) continue
    const duration = source?.duration || 3.6, steps = gait ? 32 : 12
    const mixer = new T.AnimationMixer(motion)
    if (source) mixer.clipAction(source).play()
    const times: number[] = [], values = joints.map(() => ({ positions: [] as number[], rotations: [] as number[] }))
    for (let i = 0; i <= steps; i++) {
      const t = duration * i / steps, phase = 2 * Math.PI * (i % steps) / steps
      const wave = Math.sin(phase), lift = Math.cos(2 * phase)
      if (source) mixer.setTime(i === steps ? 0 : t)
      for (const { joint, moving, pos, rot } of rest) {
        joint.position.copy(source && joint === hip ? moving.position : pos)
        joint.quaternion.copy(source ? moving.quaternion : rot)
      }
      pose.updateMatrixWorld(true)
      // Save the shoe paths before loading the hips. Flex the legs into those contacts,
      // including the source runner's brief flight, instead of lowering the soles into the road.
      const clearance = gait ? Math.min(...feet.flatMap(f => [world(f.foot).y - f.height, world(f.toe).y - f.toeHeight])) : 0
      const floorOffset = (run ? T.MathUtils.clamp((clearance - .045) * .4, 0, .045) : 0) - clearance
      const plants = feet.map(({ left, knee, foot, height, rotation: planted, toeLine }) => {
        if (gait) {
          const ankle = world(foot), pole = world(knee)
          ankle.y += floorOffset
          pole.y += floorOffset
          return { ankle, pole, sole: rotation(foot) }
        }
        const x = left ? .15 : -.16, z = left ? (ready ? .16 : .09) : (ready ? -.14 : -.09)
        const toeYaw = radians(left ? 5 : ready ? -24 : -14) - Math.atan2(toeLine.x, toeLine.z)
        return { ankle: vector(x, height, z), pole: vector(x + (left ? .04 : -.08), .5, z + .52),
          sole: new T.Quaternion().setFromAxisAngle(vector(0, 1, 0), toeYaw).multiply(planted) }
      })
      const seat = world(hip)
      if (gait) {
        seat.x -= (run ? .009 : .014) * Math.cos(phase)
        seat.y += floorOffset - (run ? .048 : .012)
      } else {
        seat.add(vector((ready ? -.012 : -.035) + .002 * wave, (ready ? -.065 : -.028) + .003 * wave, ready ? .008 : -.021))
      }
      hip.position.copy(hip.parent!.worldToLocal(seat))
      hip.updateWorldMatrix(false, true)
      if (!gait) turn(hip, 0, ready ? -7 : -4, ready ? -2 : -7)
      turn(rightArm.shoulder, 0, run ? -8 : 16, run ? 13 : gait || ready ? 15 : 22)
      if (ready) turn(leftArm.shoulder, 0, -9, 3)

      const across = world(leftArm.arm).sub(world(rightArm.arm))
      const shoulderYaw = gait ? (run ? 1 + 8 * wave : 6 * wave) : (ready ? -23 : -20) + .7 * wave
      const twist = shoulderYaw - degrees(Math.atan2(-across.z, across.x))
      const curl = run ? 8 : ready ? 5 : gait ? 3 : 1.5
      // The loaded right hip sits high. The waist follows it and the upper ribs
      // come back across it, raising the armoured shoulder on the free side.
      for (const { joint, share, relaxedRoll } of spine) {
        const roll = gait ? 1.4 * wave * share : ready ? 3 * share : relaxedRoll
        turn(joint, curl * share, twist * share, roll)
      }
      // Set the pitch of the actual hip-to-neck line after the three vertebrae articulate.
      // The remaining rotation comes from the hip hinge, keeping the incline steady through toe-off.
      const back = world(neck).sub(world(hip))
      const lean = run ? 21.5 + lift : ready ? 11 + .35 * wave : gait ? 7 + .6 * lift : 2.5 + .4 * wave
      turn(hip, lean - degrees(Math.atan2(back.z, back.y)), 0)
      for (const [k, { thigh, knee, foot }] of feet.entries()) {
        const { ankle, pole, sole } = plants[k]
        reach(thigh, knee, foot, ankle, pole)
        setRotation(foot, sole)
      }
      setRotation(neck, rotation(neck).slerp(restNeck, .55))
      setRotation(head, restHead)
      turn(head, gait ? .75 * lift : .3 * wave, gait ? .8 * wave : .4 * wave)

      const rise = world(hip).y - baseHip.y
      // Walk keeps the mocap's free-arm swing. In the sprint the lead knee drives the opposite arm.
      if (key !== 'walk') {
        const { arm, elbow, hand } = leftArm
        const target = run ? vector(.22 + .025 * wave, 1.17 + rise - .10 * wave, .13 - .31 * wave)
          : ready ? vector(.14, 1.14 + rise, .22) : vector(.22, .995 + rise, .095)
        const pole = run ? vector(.255 + .035 * wave, 1.10 + rise, -.29 - .10 * wave)
          : ready ? vector(.33, 1.03 + rise, .10) : vector(.31, 1.12 + rise, -.12)
        reach(arm, elbow, hand, target, pole, run ? 62 : 38)
        const fingers = run ? world(hand).sub(world(elbow)) : ready ? vector(-.34, .84, .30) : vector(-.08, -.98, .16)
        fingers.normalize()
        const palm = run ? vector(-.68, -.72, -.06) : ready ? vector(-.64, .02, .72) : vector(-1, -.15, .05)
        palm.projectOnPlane(fingers).normalize()
        setRotation(hand, frame(palm, fingers).multiply(leftPalmBasis))
      }
      const { arm, elbow, hand } = rightArm
      const wrist = run ? vector(-.23, .89 + rise + .02 * wave, -.06 - .04 * wave)
        : ready ? vector(-.19, 1.06 + rise, .28)
        : vector(-.24, .94 + rise + (gait ? .01 * wave : 0), .16 + (gait ? .025 * wave : 0))
      const pole = run ? vector(-.27, .98 + rise, -.36)
        : ready ? vector(-.32, 1.10 + rise, -.09) : vector(gait ? -.38 : -.285, 1.12 + rise, gait ? .15 : .38)
      reach(arm, elbow, hand, wrist, pole, run ? 36 : gait || ready ? 30 : 43)
      const blade = run ? vector(-.24, -.42 + .014 * wave, -.87)
        : ready ? vector(-.08, .24 + .006 * wave, .96)
        : gait ? vector(-.18, -.76 + .014 * wave, .62) : vector(-.16, -.78 + .006 * wave, .60)
      blade.normalize()
      const fingers = world(hand).sub(world(elbow)).projectOnPlane(blade).normalize()
      setRotation(hand, frame(blade, fingers).multiply(wristBasis))
      times.push(t)
      joints.forEach((j, k) => {
        values[k].positions.push(j.position.x, j.position.y, j.position.z)
        values[k].rotations.push(j.quaternion.x, j.quaternion.y, j.quaternion.z, j.quaternion.w)
      })
    }
    const tracks = joints.flatMap((joint, k) => [
      new T.VectorKeyframeTrack(joint.name + '.position', times, values[k].positions),
      new T.QuaternionKeyframeTrack(joint.name + '.quaternion', times, values[k].rotations)
    ])
    clips.set(key, new T.AnimationClip(key, duration, tracks).optimize())
    mixer.stopAllAction()
    mixer.uncacheRoot(motion)
  }
}
