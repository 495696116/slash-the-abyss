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
export function thumbAxis(master: boolean) {
  return master ? v(-0.923, 0, 0.385).normalize() : v(-0.414, 0, 0.91).normalize()
}
const gripY = 6.15, gripDepth = 2.15 // centimetres in the native wrist frame
export function makeGrasp(model: T.Group, master: boolean, student = false) {
  model.updateMatrixWorld(true)
  model.traverse(obj => {
    if (!(obj instanceof T.SkinnedMesh)) return
    const geometry = obj.geometry.clone(), base = geometry.getAttribute('position')
    const indices = geometry.getAttribute('skinIndex'), weights = geometry.getAttribute('skinWeight')
    const targets: T.BufferAttribute[] = []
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
      for (let i = 0; i < base.count; i++) {
        let weight = 0
        for (let j = 0; j < 4; j++) if (indices.getComponent(i, j) === k) weight += weights.getComponent(i, j)
        if (weight < .01) continue
        raw.fromBufferAttribute(base, i)
        point.copy(raw).applyMatrix4(toHand)
        const length = point.y - 7.05
        if (length <= 0) continue
        const lateral = point.dot(across), depth = point.dot(palm)
        if (student && !left) {
          // C01 has no finger joints. Its four tips lie at different lengths across the wrist.
          // Curl their pads around the same cylinder as W01, then bring the thumb over the index.
          const fingerLength = 11.9 - 1.13 * Math.max(-lateral, 0) - .32 * Math.max(lateral, 0)
          const u = T.MathUtils.clamp(length / fingerLength, 0, 1.04), angle = .55 + 3.56 * u
          const radius = 2.30 - T.MathUtils.clamp(depth - (1.05 - .86 * lateral), -1.3, 1.3) * .38
          const thumb = T.MathUtils.smoothstep(lateral, 2.7, 4.1) * T.MathUtils.smoothstep(depth, 2.8, 5.6)
          const blend = T.MathUtils.smoothstep(length, 0, 3.5)
          const y = T.MathUtils.lerp(gripY + radius * Math.sin(angle), gripY + .3, thumb)
          const z = T.MathUtils.lerp(gripDepth - radius * Math.cos(angle), gripDepth + 2.15, thumb)
          curl.copy(across).multiplyScalar(T.MathUtils.lerp(lateral * (1 - .08 * u), 2.4, thumb))
            .addScaledVector(palm, z).setY(y).lerp(point, 1 - blend)
        } else {
          const thumb = T.MathUtils.smoothstep(lateral, 4.6, 7.4)
          const radius = left ? 12.2 : 3.05 + .86 * thumb
          const turn = Math.min(length / radius, left ? .88 : 3.8 - .94 * thumb)
          curl.copy(point).addScaledVector(palm, radius * (1 - Math.cos(turn)))
          if (left) curl.addScaledVector(across, -.15 * lateral * T.MathUtils.smoothstep(length, 0, 10))
          curl.y = 7.05 + radius * Math.sin(turn)
        }
        curl.lerp(point, 1 - weight).applyMatrix4(fromHand).sub(raw).toArray(offsets, i * 3)
      }
      const target = new T.Float32BufferAttribute(offsets, 3)
      target.name = left ? 'relaxLeft' : 'graspRight'
      targets.push(target)
    }
    if (!targets.length) { geometry.dispose(); return }
    geometry.morphTargetsRelative = true
    geometry.morphAttributes.position = targets
    obj.geometry = geometry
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
    this.carried = carried && !onBack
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
      this.axis.copy(this.thumb).transformDirection(this.hand.matrixWorld)
      // A roll or interrupted cut can blend through an inverted wrist for a single frame.
      if (this.carried && this.axis.dot(this.fore) < -.075) {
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
