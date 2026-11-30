import * as T from 'three'

export type Weapon = 'W01' | 'W02' | 'W03' | 'W04' | 'W05' | 'W06'
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)

// Landmarks are in the delivered GLBs' metre-space. On W01 the gold collar starts
// at y = -.23169 and the outer, thin bevel is on -X. Allow for C01's thumb web
// above the centre of the fist when placing it below that collar.
const profiles = {
  W01: { height: 1.25, handleY: -0.285, edgeSign: -1 },
  W02: { grip: v(0.003, 0.453, 0.001), tip: v(0.005, -0.471, 0), height: 1.15 },
  W03: { grip: v(-0.002, -0.309, 0.002), tip: v(-0.054, 0.464, 0), height: 1.18 },
  W04: { height: 1.45, handleY: -0.42, edgeSign: -1 },
  W05: { height: 1.3, handleY: -0.68, edgeSign: 1 },
  W06: { height: 1.18, handleY: -0.51, edgeSign: -1 }
}
// The delivery specifies the handle height and which side is sharpened. Sample both
// cross-sections after the GLB's node transforms so the wrist keeps the actual cutting edge outward.
type BladeMarks = { grip: T.Vector3; tip: T.Vector3; bladeCenter?: T.Vector3; cuttingEdge?: T.Vector3 }
function sectionLandmarks(model: T.Group, box: T.Box3, y: number, edgeSign: number): BladeMarks {
  const height = box.max.y - box.min.y
  const sectionY = box.min.y + height * 0.69
  const slice = new T.Box3(),
    bladeSection = new T.Box3(),
    cuttingEdge = v(-edgeSign * Infinity, 0, 0),
    point = v(),
    tip = v(0, -Infinity, 0)
  model.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    const vertices = o.geometry.getAttribute('position')
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i).applyMatrix4(o.matrixWorld)
      if (point.y > tip.y) tip.copy(point)
      if (Math.abs(point.y - y) <= height * 0.018) slice.expandByPoint(point)
      if (Math.abs(point.y - sectionY) < height * 0.01) {
        bladeSection.expandByPoint(point)
        if (point.x * edgeSign > cuttingEdge.x * edgeSign) cuttingEdge.copy(point)
      }
    }
  })
  if (slice.isEmpty() || bladeSection.isEmpty()) throw Error('兵刃网格截面缺失 ' + model.name)
  const grip = slice.getCenter(v())
  grip.y = y
  return { grip, tip, bladeCenter: bladeSection.getCenter(v()), cuttingEdge }
}
export function fittedWeapon(source: T.Group, id: Weapon) {
  const model = source.clone(true)
  model.updateMatrixWorld(true)
  const mesh = model.getObjectByProperty('isMesh', true)!
  const bounds = new T.Box3().setFromObject(model, true)
  const spec = profiles[id],
    scale = spec.height / (bounds.max.y - bounds.min.y)
  const marks: BladeMarks =
    'handleY' in spec
      ? sectionLandmarks(model, bounds, spec.handleY, spec.edgeSign)
      : { grip: mesh.localToWorld(spec.grip.clone()), tip: mesh.localToWorld(spec.tip.clone()) }
  if (id === 'W01' && mesh instanceof T.Mesh) {
    // The red wrap continues down to the gold pommel at -.386. Shorten the
    // exposed rear wrap so the intact pommel clears the little finger.
    mesh.geometry = mesh.geometry.clone()
    const positions = mesh.geometry.getAttribute('position'), normals = mesh.geometry.getAttribute('normal')
    const grip = profiles.W01.handleY, pommel = -.386, wrapScale = .38, normal = v()
    for (let i = 0; i < positions.count; i++) {
      const y = positions.getY(i)
      positions.setY(i, y + (1 - wrapScale) * T.MathUtils.clamp(grip - y, 0, grip - pommel))
      if (normals && y < grip && y > pommel) {
        normal.fromBufferAttribute(normals, i)
        normal.y /= wrapScale
        normal.normalize()
        normals.setXYZ(i, normal.x, normal.y, normal.z)
      }
    }
    mesh.geometry.computeBoundingBox()
    mesh.geometry.computeBoundingSphere()
  }
  for (const [name, position] of [
    ['gripPoint', marks.grip],
    ['tipPoint', marks.tip],
    ['bladeCenter', marks.bladeCenter],
    ['cuttingEdge', marks.cuttingEdge]
  ] as const) {
    if (!position) continue
    const marker = new T.Object3D()
    marker.name = name
    marker.position.copy(mesh.worldToLocal(position.clone()))
    mesh.add(marker)
  }
  const atGrip = new T.Group()
  atGrip.add(model)
  atGrip.position.copy(marks.grip).multiplyScalar(-scale)
  atGrip.scale.setScalar(scale)
  const handle = new T.Group()
  const axis = id === 'W01'
    ? v(0, 1, 0).transformDirection(mesh.matrixWorld)
    : marks.tip.clone().sub(marks.grip).normalize()
  if (marks.bladeCenter && marks.cuttingEdge) {
    const edge = marks.cuttingEdge.clone().sub(marks.bladeCenter).projectOnPlane(axis).normalize()
    const basis = new T.Matrix4().makeBasis(edge, axis, edge.clone().cross(axis))
    handle.quaternion.setFromRotationMatrix(basis).invert()
  } else handle.quaternion.setFromUnitVectors(axis, v(0, id === 'W02' ? -1 : 1, 0))
  if (id === 'W01')
    handle.userData.tipDirection = marks.tip.clone().sub(marks.grip).normalize().applyQuaternion(handle.quaternion).toArray()
  handle.add(atGrip)
  return handle
}
// Principal across-finger axes measured from distal vertices weighted to RightHand,
// in each rig's wrist space. Signs point toward the thumb. These rigs have no finger joints.
export function thumbAxis(master: boolean) {
  return master ? v(-0.923, 0, 0.385).normalize() : v(-0.414, 0, 0.91).normalize()
}
const gripY = 6.15, gripDepth = 2.15 // centimetres in the native wrist frame

// C01 has no finger bones. These are the knuckle and pad centres of the four
// long fingers, in (thumbward, distal, palmar) centimetres in the bind hand.
const fingers = [
  [v(-2.9, 8.35, .7), v(-3.15, 15.25, 4.6)],
  [v(-1.4, 8.7, .1), v(-1.6, 17.55, 2.6)],
  [v(.25, 8.9, -.65), v(.35, 19.05, .25)],
  [v(2.1, 8.7, -.85), v(3.95, 17.6, -1.55)]
]
function studentHand(left: boolean, flex: number) {
  const lerp = T.MathUtils.lerp
  const digits = fingers.map(([knuckle, pad]) => {
    const root = knuckle.clone(), tip = pad.clone()
    if (left) {
      root.add(v(-.35, 0, -.35))
      tip.add(v(-.45, .65, -.25))
    }
    const dy = tip.y - root.y, dz = tip.z - root.z
    const length = Math.hypot(dy, dz)
    const radius = left ? length / lerp(3.1, 2.35, (knuckle.x + 2.9) / 5) : 3.05
    const entry = lerp(Math.atan2(dz, dy), left ? .42 : 1.02, flex)
    const knuckleY = left ? root.y : gripY + radius * Math.sin(entry)
    const knuckleZ = left ? root.z : gripDepth - radius * Math.cos(entry)
    return { root, span: tip.sub(root), length, radius, entry, knuckleY, knuckleZ }
  })
  // The thumb opposes from its own base and folds at its last joint. Rigid
  // rotations keep the nail and both sides of the pad distinct as it closes.
  const base = v(3.15, 5.25, 2.55), joint = v(4.1, 8.5, 4.75)
  if (left) {
    base.x -= .3
    joint.y += .45
  }
  const turn = (from: T.Vector3, to: T.Vector3) => new T.Quaternion().slerp(
    new T.Quaternion().setFromUnitVectors(from.normalize(), to.normalize()), flex)
  const proximal = turn(joint.clone().sub(base), v(.7, 2.4, 3.15))
  const distal = turn(v(.35, 2.55, 1.95), v(-2.85, -.95, -.7))
  const folded = joint.clone().sub(base).applyQuaternion(proximal).add(base)
  const finger = v(), thumb = v(), pad = v()
  return (point: T.Vector3, out: T.Vector3) => {
    let total = 0
    out.set(0, 0, 0)
    for (const { root, span, length, radius, entry, knuckleY, knuckleZ } of digits) {
      const u = (point.y - root.y) / span.y
      const centerX = root.x + span.x * u, centerZ = root.z + span.z * u
      const thickness = point.z - centerZ
      const weight = 1 / (.4 + (point.x - centerX) ** 2 + thickness ** 2) ** 3
      const angle = entry + u * length * flex / radius
      finger.set(
        point.x - span.x * u * flex * .85,
        knuckleY + radius / flex * (Math.sin(angle) - Math.sin(entry)) - thickness * Math.sin(angle),
        knuckleZ + radius / flex * (Math.cos(entry) - Math.cos(angle)) + thickness * Math.cos(angle)
      ).lerp(point, 1 - T.MathUtils.smoothstep(point.y, root.y - 3, root.y + .5))
      out.addScaledVector(finger, weight)
      total += weight
    }
    out.divideScalar(total)
    const opposition = T.MathUtils.smoothstep(point.x, 1.7, 3.55) * T.MathUtils.smoothstep(point.z, 1.3, 4)
    thumb.copy(point).sub(base).applyQuaternion(proximal).add(base)
    pad.copy(point).sub(joint).applyQuaternion(distal).add(folded)
    thumb.lerp(pad, T.MathUtils.smoothstep(point.y, joint.y - 1, joint.y + 1))
    out.lerp(thumb, opposition * T.MathUtils.smoothstep(point.y, base.y - .5, base.y + 1))
    if (!left) {
      // The fitted wrap has a 2.1 cm radius. Seat the fleshy web against it
      // with a little compression while retaining the thickness of the pad.
      const y = out.y - gripY, z = out.z - gripDepth, radius = Math.hypot(y, z)
      const lift = .85 * Math.max(0, 2.15 - radius) / Math.max(.01, radius)
      out.y += y * lift
      out.z += z * lift
    }
    return out
  }
}

// The ready hand points with its two guiding fingers. Work from the same
// undeformed wrist coordinates as the other poses, before baking the relaxed palm.
function studentGuard(point: T.Vector3, out: T.Vector3) {
  out.copy(point)
  if (point.y <= 7) return out
  const lateral = point.x, depth = point.z
  const fold = 1 - T.MathUtils.smoothstep(lateral - .65 * depth, .84, 1.33)
  const length = Math.max(0, point.y - 11.5), radius = 2.7
  const bend = Math.min(length / radius, 2.4), tail = length - radius * bend
  const arcRadius = radius - (depth - T.MathUtils.clamp(-1.1 - lateral, -1.8, 3))
  const tuck = T.MathUtils.smoothstep(lateral, 2.7, 4.1) * T.MathUtils.smoothstep(depth, 2.6, 4.5)
  out.x -= .50 * (point.y - 7) * tuck
  out.y += fold * (arcRadius * Math.sin(bend) + tail * Math.cos(bend) - length)
  out.z += fold * (arcRadius * (1 - Math.cos(bend)) + tail * Math.sin(bend))
  return out
}

// A few of C01's fingertip triangles span an entire phalanx. Split their long
// edges before curling so a triangle chord cannot cut back through the handle.
function refineFingerEdges(mesh: T.SkinnedMesh, geometry: T.BufferGeometry) {
  const index = geometry.index
  if (!index || geometry.groups.length) return
  const positions = geometry.getAttribute('position'), joints = geometry.getAttribute('skinIndex')
  const weights = geometry.getAttribute('skinWeight'), point = v()
  const end = mesh.skeleton.bones.map((bone, i) => /^(Right|Left)Hand$/.test(bone.name)
    ? mesh.skeleton.boneInverses[i].clone().multiply(mesh.bindMatrix) : null)
  const digit = new Int16Array(positions.count).fill(-1)
  for (let i = 0; i < positions.count; i++) {
    const joint = joints.getX(i), toHand = end[joint]
    if (toHand && weights.getX(i) === 1 && point.fromBufferAttribute(positions, i).applyMatrix4(toHand).y > 7)
      digit[i] = joint
  }
  const splits: [number, number][] = [], edges = new Map<number, number>(), triangles: number[] = []
  const other = v()
  function midpoint(a: number, b: number) {
    if (digit[a] < 0 || digit[a] !== digit[b] ||
      point.fromBufferAttribute(positions, a).distanceToSquared(other.fromBufferAttribute(positions, b)) < .014 ** 2) return -1
    const key = Math.min(a, b) * positions.count + Math.max(a, b)
    let mid = edges.get(key)
    if (mid === undefined) {
      mid = positions.count + splits.length
      edges.set(key, mid)
      splits.push([a, b])
    }
    return mid
  }
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2)
    const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a)
    if (ab < 0 && bc < 0 && ca < 0) triangles.push(a, b, c)
    else if (ab >= 0 && bc >= 0 && ca >= 0) triangles.push(a, ab, ca, ab, b, bc, bc, c, ca, ab, bc, ca)
    else {
      // Rotate the triangle so the split edges start at the first corner.
      const [p, q, r, pq, qr] = ca < 0 && ab >= 0 ? [a, b, c, ab, bc]
        : ab < 0 && bc >= 0 ? [b, c, a, bc, ca] : [c, a, b, ca, ab]
      triangles.push(p, pq, r)
      if (qr < 0) triangles.push(pq, q, r)
      else triangles.push(pq, q, qr, pq, qr, r)
    }
  }
  if (!splits.length) return
  for (const [name, attr] of Object.entries(geometry.attributes)) {
    const ArrayType = attr.array.constructor as T.TypedArrayConstructor
    const next = new T.BufferAttribute(new ArrayType((positions.count + splits.length) * attr.itemSize), attr.itemSize, attr.normalized)
    if (attr instanceof T.InterleavedBufferAttribute) {
      for (let i = 0; i < attr.count; i++)
        for (let j = 0; j < attr.itemSize; j++) next.setComponent(i, j, attr.getComponent(i, j))
    } else next.array.set(attr.array)
    const skin = name === 'skinIndex' || name === 'skinWeight'
    splits.forEach(([a, b], i) => {
      for (let j = 0; j < attr.itemSize; j++) {
        const x = attr.getComponent(a, j)
        next.setComponent(positions.count + i, j, skin ? x : (x + attr.getComponent(b, j)) * .5)
      }
    })
    geometry.setAttribute(name, next)
  }
  geometry.setIndex(triangles)
}

export function makeGrasp(model: T.Group, master: boolean, student = !master) {
  model.updateMatrixWorld(true)
  if (student) model.userData.studentGrip = true
  model.traverse(obj => {
    if (!(obj instanceof T.SkinnedMesh)) return
    const geometry = obj.geometry.clone()
    if (student) {
      refineFingerEdges(obj, geometry)
      if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals()
    }
    const base = geometry.getAttribute('position'), normals = geometry.getAttribute('normal')
    const indices = geometry.getAttribute('skinIndex'), weights = geometry.getAttribute('skinWeight')
    const targets: T.BufferAttribute[] = [], normalTargets: T.BufferAttribute[] = []
    for (const side of student ? ['Right', 'Left'] : ['Right']) {
      const hand = model.getObjectByName(side + 'Hand') as T.Bone | undefined
      if (!hand) continue
      const k = obj.skeleton.bones.indexOf(hand)
      if (k < 0) continue
      const across = thumbAxis(master), left = side === 'Left'
      if (left) across.x *= -1
      const palm = v(-across.z, 0, across.x).multiplyScalar(left ? -1 : 1)
      const toHand = obj.skeleton.boneInverses[k].clone().multiply(obj.bindMatrix), fromHand = toHand.clone().invert()
      const raw = v(), point = v(), curl = v(), offsets = new Float32Array(base.count * 3)
      const chart = v(), relaxed = v(), normal = v(), posedNormal = v()
      const pose = student && studentHand(left, left ? .65 : 1)
      const resting = left && studentHand(true, .55)
      const guardOffsets = left ? new Float32Array(base.count * 3) : null
      const guardNormals = left ? new Float32Array(base.count * 3) : null
      const guard = v(), guardNormal = v()
      const toChart = new T.Matrix4().makeBasis(across, v(0, 1, 0), palm).transpose().multiply(toHand)
      const fromChart = toChart.clone().invert(), normalOffsets = student ? new Float32Array(base.count * 3) : null
      const tangent = v(), bitangent = v(), along = v(), acrossFace = v()
      const sampleSurface = (deform: ReturnType<typeof studentHand>, weight: number, dest: T.Vector3, face: T.Vector3) => {
        const warp = (p: T.Vector3) => {
          chart.copy(p).applyMatrix4(toChart)
          return deform(chart, p).lerp(chart, 1 - weight).applyMatrix4(fromChart)
        }
        warp(dest.copy(raw))
        warp(along.copy(raw).addScaledVector(tangent, .0001)).sub(dest)
        warp(acrossFace.copy(raw).addScaledVector(bitangent, .0001)).sub(dest)
        face.crossVectors(along, acrossFace).normalize()
      }
      for (let i = 0; i < base.count; i++) {
        let weight = 0
        for (let j = 0; j < 4; j++) if (indices.getComponent(i, j) === k) weight += weights.getComponent(i, j)
        if (weight < .01) continue
        raw.fromBufferAttribute(base, i)
        point.copy(raw).applyMatrix4(toHand)
        if (pose && normalOffsets) {
          if (point.y <= (left ? 4.75 : 3.5)) continue
          normal.fromBufferAttribute(normals, i).normalize()
          tangent.set(1, 0, 0)
          if (Math.abs(normal.x) > .8) tangent.set(0, 1, 0)
          tangent.cross(normal).normalize()
          bitangent.crossVectors(normal, tangent)
          sampleSurface(pose, weight, curl, posedNormal)
          if (resting) {
            // Bake the relaxed palm into the shared bind geometry. The existing
            // relaxLeft channel adds the last ten percent through action changes.
            sampleSurface(resting, weight, relaxed, normal)
            base.setXYZ(i, relaxed.x, relaxed.y, relaxed.z)
            normals.setXYZ(i, normal.x, normal.y, normal.z)
            if (guardOffsets && guardNormals) {
              sampleSurface(studentGuard, weight, guard, guardNormal)
              guard.sub(relaxed).toArray(guardOffsets, i * 3)
              guardNormal.sub(normal).toArray(guardNormals, i * 3)
            }
            raw.copy(relaxed)
          }
          curl.sub(raw).toArray(offsets, i * 3)
          posedNormal.sub(normal).toArray(normalOffsets, i * 3)
        } else {
          const length = point.y - 7.05
          if (length <= 0) continue
          const thumb = T.MathUtils.smoothstep(point.dot(across), 4.6, 7.4)
          const radius = 3.05 + .86 * thumb
          const turn = Math.min(length / radius, 3.8 - .94 * thumb)
          curl.copy(point).addScaledVector(palm, radius * (1 - Math.cos(turn)))
          curl.y = 7.05 + radius * Math.sin(turn)
          curl.lerp(point, 1 - weight).applyMatrix4(fromHand).sub(raw).toArray(offsets, i * 3)
        }
      }
      const target = new T.Float32BufferAttribute(offsets, 3)
      target.name = left ? 'relaxLeft' : 'graspRight'
      targets.push(target)
      if (normalOffsets) normalTargets.push(new T.Float32BufferAttribute(normalOffsets, 3))
      if (guardOffsets && guardNormals) {
        const ready = new T.Float32BufferAttribute(guardOffsets, 3)
        ready.name = 'guardLeft'
        targets.push(ready)
        normalTargets.push(new T.Float32BufferAttribute(guardNormals, 3))
      }
    }
    if (!targets.length) { geometry.dispose(); return }
    geometry.morphTargetsRelative = true
    geometry.morphAttributes.position = targets
    if (normalTargets.length) {
      geometry.morphAttributes.normal = normalTargets
      // Derive the normal map's tangent frame from the posed surface and UVs.
      geometry.deleteAttribute('tangent')
    }
    obj.geometry = geometry
    obj.updateMorphTargets()
  })
}

// A small patch of the original skinned back supplies the standoff as the belt
// twists under the shoulder. Indices are discovered in bind space so UV seams,
// index reordering and the extra grasp vertices do not change the fit.
function backPlate(model: T.Group, carrier: T.Group) {
  const body = model.getObjectByProperty('isSkinnedMesh', true) as T.SkinnedMesh | undefined
  const steel = carrier.getObjectByName('gripPoint')?.parent
  if (!body || !(steel instanceof T.Mesh) || !body.geometry.index) return
  const bones = body.skeleton.bones, waist = bones.findIndex(b => b.name === 'Spine02')
  if (waist < 0) return
  const bind = body.skeleton.boneInverses[waist].clone().multiply(body.bindMatrix)
  const pos = body.geometry.getAttribute('position'), joints = body.geometry.getAttribute('skinIndex')
  const weights = body.geometry.getAttribute('skinWeight'), torso = bones.map(b => /^(Hips|Spine.*)$/.test(b.name))
  const samples: { index: number; point: T.Vector3 }[] = [], vertices = new Map<number, T.Vector3>()
  const p = v()
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(bind)
    if (Math.abs(p.x) > 19 || p.y < -23 || p.y > 20 || p.z > -2) continue
    let weight = 0
    for (let j = 0; j < 4; j++) if (torso[joints.getComponent(i, j)]) weight += weights.getComponent(i, j)
    if (weight < .5) continue
    const point = v()
    samples.push({ index: i, point })
    vertices.set(i, point)
  }
  const faces: [T.Vector3, T.Vector3, T.Vector3][] = [], ix = body.geometry.index
  for (let j = 0; j < ix.count; j += 3) {
    const a = vertices.get(ix.getX(j)), b = vertices.get(ix.getX(j + 1)), c = vertices.get(ix.getX(j + 2))
    if (a && b && c) faces.push([a, b, c])
  }
  const base = .24, end = .80, pitch = .025
  const slices: T.Vector3[][] = Array.from({ length: Math.ceil((end - base) / pitch) }, () => [])
  const toCarrier = carrier.matrixWorld.clone().invert().multiply(steel.matrixWorld)
  const blade = steel.geometry.getAttribute('position')
  const bladeBounds = new T.Box3()
  for (let i = 0; i < blade.count; i++) {
    p.fromBufferAttribute(blade, i).applyMatrix4(toCarrier)
    if (p.y < base || p.y > end || p.z > 0) continue
    slices[Math.floor((p.y - base) / pitch)].push(p.clone())
    bladeBounds.expandByPoint(p)
  }
  const toBlade = new T.Matrix4()
  return (frame: T.Matrix4) => {
    toBlade.copy(frame).invert().multiply(body.matrixWorld)
    for (const { index, point } of samples) body.getVertexPosition(index, point).applyMatrix4(toBlade)
    let gap = Infinity
    for (const [a, b, c] of faces) {
      const x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x)
      const y0 = Math.min(a.y, b.y, c.y), y1 = Math.max(a.y, b.y, c.y)
      if (x1 < bladeBounds.min.x || x0 > bladeBounds.max.x || y1 < base || y0 > end) continue
      const abx = b.x - a.x, aby = b.y - a.y, acx = c.x - a.x, acy = c.y - a.y
      const det = abx * acy - aby * acx
      if (Math.abs(det) < 1e-12) continue
      const last = Math.min(slices.length - 1, Math.floor((y1 - base) / pitch))
      for (let k = Math.max(0, Math.floor((y0 - base) / pitch)); k <= last; k++) {
        for (const point of slices[k]) {
          if (point.x < x0 || point.x > x1 || point.y < y0 || point.y > y1) continue
          const dx = point.x - a.x, dy = point.y - a.y
          const u = (dx * acy - dy * acx) / det, v = (abx * dy - aby * dx) / det
          if (u >= 0 && v >= 0 && u + v <= 1) gap = Math.min(gap, point.z - (a.z + u * (b.z - a.z) + v * (c.z - a.z)))
        }
      }
    }
    return gap
  }
}

export class WeaponSocket {
  readonly handSocket = new T.Group()
  readonly spineSocket = new T.Group()
  private hand: T.Object3D
  private elbow: T.Object3D
  private spine: T.Object3D
  private hips?: T.Object3D
  private neck: T.Object3D
  private left: T.Object3D
  private right: T.Object3D
  private thumb: T.Vector3
  private palm: T.Vector3
  private origin = v()
  private fore = v()
  private axis = v()
  private edge = v()
  private normal = v()
  private temp = v()
  private other = v()
  private frame = new T.Matrix4()
  private across = v()
  private backGap?: ReturnType<typeof backPlate>
  private carried = false
  private wristAdjusted = false
  private sampledWrist = new T.Quaternion()
  private wristTurn = new T.Quaternion()
  private parentTurn = new T.Quaternion()
  restoreCarry() {
    if (this.wristAdjusted) this.hand.quaternion.copy(this.sampledWrist)
    this.wristAdjusted = false
  }
  constructor(
    private model: T.Group,
    master: boolean
  ) {
    this.hand = model.getObjectByName('RightHand')!
    this.elbow = model.getObjectByName('RightForeArm')!
    this.spine = model.getObjectByName('Spine')!
    this.hips = model.getObjectByName('Hips')
    this.neck = model.getObjectByName('neck')!
    this.left = model.getObjectByName('LeftArm')!
    this.right = model.getObjectByName('RightArm')!
    this.thumb = thumbAxis(master)
    this.palm = v(-this.thumb.z, 0, this.thumb.x)
    this.handSocket.name = 'weaponSocket'
    this.spineSocket.name = 'backSocket'
    this.handSocket.matrixAutoUpdate = this.spineSocket.matrixAutoUpdate = false
    this.hand.add(this.handSocket)
    this.spine.add(this.spineSocket)
  }
  pose(carrier: T.Group, id: Weapon, onBack: boolean, restFloor?: number, carried = false) {
    const fittedHand = id === 'W01' && this.model.userData.studentGrip
    this.carried = !onBack && (carried || fittedHand === true)
    const socket = onBack ? this.spineSocket : this.handSocket,
      bone = socket.parent!
    if (carrier.parent !== socket) socket.add(carrier)
    this.model.updateWorldMatrix(true, true)
    let clearance = 0
    if (onBack && id === 'W01' && this.hips) {
      const up = this.neck.getWorldPosition(this.fore).sub(this.hips.getWorldPosition(this.temp)).normalize()
      const right = this.right.getWorldPosition(this.temp), rightHeight = right.y
      const left = this.left.getWorldPosition(this.other)
      const across = this.across.subVectors(left, right).projectOnPlane(up).normalize()
      this.spine.getWorldPosition(this.origin)
      const lift = left.lerp(right, .5).sub(this.origin).dot(up)
      const raised = T.MathUtils.smoothstep(lift, -.02, .02)
      const back = this.normal.crossVectors(up, across).normalize()
      this.origin.addScaledVector(across, -.12).addScaledVector(up, .012).addScaledVector(back, .22)
      // C01's rear collar stands 12.2 cm proud of the belt over a 33 cm rise in bind pose.
      // Follow that dressed back plane; the blade departs from it by five degrees.
      const dorsal = up.addScaledVector(back, .37).normalize()
      const rear = this.other.crossVectors(dorsal, across).normalize()
      const slope = T.MathUtils.degToRad(35 - 4 * raised)
      this.axis.copy(dorsal).multiplyScalar(-Math.cos(slope)).addScaledVector(across, Math.sin(slope))
        .addScaledVector(rear, Math.tan(T.MathUtils.degToRad(5))).normalize()
      // The guard rolls out past the upper arm as the clavicles rise during the stride.
      this.edge.crossVectors(this.axis, rear).normalize().applyAxisAngle(this.axis, T.MathUtils.degToRad(18 + 8 * raised))
      if (this.axis.y < -.1 && this.origin.y < rightHeight + .013)
        this.origin.addScaledVector(this.axis, (rightHeight + .013 - this.origin.y) / this.axis.y)
      this.backGap ??= backPlate(this.model, carrier)
      clearance = .060 - .002 * raised
    } else if (onBack) {
      const up = this.neck.getWorldPosition(this.temp).sub(this.spine.getWorldPosition(this.other)).normalize()
      this.right.getWorldPosition(this.origin)
      const across = this.left.getWorldPosition(this.other).sub(this.origin).normalize()
      const front = this.normal.crossVectors(across, up).normalize()
      this.origin.addScaledVector(up, .02).addScaledVector(front, -.145)
      this.axis.copy(up).multiplyScalar(-.82).addScaledVector(across, .56).normalize()
      this.edge.crossVectors(this.axis, front).normalize()
    } else {
      const wrist = this.hand.getWorldPosition(this.temp)
      this.fore.copy(wrist).sub(this.elbow.getWorldPosition(this.other)).normalize()
      this.axis.copy(this.thumb).transformDirection(this.hand.matrixWorld)
      // Keep the fitted handle fixed in the hand across the carry/cut blend.
      // At the wrist limit, correct just the excess angle in the sampled pose.
      if (this.carried && this.axis.dot(this.fore) < 0) {
        this.sampledWrist.copy(this.hand.quaternion)
        this.wristAdjusted = true
        this.edge.copy(this.axis).projectOnPlane(this.fore)
        if (this.edge.lengthSq() < .0001) this.edge.copy(this.palm).transformDirection(this.hand.matrixWorld)
        this.edge.projectOnPlane(this.fore).normalize()
        this.wristTurn.setFromUnitVectors(this.axis, this.edge).multiply(this.hand.getWorldQuaternion(this.parentTurn))
        this.hand.quaternion.copy(this.hand.parent!.getWorldQuaternion(this.parentTurn).invert().multiply(this.wristTurn))
        this.hand.updateWorldMatrix(false, true)
        this.axis.copy(this.thumb).transformDirection(this.hand.matrixWorld)
      }
      this.origin.copy(this.palm).multiplyScalar(gripDepth)
      this.origin.y = gripY
      this.hand.localToWorld(this.origin)
      this.origin.sub(wrist).clampLength(0, 0.075).add(wrist)
      if (!this.carried) this.axis.projectOnPlane(this.fore).normalize()
      if (id === 'W02') {
        // The T-handle lies across the palm. The shaft plants beneath it.
        this.edge.copy(this.axis).setY(0).normalize()
        this.axis.set(0, 1, 0)
      } else if (restFloor !== undefined) {
        const down = T.MathUtils.clamp(
          (this.origin.y - restFloor - 0.04) /
            (carrier
              .getObjectByName('tipPoint')
              ?.getWorldPosition(this.temp)
              .distanceTo(carrier.getObjectByName('gripPoint')!.getWorldPosition(this.other)) || 1.1),
          0.25,
          0.995
        )
        this.axis
          .copy(this.fore)
          .setY(0)
          .normalize()
          .multiplyScalar(Math.sqrt(1 - down * down))
        this.axis.y = -down
        this.edge.copy(this.fore).projectOnPlane(this.axis).normalize()
      } else if (fittedHand) {
        this.edge.set(0, 1, 0).transformDirection(this.hand.matrixWorld)
      } else {
        this.edge.copy(this.fore)
      }
    }
    this.normal.crossVectors(this.edge, this.axis).normalize()
    this.edge.crossVectors(this.axis, this.normal).normalize()
    this.frame.makeBasis(this.edge, this.axis, this.normal).setPosition(this.origin)
    if (clearance && this.backGap) {
      const gap = this.backGap(this.frame)
      if (Number.isFinite(gap))
        this.frame.setPosition(this.origin.addScaledVector(this.normal, T.MathUtils.clamp(clearance - gap, -.12, .12)))
    }
    // Our frame is in metres. Inverting the actual parent removes its animated orientation
    // and centimetre scale before the socket is evaluated as a real child of the wrist.
    socket.matrix.copy(bone.matrixWorld).invert().multiply(this.frame)
    socket.matrixWorldNeedsUpdate = true
    socket.updateWorldMatrix(false, true)
  }
  measure(carrier: T.Group, id: Weapon) {
    const grip = carrier.getObjectByName('gripPoint'),
      tip = carrier.getObjectByName('tipPoint')
    if (!grip || !tip) return null
    const wrist = this.hand.getWorldPosition(v()),
      elbow = this.elbow.getWorldPosition(v())
    const origin = grip.getWorldPosition(v()),
      end = tip.getWorldPosition(v())
    const length = end.clone().sub(origin).normalize()
    const forearm = wrist.clone().sub(elbow).normalize()
    const thumb = this.thumb.clone().transformDirection(this.hand.matrixWorld)
    if (!this.carried) thumb.projectOnPlane(forearm).normalize()
    const center = carrier.getObjectByName('bladeCenter'),
      edge = carrier.getObjectByName('cuttingEdge')
    const outward =
      center && edge
        ? edge.getWorldPosition(v()).sub(center.getWorldPosition(v())).projectOnPlane(length).normalize()
        : null
    return {
      id,
      parent: carrier.parent?.parent?.name,
      carried: this.carried,
      onBack: carrier.parent === this.spineSocket,
      tipHeightAboveWrist: end.y - wrist.y,
      wrist: wrist.toArray(),
      grip: origin.toArray(),
      tip: end.toArray(),
      distance: origin.distanceTo(wrist),
      axisForearmDot: length.dot(forearm),
      tipThumbDot: length.dot(thumb),
      edgeForearmDot: outward?.dot(forearm)
    }
  }
}
