import * as T from 'three'
import { thumbAxis } from './sockets'

const vector = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const world = (joint: T.Object3D) => joint.getWorldPosition(vector())
const rotation = (joint: T.Object3D) => joint.getWorldQuaternion(new T.Quaternion())
const setRotation = (joint: T.Object3D, desired: T.Quaternion) => {
  joint.quaternion.copy(rotation(joint.parent!).invert().multiply(desired))
  joint.updateWorldMatrix(false, true)
}
function aim(joint: T.Object3D, child: T.Object3D, destination: T.Vector3) {
  const origin = world(joint), from = world(child).sub(origin).normalize(), to = destination.clone().sub(origin).normalize()
  setRotation(joint, new T.Quaternion().setFromUnitVectors(from, to).multiply(rotation(joint)))
}
function reach(upper: T.Object3D, lower: T.Object3D, end: T.Object3D, target: T.Vector3, pole: T.Vector3) {
  const base = world(upper), middle = world(lower), a = base.distanceTo(middle), b = middle.distanceTo(world(end))
  const axis = target.clone().sub(base), d = T.MathUtils.clamp(axis.length(), Math.abs(a - b) + .0002, a + b - .0002)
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

// Bake in the normalized C01 character frame (+Z forward, -X to the swordsman's right).
// Only regular mixer clips survive loading. Gait timing stays with the delivered walk/run.
export function makeHeroCarry(rig: T.Object3D, clips: Map<string, T.AnimationClip>) {
  const pose = boneTree(rig), motion = boneTree(rig)
  pose.updateMatrixWorld(true)
  const names = ['Hips', 'Spine', 'Chest', 'UpperChest', 'neck', 'Head',
    ...['Left', 'Right'].flatMap(side => ['Shoulder','Arm','ForeArm','Hand','UpLeg','Leg','Foot','ToeBase'].map(n => side + n))]
  const joints = names.map(n => pose.getObjectByName(n)).filter((n): n is T.Object3D => !!n)
  const rest = joints.map(j => ({ joint: j, moving: motion.getObjectByName(j.name)!, pos: j.position.clone(), rot: j.quaternion.clone() }))
  const bone = (name: string) => pose.getObjectByName(name)!
  const hip = bone('Hips'), baseHip = world(hip), spine = bone('Spine')
  const feet = ['Left','Right'].map(side => ({ side, foot: bone(side + 'Foot'),
    height: world(bone(side + 'Foot')).y, rotation: rotation(bone(side + 'Foot')),
    toe: bone(side + 'ToeBase'), toeHeight: world(bone(side + 'ToeBase')).y }))
  const wristBasis = frame(thumbAxis(false), vector(0, 1, 0)).invert()
  for (const key of ['combat_idle','ready_idle','walk','run']) {
    const gait = key === 'walk' || key === 'run', ready = key === 'ready_idle', run = key === 'run'
    const source = gait ? clips.get(key) : undefined
    if (gait && !source) continue
    const duration = source?.duration || 3.6, steps = gait ? 32 : 12
    const mixer = new T.AnimationMixer(motion)
    if (source) mixer.clipAction(source).play()
    const times: number[] = [], values = joints.map(() => ({ positions: [] as number[], rotations: [] as number[] }))
    for (let i = 0; i <= steps; i++) {
      const t = duration * i / steps, wave = Math.sin(2 * Math.PI * i / steps)
      if (source) mixer.setTime(i === steps ? 0 : t)
      for (const { joint, moving, pos, rot } of rest) {
        joint.position.copy(source && joint === hip ? moving.position : pos)
        joint.quaternion.copy(source ? moving.quaternion : rot)
      }
      pose.updateMatrixWorld(true)
      if (gait) {
        // The source runner has longer shins. Keep its flight and cadence at C01's shoe height.
        const clearance = Math.min(...feet.flatMap(f => [world(f.foot).y - f.height, world(f.toe).y - f.toeHeight]))
        const flight = run ? T.MathUtils.clamp((clearance - .045) * .4, 0, .045) : 0
        const seat = world(hip)
        seat.y += flight - clearance
        hip.position.copy(hip.parent!.worldToLocal(seat))
        hip.updateWorldMatrix(false, true)
      } else {
        const seat = baseHip.clone().add(vector(.006 * wave, (ready ? -.042 : -.012) + .005 * wave, ready ? .016 : 0))
        hip.position.copy(hip.parent!.worldToLocal(seat))
        hip.updateWorldMatrix(false, true)
        const turn = new T.Quaternion().setFromEuler(new T.Euler(ready ? .045 : .012, ready ? -.09 : -.035, .008 * wave))
        setRotation(spine, turn.multiply(rotation(spine)))
        for (const { side, foot, height, rotation: planted } of feet) {
          const left = side === 'Left', x = (left ? 1 : -1) * (ready ? .156 : .17)
          const z = left ? (ready ? -.072 : -.012) : (ready ? .128 : .055)
          reach(bone(side + 'UpLeg'), bone(side + 'Leg'), foot, vector(x, height, z), vector(x, .52, .67))
          setRotation(foot, planted)
        }
      }
      const rise = world(hip).y - baseHip.y
      for (const side of ['Left','Right']) {
        const left = side === 'Left', arm = bone(side + 'Arm'), elbow = bone(side + 'ForeArm'), hand = bone(side + 'Hand')
        // The delivered gait already supplies the counter-swing of the free arm and shoulders.
        if (gait && left) continue
        const target = gait
          ? vector(-.25, .90 + rise + .025 * wave, -.08 - .06 * wave)
          : left
          ? vector(.275, .990 + rise, .012)
          : vector(ready ? -.267 : -.324, (ready ? 1.13 : 1.005) + rise,
            ready ? .237 : .135)
        const pole = gait ? vector(-.29, .98 + rise, -.34) : vector(left ? .34 : -.435, 1.16 + rise, left ? -.14 : -.19)
        reach(arm, elbow, hand, target, pole)
        if (left) {
          const fingers = vector(0, 1, 0).transformDirection(hand.matrixWorld)
          const relaxed = vector(.045, -1, .075).normalize()
          setRotation(hand, new T.Quaternion().setFromUnitVectors(fingers, relaxed).multiply(rotation(hand)))
        } else {
          const blade = ready ? vector(-.16,-.20,.97) : gait
            ? vector(run ? -.24 : -.29, -.47, -.85 + .035 * wave)
            : vector(-.34,-.67,.66)
          blade.normalize()
          const fingers = world(hand).sub(world(elbow)).projectOnPlane(blade).normalize()
          setRotation(hand, frame(blade, fingers).multiply(wristBasis))
        }
      }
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
