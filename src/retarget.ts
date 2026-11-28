import * as T from 'three'
import { Figure } from './figures'
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const up = v(0, 1, 0)
const fittedGeometry = new WeakMap<T.BufferGeometry, T.BufferGeometry>()
export function driveRig(f: Figure, asset: T.Group) {
  const joints = new Map<string, T.Bone>()
  asset.traverse((o) => {
    if (o instanceof T.Bone) joints.set(o.name.toLowerCase().replace(/mixamorig|[^a-z]/g, ''), o)
  })
  const chains: { joint: T.Bone; rest: T.Quaternion; restAxis: T.Vector3; source: T.Bone }[] = []
  const add = (names: string[], endNames: string[], source: T.Bone) => {
    const find = (opts: string[]) => opts.map((k) => joints.get(k)).find(Boolean)
    const joint = find(names),
      end = find(endNames)
    if (!joint || !end) return
    joint.updateWorldMatrix(true, false)
    const local = joint.worldToLocal(end.getWorldPosition(v())).normalize()
    chains.push({
      joint,
      rest: joint.quaternion.clone(),
      restAxis: local.applyQuaternion(joint.quaternion),
      source
    })
  }
  for (const [i, side] of ['right', 'left'].entries()) {
    const arm = f.arms[i],
      leg = f.legs[i]
    add([side + 'arm', side + 'upperarm'], [side + 'forearm', side + 'lowerarm'], arm.upper)
    add([side + 'forearm', side + 'lowerarm'], [side + 'hand', side + 'wrist'], arm.lower)
    add(
      [side + 'upleg', side + 'upperleg', side + 'thigh'],
      [side + 'leg', side + 'lowerleg', side + 'shin'],
      leg.upper
    )
    add([side + 'leg', side + 'lowerleg', side + 'shin'], [side + 'foot', side + 'ankle'], leg.lower)
  }
  if (!chains.length) return null
  const desired = v(),
    inv = new T.Quaternion(),
    swing = new T.Quaternion(),
    body = new T.Quaternion()
  const arms = f.arms.map((arm, i) => {
    const side = i === 0 ? 'right' : 'left',
      upper = chains.find((c) => c.source === arm.upper),
      lower = chains.find((c) => c.source === arm.lower),
      hand = joints.get(side + 'hand')
    if (!upper || !lower || !hand) return null
    return { arm, upper, lower, hand }
  })
  const pivot = v(),
    middle = v(),
    wrist = v(),
    goal = v(),
    pole = v(),
    axis = v(),
    elbow = v(),
    origin = v()
  const orient = (c: (typeof chains)[number], worldDirection: T.Vector3) => {
    c.joint.parent!.getWorldQuaternion(inv).invert()
    desired.copy(worldDirection).normalize().applyQuaternion(inv)
    c.joint.quaternion.copy(swing.setFromUnitVectors(c.restAxis, desired)).multiply(c.rest)
  }
  return (authoredLegs: boolean) => {
    f.root.getWorldQuaternion(body)
    for (const c of chains) {
      if (arms.some((a) => a && (c === a.upper || c === a.lower))) continue
      if (authoredLegs && /leg|thigh|shin/i.test(c.joint.name)) continue
      orient(c, desired.copy(up).applyQuaternion(c.source.quaternion).applyQuaternion(body))
    }
    for (const [i, a] of arms.entries()) {
      if (!a) continue
      a.upper.joint.getWorldPosition(pivot)
      a.lower.joint.getWorldPosition(middle)
      a.hand.getWorldPosition(wrist)
      const l1 = pivot.distanceTo(middle),
        l2 = middle.distanceTo(wrist)
      if (l1 < 0.001 || l2 < 0.001) continue
      a.arm.end.getWorldPosition(goal)
      a.arm.lower.getWorldPosition(pole)
      if (i === 0 && f.currentWeapon === 'W02') {
        const gripDrop = a.hand.localToWorld(desired.copy(f.palmLocal)).y - wrist.y
        goal.y = f.root.getWorldPosition(origin).y + 1.08 - gripDrop
      }
      axis.subVectors(goal, pivot)
      const d = T.MathUtils.clamp(axis.length(), Math.abs(l1 - l2) + 0.0001, l1 + l2 - 0.0001)
      axis.normalize()
      pole.sub(pivot)
      pole.addScaledVector(axis, -pole.dot(axis)).normalize()
      const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
      elbow
        .copy(pivot)
        .addScaledVector(axis, along)
        .addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - along * along)))
      orient(a.upper, desired.subVectors(elbow, pivot))
      orient(a.lower, desired.copy(pivot).addScaledVector(axis, d).sub(elbow))
    }
  }
}
// A delivered static humanoid receives a weighted A-pose rig in normalized actor space.
export function fitStatic(f: Figure, original: T.Group) {
  const node = new T.Group(),
    bones: T.Bone[] = [],
    src: T.Bone[] = [],
    starts: T.Vector3[] = [],
    ends: T.Vector3[] = []
  const add = (source: T.Bone, a: T.Vector3, b: T.Vector3, limb = false) => {
    const bone = new T.Bone()
    bone.position.copy(a)
    if (limb) bone.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize())
    node.add(bone)
    src.push(source)
    bones.push(bone)
    starts.push(a)
    ends.push(b)
  }
  add(f.hips, v(0, 0.93, 0), v(0, 1.05, 0))
  add(f.chest, v(0, 1.06, 0), v(0, 1.49, 0))
  add(f.head, v(0, 1.62, 0), v(0, 1.86, 0))
  for (let i = 0; i < 2; i++) {
    const sign = i === 0 ? -1 : 1,
      arm = f.arms[i],
      leg = f.legs[i],
      shoulder = v(sign * 0.262, 1.43, 0),
      elbow = v(sign * 0.397, 1.2, 0),
      hand = v(sign * 0.53, 0.98, 0.006)
    add(arm.upper, shoulder, elbow, true)
    add(arm.lower, elbow, hand, true)
    add(arm.end, hand, v(sign * 0.56, 0.87, 0.03))
    const hip = v(sign * 0.151, 0.93, 0),
      knee = v(sign * 0.17, 0.5, 0.014),
      ankle = v(sign * 0.198, 0.081, 0)
    add(leg.upper, hip, knee, true)
    add(leg.lower, knee, ankle, true)
    add(leg.end, ankle, v(sign * 0.195, 0.035, 0.103))
  }
  original.updateMatrixWorld(true)
  node.updateMatrixWorld(true)
  const skeleton = new T.Skeleton(bones),
    pos = v(),
    ab = v(),
    ap = v()
  original.traverse((mesh) => {
    if (!(mesh instanceof T.Mesh)) return
    let g = fittedGeometry.get(mesh.geometry)
    if (!g) {
      g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld) as T.BufferGeometry
      const attr = g.getAttribute('position'),
        indices = [],
        weights = []
      for (let i = 0; i < attr.count; i++) {
        pos.fromBufferAttribute(attr, i)
        let first = 0,
          second = 0,
          d1 = Infinity,
          d2 = Infinity
        for (const [j, a] of starts.entries()) {
          ab.subVectors(ends[j], a)
          ap.subVectors(pos, a)
          const t = T.MathUtils.clamp(ap.dot(ab) / Math.max(0.00001, ab.lengthSq()), 0, 1)
          const d = ap.addScaledVector(ab, -t).lengthSq()
          if (d < d1) {
            d2 = d1
            second = first
            d1 = d
            first = j
          } else if (d < d2) {
            d2 = d
            second = j
          }
        }
        const wa = 1 / (0.001 + d1) ** 2,
          wb = 1 / (0.001 + d2) ** 2
        indices.push(first, second, 0, 0)
        weights.push(wa / (wa + wb), wb / (wa + wb), 0, 0)
      }
      g.setAttribute('skinIndex', new T.Uint16BufferAttribute(indices, 4))
      g.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4))
      fittedGeometry.set(mesh.geometry, g)
    }
    const skin = new T.SkinnedMesh(g, mesh.material)
    skin.frustumCulled = false
    node.add(skin)
    skin.bind(skeleton)
  })
  return {
    node,
    drive: () => {
      for (let i = 0; i < bones.length; i++) {
        bones[i].position.copy(src[i].position)
        bones[i].quaternion.copy(src[i].quaternion)
      }
    }
  }
}
