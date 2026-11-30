import type { Actor } from './types'
import * as T from 'three'
import type { LineId } from './beats'
export const brotherCalls: Readonly<Record<string, LineId | undefined>> = {
  b1_intro: 'b1_intro', b2_intro: 'b2_intro', b1_cover: 'b1_cover', b2_taunt: 'b2_taunt',
  b1_defeated: 'b1_down', b2_defeated: 'b2_down', b1_yield: 'b1_yield', b2_yield: 'b2_yield'
}
const v = () => new T.Vector3(),
  q = () => new T.Quaternion()
// Stance IK uses the mocap hip and measured lengths. One knee rests on the
// bridge while the other foot plants forward. Restore the sampled pose before each mixer update.
export class YieldStance {
  private saved: { bone: T.Object3D; pos: T.Vector3; rot: T.Quaternion }[] = []
  restore() {
    for (const { bone, pos, rot } of this.saved) {
      bone.position.copy(pos)
      bone.quaternion.copy(rot)
    }
    this.saved = []
  }
  apply(rig: T.Object3D, root: T.Object3D, a: Actor) {
    const hips = rig.getObjectByName('Hips')
    if (!hips?.parent) return
    const blend = T.MathUtils.smoothstep(a.age, 0, 28)
    if (!blend) return
    const capture = (bone: T.Object3D) =>
      this.saved.push({ bone, pos: bone.position.clone(), rot: bone.quaternion.clone() })
    capture(hips)
    hips.updateWorldMatrix(true, false)
    const pelvis = hips.getWorldPosition(v()),
      floor = root.getWorldPosition(v()).y
    const swift = a.kind === 'swift',
      support = swift ? 'Left' : 'Right',
      kneeHeight = swift ? 0.102 : 0.078
    const breath = swift ? 0.006 * Math.sin(a.age / 15) : 0
    const upper = rig.getObjectByName(support + 'UpLeg')!,
      lower = rig.getObjectByName(support + 'Leg')!
    const seat = upper.getWorldPosition(v())
    const thighLength = seat.distanceTo(lower.getWorldPosition(v()))
    const maxPelvisY = floor + kneeHeight + 0.985 * thighLength - (seat.y - pelvis.y)
    pelvis.y = T.MathUtils.lerp(
      pelvis.y,
      Math.min(maxPelvisY, floor + (swift ? 0.551 : 0.53) + breath),
      blend
    )
    hips.position.copy(hips.parent.worldToLocal(pelvis))
    hips.updateWorldMatrix(false, true)
    const aim = (bone: T.Object3D, child: T.Object3D, target: T.Vector3) => {
      const origin = bone.getWorldPosition(v()),
        old = child.getWorldPosition(v()).sub(origin).normalize(),
        goal = target.clone().sub(origin).normalize()
      capture(bone)
      const world = bone.getWorldQuaternion(q()).premultiply(q().setFromUnitVectors(old, goal))
      bone.quaternion.copy(bone.parent!.getWorldQuaternion(q()).invert().multiply(world))
      bone.updateWorldMatrix(false, true)
    }
    if (swift) {
      const spine = rig.getObjectByName('Spine'),
        head = rig.getObjectByName('Head')
      if (spine && head) {
        const base = spine.getWorldPosition(v()),
          line = head.getWorldPosition(v()).sub(base)
        const upright = v().set(0, line.length(), 0)
        aim(spine, head, base.add(line.lerp(upright, (0.34 + breath) * blend)))
      }
    }
    for (const side of ['Right', 'Left']) {
      const thigh = rig.getObjectByName(side + 'UpLeg'),
        knee = rig.getObjectByName(side + 'Leg'),
        foot = rig.getObjectByName(side + 'Foot')
      if (!thigh || !knee || !foot) continue
      const down = side === support
      const hip = thigh.getWorldPosition(v()),
        oldK = knee.getWorldPosition(v()),
        oldF = foot.getWorldPosition(v()),
        l1 = hip.distanceTo(oldK),
        l2 = oldK.distanceTo(oldF)
      const target = root.localToWorld(
        new T.Vector3(side === 'Right' ? 0.18 : -0.18, 0.1, down ? -0.43 : 0.34)
      )
      target.lerp(oldF, 1 - blend)
      const axis = target.clone().sub(hip),
        d = T.MathUtils.clamp(axis.length(), Math.abs(l1 - l2) + 0.001, l1 + l2 - 0.001)
      axis.normalize()
      const pole = root
        .localToWorld(new T.Vector3(side === 'Right' ? 0.2 : -0.18, down ? 0.05 : 0.58, down ? 0.14 : 0.7))
        .sub(hip)
        .projectOnPlane(axis)
        .normalize()
      const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
      const projected = hip
        .clone()
        .addScaledVector(axis, along)
        .addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - along * along)))
      if (down) {
        // The mocap hip rolls and shifts during breathing. Resolve the actual supporting
        // knee height first, then lay the shin back along the bridge at its measured length.
        const drop = T.MathUtils.clamp(
          T.MathUtils.lerp(projected.y, floor + kneeHeight, blend) - hip.y,
          -0.998 * l1,
          0.998 * l1
        )
        const forward = projected.clone().sub(hip).setY(0).normalize()
        projected.copy(hip).addScaledVector(forward, Math.sqrt(l1 * l1 - drop * drop))
        projected.y = hip.y + drop
        const rise = T.MathUtils.clamp(target.y - projected.y, -0.998 * l2, 0.998 * l2)
        const back = target.clone().sub(projected).setY(0).normalize()
        target.copy(projected).addScaledVector(back, Math.sqrt(l2 * l2 - rise * rise))
        target.y = projected.y + rise
      }
      aim(thigh, knee, projected)
      aim(knee, foot, target)
    }
  }
}
