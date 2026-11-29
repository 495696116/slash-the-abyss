import * as T from 'three'

export type Weapon = 'W01' | 'W02' | 'W03' | 'W04' | 'W05' | 'W06'
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)

// Landmarks are in the delivered GLBs' metre-space. The grip lies at the centre of the
// wrapped handle (at the bronze cross-grip on W02). The independent tip marks live on the mesh.
const profiles = {
  W01: { grip: v(0.008, -0.312, 0), tip: v(0.06, 0.469, 0), height: 1.25 },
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
  const axis = marks.tip.clone().sub(marks.grip).normalize()
  if (marks.bladeCenter && marks.cuttingEdge) {
    const edge = marks.cuttingEdge.clone().sub(marks.bladeCenter).projectOnPlane(axis).normalize()
    const basis = new T.Matrix4().makeBasis(edge, axis, edge.clone().cross(axis))
    handle.quaternion.setFromRotationMatrix(basis).invert()
  } else handle.quaternion.setFromUnitVectors(axis, v(0, id === 'W02' ? -1 : 1, 0))
  handle.add(atGrip)
  return handle
}
// Principal across-finger axes measured from distal vertices weighted to RightHand,
// in each rig's wrist space. Signs point toward the thumb. These rigs have no finger joints.
function thumbAxis(master: boolean) {
  return master ? v(-0.923, 0, 0.385).normalize() : v(-0.414, 0, 0.91).normalize()
}
export function makeGrasp(model: T.Group, master: boolean) {
  model.updateMatrixWorld(true)
  const hand = model.getObjectByName('RightHand')
  if (!hand) return
  const across = thumbAxis(master),
    palm = v(-across.z, 0, across.x),
    point = v(),
    raw = v(),
    curl = v(),
    delta = v()
  model.traverse((obj) => {
    if (!(obj instanceof T.SkinnedMesh)) return
    const k = obj.skeleton.bones.indexOf(hand as T.Bone)
    if (k < 0) return
    const g = obj.geometry.clone(),
      base = g.getAttribute('position'),
      si = g.getAttribute('skinIndex'),
      sw = g.getAttribute('skinWeight')
    const toHand = obj.skeleton.boneInverses[k].clone().multiply(obj.bindMatrix),
      fromHand = toHand.clone().invert()
    const offsets = new Float32Array(base.count * 3)
    for (let i = 0; i < base.count; i++) {
      let weight = 0
      for (let j = 0; j < 4; j++) if (si.getComponent(i, j) === k) weight += sw.getComponent(i, j)
      if (weight < 0.01) continue
      raw.fromBufferAttribute(base, i)
      point.copy(raw).applyMatrix4(toHand)
      const length = point.y - 7.05
      if (length <= 0) continue
      const thumb = T.MathUtils.smoothstep(point.dot(across), 4.6, 7.4)
      const radius = 3.05 + 0.86 * thumb,
        turn = Math.min(length / radius, 3.8 - 0.94 * thumb)
      curl.copy(point).addScaledVector(palm, radius * (1 - Math.cos(turn)))
      curl.y = 7.05 + radius * Math.sin(turn)
      delta.copy(curl).sub(point).multiplyScalar(weight)
      point
        .add(delta)
        .applyMatrix4(fromHand)
        .sub(raw)
        .toArray(offsets, i * 3)
    }
    const target = new T.Float32BufferAttribute(offsets, 3)
    target.name = 'graspRight'
    g.morphTargetsRelative = true
    g.morphAttributes.position = [target]
    obj.geometry = g
    obj.updateMorphTargets()
  })
}

export class WeaponSocket {
  readonly handSocket = new T.Group()
  readonly spineSocket = new T.Group()
  private hand: T.Object3D
  private elbow: T.Object3D
  private spine: T.Object3D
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
  private neutralWrist: T.Quaternion | null = null
  restoreWrist() {
    if (this.neutralWrist) this.hand.quaternion.copy(this.neutralWrist)
    this.neutralWrist = null
  }
  lowerBlade(direction: T.Vector3) {
    this.model.updateWorldMatrix(true, true)
    const fore = this.hand
      .getWorldPosition(this.temp)
      .sub(this.elbow.getWorldPosition(this.other))
      .normalize()
    const thumb = this.thumb
      .clone()
      .transformDirection(this.hand.matrixWorld)
      .projectOnPlane(fore)
      .normalize()
    const desired = direction.clone().projectOnPlane(fore).normalize()
    if (desired.lengthSq() < 0.01) return
    this.neutralWrist = this.hand.quaternion.clone()
    const angle = Math.atan2(thumb.clone().cross(desired).dot(fore), thumb.dot(desired))
    const turn = new T.Quaternion().setFromAxisAngle(fore, angle)
    const world = this.hand.getWorldQuaternion(new T.Quaternion()).premultiply(turn)
    this.hand.quaternion.copy(this.hand.parent!.getWorldQuaternion(turn).invert().multiply(world))
    this.hand.updateWorldMatrix(false, true)
  }
  constructor(
    private model: T.Group,
    master: boolean
  ) {
    this.hand = model.getObjectByName('RightHand')!
    this.elbow = model.getObjectByName('RightForeArm')!
    this.spine = model.getObjectByName('Spine')!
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
  pose(carrier: T.Group, id: Weapon, onBack: boolean, restFloor?: number) {
    const socket = onBack ? this.spineSocket : this.handSocket,
      bone = socket.parent!
    if (carrier.parent !== socket) socket.add(carrier)
    this.model.updateWorldMatrix(true, true)
    if (onBack) {
      const across = this.edge
        .copy(this.left.getWorldPosition(this.temp))
        .sub(this.right.getWorldPosition(this.other))
        .normalize()
      const up = this.axis
        .copy(this.neck.getWorldPosition(this.temp))
        .sub(this.spine.getWorldPosition(this.other))
        .normalize()
      const front = this.normal.crossVectors(across, up).normalize()
      this.origin
        .copy(this.right.getWorldPosition(this.temp))
        .addScaledVector(up, 0.02)
        .addScaledVector(front, -0.145)
      this.axis.copy(up).multiplyScalar(-0.82).addScaledVector(across, 0.56).normalize()
      this.edge.crossVectors(this.axis, front).normalize()
    } else {
      const wrist = this.hand.getWorldPosition(this.temp)
      this.fore.copy(wrist).sub(this.elbow.getWorldPosition(this.other)).normalize()
      this.origin.copy(this.palm).multiplyScalar(2.15)
      this.origin.y = 6.15
      this.hand.localToWorld(this.origin)
      this.origin.sub(wrist).clampLength(0, 0.075).add(wrist)
      this.axis
        .copy(this.thumb)
        .transformDirection(this.hand.matrixWorld)
        .projectOnPlane(this.fore)
        .normalize()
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
      } else {
        this.edge.copy(this.fore)
      }
    }
    this.normal.crossVectors(this.edge, this.axis).normalize()
    this.edge.crossVectors(this.axis, this.normal).normalize()
    this.frame.makeBasis(this.edge, this.axis, this.normal).setPosition(this.origin)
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
    const thumb = this.thumb
      .clone()
      .transformDirection(this.hand.matrixWorld)
      .projectOnPlane(forearm)
      .normalize()
    const center = carrier.getObjectByName('bladeCenter'),
      edge = carrier.getObjectByName('cuttingEdge')
    const outward =
      center && edge
        ? edge.getWorldPosition(v()).sub(center.getWorldPosition(v())).projectOnPlane(length).normalize()
        : null
    return {
      id,
      parent: carrier.parent?.parent?.name,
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
