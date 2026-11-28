import * as T from 'three'

export const iron = 0x222c3b,
  slate = 0x3c5062,
  steel = 0x738393,
  gold = 0xc49a5c,
  pale = 0xe4c58c,
  ebony = 0x131b29
export const oxblood = 0x851f36,
  silver = 0xcad3d7
const palette = new Map<string, T.Material>()
const packedMetal = new T.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.43,
  metalness: 0.48,
  flatShading: true,
  side: T.DoubleSide
})
const weathered = packedMetal.clone()
weathered.onBeforeCompile = (s) => {
  s.vertexShader =
    'varying vec3 stoneP;\n' +
    s.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nstoneP=(modelMatrix*vec4(transformed,1.)).xyz;'
    )
  s.fragmentShader =
    'varying vec3 stoneP;\n' +
    s.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
    vec3 p=stoneP;float seam=abs(sin(p.y*3.1+p.x*.53+sin(p.z*1.2+p.y*.62)*1.9));
    float grain=fract(sin(dot(floor(p*11.),vec3(72.13,13.7,51.1)))*4216.37);
    float band=.5+.5*sin(p.y*1.83+sin(p.x*.6+p.z*.65)*2.7);
    diffuseColor.rgb*=.65+.19*grain+.23*band;
    diffuseColor.rgb+=vec3(.029,.026,.021)*(1.-smoothstep(.014,.053,seam))*(.5+.5*band);
  `
    )
}
const packedLight = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
export function paint(hex: number, emit = false) {
  const key = hex + '-' + emit
  if (!palette.has(key)) {
    const m = emit
      ? new T.MeshBasicMaterial({ color: hex })
      : new T.MeshStandardMaterial({ color: hex, roughness: 0.43, metalness: 0.48, flatShading: true })
    m.userData.glow = emit
    palette.set(key, m)
  }
  return palette.get(key)!
}
export function piece(
  parent: T.Object3D,
  geo: T.BufferGeometry,
  color: number,
  x = 0,
  y = 0,
  z = 0,
  emit = false
) {
  const m = new T.Mesh(geo, paint(color, emit))
  m.position.set(x, y, z)
  parent.add(m)
  return m
}
const cube = new T.BoxGeometry(1, 1, 1)
export function box(
  parent: T.Object3D,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  c: number,
  emit = false
) {
  const m = piece(parent, cube, c, x, y, z, emit)
  m.scale.set(w, h, d)
  return m
}
const cylinders = new Map<number, T.CylinderGeometry>()
export function rod(
  parent: T.Object3D,
  a: number[],
  b: number[],
  r: number,
  c: number,
  emit = false,
  sides = 6
) {
  if (!cylinders.has(sides)) cylinders.set(sides, new T.CylinderGeometry(1, 1, 1, sides))
  const av = new T.Vector3(...a),
    bv = new T.Vector3(...b),
    delta = bv.clone().sub(av)
  const m = piece(parent, cylinders.get(sides)!, c)
  m.material = paint(c, emit)
  m.position.copy(av).lerp(bv, 0.5)
  m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), delta.clone().normalize())
  m.scale.set(r, delta.length(), r)
  return m
}
export type Section = [number, number, number, number?]
export function shell(
  parent: T.Object3D,
  sections: Section[],
  sides: number,
  color: number,
  x = 0,
  y = 0,
  z = 0,
  emit = false,
  spin = Math.PI / 4
) {
  const v: number[] = []
  const pt = (row: Section, j: number) => [
    Math.sin((j * Math.PI * 2) / sides + spin) * row[1],
    row[0],
    Math.cos((j * Math.PI * 2) / sides + spin) * row[2] + (row[3] || 0)
  ]
  for (let i = 0; i < sections.length - 1; i++)
    for (let j = 0; j < sides; j++) {
      const a = pt(sections[i], j),
        b = pt(sections[i], j + 1),
        c = pt(sections[i + 1], j + 1),
        d = pt(sections[i + 1], j)
      v.push(...a, ...b, ...d, ...b, ...c, ...d)
    }
  for (let j = 1; j < sides - 1; j++)
    v.push(
      ...pt(sections[0], 0),
      ...pt(sections[0], j + 1),
      ...pt(sections[0], j),
      ...pt(sections.at(-1)!, 0),
      ...pt(sections.at(-1)!, j),
      ...pt(sections.at(-1)!, j + 1)
    )
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(v, 3))
  geo.computeVertexNormals()
  return piece(parent, geo, color, x, y, z, emit)
}
export function plate(
  parent: T.Object3D,
  points: number[][],
  depth: number,
  color: number,
  x = 0,
  y = 0,
  z = 0,
  emit = false
) {
  const shape = new T.Shape(points.map((p) => new T.Vector2(p[0], p[1])))
  const geo = new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 })
  return piece(parent, geo, color, x, y, z, emit)
}
export function ring(
  parent: T.Object3D,
  x: number,
  y: number,
  z: number,
  r: number,
  width: number,
  color: number,
  plane: 'xy' | 'xz' = 'xy',
  emit = false,
  segments = 64
) {
  const o = piece(parent, new T.TorusGeometry(r, width, 5, segments), color, x, y, z, emit)
  if (plane === 'xz') o.rotation.x = Math.PI / 2
  return o
}
export function rng(seed: number) {
  let n = seed >>> 0
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return n / 4294967296
  }
}
export function group(parent?: T.Object3D) {
  const g = new T.Group()
  parent?.add(g)
  return g
}
// Bake rigid ornaments into two draws. For a figure, each vertex follows its articulated bone.
export function bake(root: T.Group, bones?: T.Bone[]) {
  root.updateWorldMatrix(true, true)
  const inv = root.matrixWorld.clone().invert(),
    toRoot = new T.Matrix4(),
    normalMat = new T.Matrix3(),
    v = new T.Vector3()
  const parts = [0, 1].map(() => ({
    pos: [] as number[],
    nor: [] as number[],
    col: [] as number[],
    joint: [] as number[],
    weight: [] as number[]
  }))
  const remove: T.Mesh[] = []
  root.traverse((obj) => {
    if (!(obj instanceof T.Mesh) || obj instanceof T.SkinnedMesh || Array.isArray(obj.material)) return
    const part = parts[obj.material.userData.glow ? 1 : 0],
      color = (obj.material as T.MeshBasicMaterial).color
    const geo = obj.geometry,
      index = geo.index,
      positions = geo.getAttribute('position'),
      normals = geo.getAttribute('normal')
    if (!positions || !normals) return
    toRoot.multiplyMatrices(inv, obj.matrixWorld)
    normalMat.getNormalMatrix(toRoot)
    let node: T.Object3D | null = obj.parent
    while (bones && node && !(node instanceof T.Bone)) node = node.parent
    const bi = bones && node ? Math.max(0, bones.indexOf(node as T.Bone)) : 0
    for (let k = 0; k < (index?.count ?? positions.count); k++) {
      const j = index ? index.getX(k) : k
      v.fromBufferAttribute(positions, j).applyMatrix4(toRoot)
      part.pos.push(v.x, v.y, v.z)
      v.fromBufferAttribute(normals, j).applyMatrix3(normalMat).normalize()
      part.nor.push(v.x, v.y, v.z)
      part.col.push(color.r, color.g, color.b)
      if (bones) {
        part.joint.push(bi, 0, 0, 0)
        part.weight.push(1, 0, 0, 0)
      }
    }
    remove.push(obj)
  })
  for (const m of remove) m.removeFromParent()
  const skeleton = bones ? new T.Skeleton(bones) : null
  return parts.map((p, i) => {
    if (!p.pos.length) return null
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(p.pos, 3))
    g.setAttribute('normal', new T.Float32BufferAttribute(p.nor, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(p.col, 3))
    if (skeleton) {
      g.setAttribute('skinIndex', new T.Uint16BufferAttribute(p.joint, 4))
      g.setAttribute('skinWeight', new T.Float32BufferAttribute(p.weight, 4))
      const mesh = new T.SkinnedMesh(g, i ? packedLight : packedMetal)
      root.add(mesh)
      mesh.bind(skeleton, root.matrixWorld)
      mesh.frustumCulled = false
      return mesh
    }
    const mesh = new T.Mesh(g, i ? packedLight : weathered)
    g.computeBoundingSphere()
    root.add(mesh)
    return mesh
  })
}
