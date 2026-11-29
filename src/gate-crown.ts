import * as T from 'three'

// The delivered P02 contains the entire arch in one indexed mesh. Keep the roof
// triangles in their authored coordinates so both eaves retain their baked UVs.
export function gateCrown(source: T.Object3D, stone: T.Texture, width: number, height: number) {
  const group = new T.Group(),
    roof = new T.Group()
  group.name = '镇渊盘龙门楼'
  source.updateWorldMatrix(true, true)
  const bounds = new T.Box3().setFromObject(source)
  const seam = T.MathUtils.lerp(bounds.min.y, bounds.max.y, 0.59)
  source.traverse((node) => {
    if (!(node instanceof T.Mesh)) return
    const geom = node.geometry as T.BufferGeometry,
      indices = geom.index
    const pos = geom.getAttribute('position')
    const p = new T.Vector3(),
      keep = []
    for (let i = 0; i < (indices?.count ?? pos.count); i += 3) {
      const triangle = [0, 1, 2].map((j) => (indices ? indices.getX(i + j) : i + j))
      if (triangle.every((j) => p.fromBufferAttribute(pos, j).applyMatrix4(node.matrixWorld).y >= seam))
        keep.push(...triangle)
    }
    if (!keep.length) return
    const cropped = geom.clone()
    cropped.setIndex(keep)
    const surface = cropped.toNonIndexed()
    cropped.dispose()
    surface.applyMatrix4(node.matrixWorld)
    surface.computeBoundingBox()
    surface.computeBoundingSphere()
    const finish = (material: T.Material) => {
      const m = material.clone()
      if (m instanceof T.MeshStandardMaterial) {
        m.color.multiply(new T.Color(0.65, 0.56, 0.4))
        m.roughness = 0.86
        m.metalness = 0.23
      }
      return m
    }
    const mesh = new T.Mesh(
      surface,
      Array.isArray(node.material) ? node.material.map(finish) : finish(node.material)
    )
    mesh.castShadow = mesh.receiveShadow = true
    roof.add(mesh)
  })
  const box = new T.Box3().setFromObject(roof),
    size = box.getSize(new T.Vector3()),
    center = box.getCenter(new T.Vector3())
  if (!box.isEmpty()) {
    const scaled = new T.Group()
    roof.position.set(-center.x, -box.min.y, -center.z)
    scaled.add(roof)
    scaled.scale.set(width / size.x, 4.4 / size.y, 5.1 / size.z)
    scaled.position.y = height + 1.14
    group.add(scaled)
  }
  const geom = new T.BoxGeometry(1, 1, 1)
  const basalt = new T.MeshStandardMaterial({ map: stone, color: 0x625a50, roughness: 0.9, metalness: 0.08 })
  const bronze = new T.MeshStandardMaterial({ color: 0x8d7044, roughness: 0.68, metalness: 0.47 })
  function crossbar(w: number, h: number, d: number, y: number, material: T.Material) {
    const beam = new T.Mesh(geom, material)
    beam.scale.set(w, h, d)
    beam.position.y = y
    beam.castShadow = beam.receiveShadow = true
    group.add(beam)
    return beam
  }
  crossbar(15.7, 1.18, 2.32, height + 0.49, basalt)
  crossbar(16.3, 0.16, 2.56, height + 0.01, bronze)
  crossbar(16.6, 0.26, 2.67, height + 1.04, basalt)
  // Pairs of stepped brackets carry the weight from the eaves into both piers.
  for (const x of [-6.72, -3.4, 0, 3.4, 6.72]) {
    const bracket = crossbar(1.32, 0.28, 2.72, height + 0.75, bronze)
    bracket.position.x = x
    for (const dir of [-1, 1]) {
      const arm = crossbar(0.68, 0.19, 2.45, height + 0.55, bronze)
      arm.position.x = x + dir * 0.35
      arm.rotation.z = dir * 0.4
    }
  }
  return group
}
