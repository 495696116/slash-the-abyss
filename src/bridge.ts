import * as T from 'three'
import { bake, box, piece, rod } from './art'
import { bridgeNorth, bridgeSouth, centerX, groundY, roadWidth } from './route'
import { texture, type AssetMap } from './library'

function stoneMesh(group: T.Group, uvScale: number, base: T.ColorRepresentation) {
  const mesh = bake(group)[0]!
  const geometry = mesh.geometry,
    positions = geometry.getAttribute('position'),
    uv: number[] = []
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3()
  for (let k = 0; k < positions.count; k += 3) {
    a.fromBufferAttribute(positions, k)
    b.fromBufferAttribute(positions, k + 1)
    c.fromBufferAttribute(positions, k + 2)
    const n = b.sub(a).cross(c.sub(a)).normalize()
    const x = Math.abs(n.x),
      y = Math.abs(n.y),
      z = Math.abs(n.z)
    for (let j = 0; j < 3; j++) {
      a.fromBufferAttribute(positions, k + j)
      if (y > x && y > z) uv.push(a.x * uvScale, a.z * uvScale)
      else if (x > z) uv.push(a.z * uvScale, a.y * uvScale)
      else uv.push(a.x * uvScale, a.y * uvScale)
    }
  }
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  const mat = new T.MeshStandardMaterial({ color: base, metalness: 0.025, roughness: 0.86 })
  mesh.material = mat
  mesh.receiveShadow = mesh.castShadow = true
  return mat
}
export class Bridge {
  root = new T.Group()
  private rock: T.MeshStandardMaterial
  private floor: T.MeshStandardMaterial
  constructor() {
    const arches = new T.Group(),
      dress = new T.Group(),
      iron = new T.Group()
    const link = new T.TorusGeometry(0.066, 0.014, 5, 12)
    for (const side of [-1, 1]) {
      for (let span = 0; span < 3; span++) {
        const cz = 10.55 - 9.7 * span,
          x = centerX(cz) + side * (roadWidth(cz) - 0.05),
          y = groundY(x, cz)
        const shape = new T.Shape()
        shape.moveTo(-4.92, -20)
        shape.lineTo(-4.92, 0.04)
        shape.lineTo(4.92, 0.04)
        shape.lineTo(4.92, -20)
        shape.lineTo(4.14, -20)
        shape.lineTo(4.14, -4.1)
        shape.absellipse(0, -4.1, 4.14, 3.24, 0, Math.PI, false, 0)
        shape.lineTo(-4.14, -20)
        shape.closePath()
        const arch = piece(
          arches,
          new T.ExtrudeGeometry(shape, { depth: 0.76, bevelEnabled: false, curveSegments: 22 }),
          0x7d8181,
          x - 0.38,
          y - 0.23,
          cz
        )
        arch.rotation.y = Math.PI * 0.5
        for (let j = 0; j < 19; j++) {
          const start = (j * Math.PI) / 19 + 0.007,
            end = ((j + 1) * Math.PI) / 19 - 0.007
          const voussoir = new T.Shape()
          voussoir.moveTo(4.13 * Math.cos(start), 3.24 * Math.sin(start))
          voussoir.lineTo(4.62 * Math.cos(start), 3.75 * Math.sin(start))
          voussoir.lineTo(4.62 * Math.cos(end), 3.75 * Math.sin(end))
          voussoir.lineTo(4.13 * Math.cos(end), 3.24 * Math.sin(end))
          voussoir.closePath()
          const block = piece(
            dress,
            new T.ExtrudeGeometry(voussoir, {
              depth: 0.13,
              bevelEnabled: true,
              bevelThickness: 0.012,
              bevelSize: 0.012,
              bevelSegments: 1
            }),
            0xb0a797,
            x + side * 0.41,
            y - 4.33,
            cz
          )
          block.rotation.y = side * Math.PI * 0.5
        }
      }
      for (let j = 0; j <= 15; j++) {
        const z = bridgeSouth - (j * (bridgeSouth - bridgeNorth)) / 15,
          x = centerX(z) + side * (roadWidth(z) - 0.05),
          y = groundY(x, z)
        box(dress, x, y + 0.11, z, 0.49, 0.2, 0.54, 0x818981)
        box(dress, x, y + 0.49, z, 0.34, 0.73, 0.37, 0x878981)
        box(dress, x, y + 0.86, z, 0.4, 0.1, 0.43, 0xb6ad9a)
        const cap = piece(dress, new T.CylinderGeometry(0.195, 0.288, 0.17, 8), 0xbdb3a2, x, y + 0.982, z)
        cap.rotation.y = Math.PI / 8
        const fin = piece(dress, new T.SphereGeometry(0.148, 9, 5), 0xa6a49d, x, y + 1.092, z)
        fin.scale.y = 1.12
        if (j === 15) continue
        const z2 = z - (bridgeSouth - bridgeNorth) / 15,
          x2 = centerX(z2) + side * (roadWidth(z2) - 0.05),
          y2 = groundY(x2, z2)
        rod(dress, [x, y + 0.31, z], [x2, y2 + 0.31, z2], 0.089, 0x9da39c, false, 7)
        const links = 17
        for (let k = 0; k < links; k++) {
          const u = (k + 0.5) / links
          const ring = piece(
            iron,
            link,
            0x53565a,
            T.MathUtils.lerp(x, x2, u),
            T.MathUtils.lerp(y, y2, u) + 0.83 - 0.83 * u * (1 - u),
            T.MathUtils.lerp(z, z2, u)
          )
          ring.rotation.y = Math.PI * 0.5
          ring.rotateX((k % 2) * 1.22)
          ring.scale.set(1.4, 0.72, 1)
        }
      }
    }
    for (let i = 0; i < 35; i++) {
      const z = 18 - i,
        x = centerX(z)
      box(dress, x, groundY(x, z) - 0.37, z, roadWidth(z) * 2.08, 0.69, 1.025, 0x7e8179)
    }
    for (const z of [18.6, 19.6, 20.6, -15.4, -16.5, -17.6, -18.7, -19.8, -20.9])
      box(dress, centerX(z), groundY(0, z) - 0.22, z, roadWidth(z) * 1.64, 0.42, 0.72, 0x8c8c83)
    this.rock = stoneMesh(arches, 0.47, 0x9fa8b2)
    this.floor = stoneMesh(dress, 0.64, 0xa8b1b9)
    const chains = bake(iron)[0]!
    chains.material = new T.MeshStandardMaterial({ color: 0x5b5043, metalness: 0.77, roughness: 0.49 })
    chains.castShadow = true
    this.root.add(arches, dress, iron)
  }
  async load(maps: AssetMap) {
    await Promise.all(
      (
        [
          ['rock', this.rock],
          ['floor', this.floor]
        ] as const
      ).map(async ([type, m]) => {
        const [map, nor, rough] = await Promise.all(
          ['diff', 'nor', 'rough'].map((slot, i) => texture(maps[type + '_' + slot], i === 0))
        )
        m.map = map
        m.normalMap = nor
        m.roughnessMap = rough
        m.normalScale.set(0.76, 0.76)
        m.needsUpdate = true
      })
    )
  }
}
