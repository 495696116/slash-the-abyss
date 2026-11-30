import * as T from 'three'
import { rigHall } from './hall'
import { AbyssGate } from './abyss-gate'
import { SwordWard } from './wards'
import { Bridge } from './bridge'
import { bake, box, piece, rod } from './art'
import { archColumns, centerX, groundY, placements, randomStream, roadWidth } from './route'
import { availableModels, loader, type AssetMap } from './library'
import { environmentClock, terrainY } from './terrain'
import type { World } from './types'

const amber = 0xe8a04e,
  rock = 0x6c7174,
  slate = 0x394650

// A facade can have an open passage. Keep the posts and lintel as separate sight volumes.
function sightBounds(id: string, root: T.Object3D) {
  root.updateWorldMatrix(true, false)
  const box = new T.Box3().setFromObject(root)
  if (id !== 'P02') return [box]
  const lintel = box.clone()
  lintel.min.y += (box.max.y - box.min.y) * 0.60
  return [...archColumns.map(({ x }) => new T.Box3(
    new T.Vector3(x - 0.83, box.min.y, box.min.z),
    new T.Vector3(x + 0.83, lintel.min.y, box.max.z)
  )), lintel]
}

class SightOccluder {
  opacity = 1
  private readonly surfaces
  constructor(readonly bounds: T.Box3[], materials: T.Material[]) {
    this.surfaces = materials.map(material => {
      // The hall's hand-built haze and dust have their own alpha and share the live hall clock.
      const alpha = { value: 1 }
      if (material instanceof T.ShaderMaterial) {
        material.uniforms.sightOpacity = alpha
        material.fragmentShader = 'uniform float sightOpacity;\n' +
          material.fragmentShader.replace(/void\s+main\s*\(\s*\)/, 'void shadeScenery()') +
          '\nvoid main(){shadeScenery();gl_FragColor.a *= sightOpacity;}'
      }
      return { material, alpha, opacity: material.opacity, transparent: material.transparent, depthWrite: material.depthWrite }
    })
  }
  update(blocked: boolean, dt: number) {
    const target = blocked ? 0.25 : 1
    if (this.opacity === target) return
    const next = T.MathUtils.damp(this.opacity, target, blocked ? 15 : 10, dt)
    this.setOpacity(Math.abs(next - target) < 0.002 ? target : next)
  }
  setOpacity(value: number) {
    this.opacity = value
    for (const surface of this.surfaces) {
      const m = surface.material, fading = this.opacity < 1
      surface.alpha.value = this.opacity
      m.opacity = surface.opacity * this.opacity
      m.depthWrite = !fading && surface.depthWrite
      const transparent = fading || surface.transparent
      if (m.transparent !== transparent) {
        m.transparent = transparent
        m.needsUpdate = true
      }
    }
  }
}

function fallback(id: string) {
  const g = new T.Group()
  if (id === 'P01') {
    box(g, 0, 0.1, 0, 0.65, 0.2, 0.65, rock)
    box(g, 0, 0.43, 0, 0.24, 0.58, 0.24, rock)
    box(g, 0, 0.74, 0, 0.61, 0.15, 0.61, rock)
    box(g, 0, 0.99, 0, 0.43, 0.39, 0.43, amber, true)
    for (const x of [-0.23, 0.23]) for (const z of [-0.23, 0.23]) box(g, x, 0.98, z, 0.06, 0.44, 0.06, slate)
    const cap = piece(g, new T.ConeGeometry(0.55, 0.32, 4), slate, 0, 1.34, 0)
    cap.rotation.y = Math.PI / 4
    piece(g, new T.SphereGeometry(0.1, 7, 5), rock, 0, 1.56, 0)
  } else if (id === 'P04') {
    const rd = randomStream(51)
    rod(g, [0, 0, 0], [0.07, 0.65, 0.025], 0.035, 0x4c4844)
    for (let i = 0; i < 39; i++) {
      const u = (i % 10) / 12 + 0.13,
        ang = i * 2.4 + rd(),
        l = (1 - u) * (0.29 + rd() * 0.33),
        x = Math.cos(ang) * l,
        z = Math.sin(ang) * l
      rod(g, [u * 0.07, u * 0.79, 0], [x, u * 0.87 + 0.12, z], 0.008, 0x414850)
      const f = piece(g, new T.IcosahedronGeometry(1, 0), 0x334d50, x, u * 0.9 + 0.14, z)
      f.scale.set(0.095 + l * 0.36, 0.048, l * 0.32 + 0.11)
      const snow = piece(g, new T.IcosahedronGeometry(1, 0), 0x87999c, x, u * 0.9 + 0.17, z)
      snow.scale.set(0.08 + l * 0.22, 0.026, l * 0.26 + 0.09)
    }
  } else if (id === 'P06' || id === 'P05') {
    const r = piece(g, new T.IcosahedronGeometry(1, 1), 0x657078, 0, 0.47, 0)
    r.scale.set(id === 'P05' ? 0.42 : 1, 0.7, 0.64)
    if (id === 'P05') box(g, 0.02, 1.49, 0.05, 0.1, 1.34, 0.055, 0xb2b2a1)
  } else {
    const hall = id === 'P03',
      w = hall ? 1.34 : 1.55
    for (const side of [-1, 1]) {
      box(g, w * side * 0.41, 0.41, 0, 0.12, 0.87, hall ? 0.59 : 0.17, 0x5c5350)
      box(g, w * side * 0.41, 0.08, 0, 0.21, 0.16, hall ? 0.72 : 0.28, rock)
    }
    if (hall) box(g, 0, 0.4, -0.13, w, 0.65, 0.52, 0x3a3130)
    for (let j = 0; j < 2; j++) {
      box(g, 0, 0.75 + j * 0.17, 0, w * (1 - j * 0.2), 0.095, 0.25, 0x645548)
      const roof = new T.Shape()
      roof.moveTo(-w * 0.61, 0.84 + j * 0.17)
      roof.quadraticCurveTo(-w * 0.24, 0.76 + j * 0.17, 0, 0.95 + j * 0.17)
      roof.quadraticCurveTo(w * 0.24, 0.76 + j * 0.17, w * 0.61, 0.84 + j * 0.17)
      roof.lineTo(w * 0.56, 0.78 + j * 0.17)
      roof.lineTo(0, 0.86 + j * 0.17)
      roof.lineTo(-w * 0.56, 0.78 + j * 0.17)
      roof.closePath()
      piece(
        g,
        new T.ExtrudeGeometry(roof, { depth: hall ? 0.85 : 0.35, bevelEnabled: false }),
        slate,
        0,
        0,
        hall ? -0.43 : -0.18
      )
    }
  }
  bake(g)
  return g
}
export class Scenery {
  root = new T.Group()
  readonly gate = new AbyssGate()
  private bridge = new Bridge()
  private readonly hallClock: T.IUniform<number>
  models = new Map<string, T.Object3D>()
  lamps: T.Vector3[] = []
  private objects: {
    g: T.Group
    id: string
    mats: T.Material[]
    height: number
  }[] = []
  private readonly occluders: SightOccluder[] = []
  private readonly sight = new T.Ray()
  private readonly crossing = new T.Vector3()
  private lights: T.PointLight[] = []
  private doors = [new T.Group(), new T.Group()]
  private seals = [new SwordWard(15.7), new SwordWard(-16)]
  private hazards = [new SwordWard(4, true), new SwordWard(-6, true)]
  constructor(scene: T.Scene) {
    this.hallClock = environmentClock(scene)
    scene.add(this.root)
    // Keep the light list stable across chapters so skin and ghost shaders stay warm.
    this.root.add(this.bridge.root, this.gate.root, this.gate.spill)
    for (const p of placements) {
      const onDeck =
        p.id === 'P02' ||
        (p.z >= -16.4 && p.z <= 18.15 && Math.abs(p.x - centerX(p.z)) <= roadWidth(p.z) + 0.3)
      const g = new T.Group(),
        y = onDeck ? groundY(p.x, p.z) : terrainY(p.x, p.z)
      g.name = p.id
      g.position.set(p.x, y, p.z)
      g.rotation.y = p.yaw
      this.root.add(g)
      this.objects.push({
        g,
        id: p.id,
        mats: [],
        height: p.height
      })
      if (p.id === 'P01') this.lamps.push(new T.Vector3(p.x, y + p.height * 0.61, p.z))
    }
    // Only exposed lantern wicks have atmospheric halos. The paper windows diffuse
    // the candles inside the hall and cast a smaller pool under the eaves.
    const lightAt = (p: T.Vector3, temple: boolean) => {
      const l = new T.PointLight(temple ? 0xedbd85 : 0xffb479, temple ? 10 : 13, temple ? 6.8 : 7.4, 2)
      l.position.copy(p)
      if (!temple) {
        l.position.x += Math.sign(centerX(p.z) - p.x) * .20
        l.position.y -= .08
      }
      scene.add(l)
      this.lights.push(l)
    }
    this.lamps.forEach(p => lightAt(p, false))
    for (const side of [-1, 1]) lightAt(new T.Vector3(side * 3.95, groundY(0, -50.8) + 3.45, -49.35), true)
    this.root.add(...[...this.seals, ...this.hazards].map((ward) => ward.root))
  }
  async load(props: AssetMap, maps: AssetMap) {
    for (const id of ['P01', 'P02', 'P03', 'P04', 'P05', 'P06']) this.models.set(id, fallback(id))
    const stone = this.bridge.load(maps)
    const map = { ...props }
    for (const id of await availableModels)
      if (id === 'P07' || id === 'P08') map[id] = '/assets/models/' + id + '.glb'
    await Promise.all(
      Object.entries(map).map(async ([id, url]) => {
        const model = (await loader.loadAsync(url)).scene
        if (id === 'P08') model.name = id
        this.models.set(id, model)
      })
    )
    if (map.P07 && map.P08) {
      await this.gate.install(this.models.get('P07')!, this.models.get('P08')!, this.models.get('P02')!, maps)
      this.gate.root.traverse(post => {
        if (post.name !== 'P08') return
        const materials = new Map<T.Material, T.Material>()
        const own = (source: T.Material) => {
          if (!materials.has(source)) materials.set(source, source.clone())
          return materials.get(source)!
        }
        post.traverse(mesh => {
          if (mesh instanceof T.Mesh) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material)
        })
        this.occluders.push(new SightOccluder(sightBounds('P08', post), [...materials.values()]))
      })
    }
    const noise = maps.noise_erosion
    await Promise.all([stone, ...[...this.seals, ...this.hazards].map((w) => w.load(noise))])
    for (const o of this.objects) {
      const node = this.models.get(o.id)!.clone(true)
      const bounds = new T.Box3().setFromObject(node),
        size = bounds.getSize(new T.Vector3()),
        center = bounds.getCenter(new T.Vector3())
      const scale = o.height / Math.max(0.001, size.y),
        yaw = (o.id === 'P02' || o.id === 'P03') && size.z > size.x * 1.15 ? Math.PI * 0.5 : 0
      if (o.id === 'P03' && props.P03) this.doors = rigHall(node, this.hallClock)
      const pivot = new T.Group()
      node.position.sub(new T.Vector3(center.x, bounds.min.y, center.z))
      pivot.add(node)
      pivot.rotation.y = yaw
      pivot.scale.setScalar(scale)
      o.g.add(pivot)
      const materials = new Map<T.Material, T.Material>()
      node.traverse((n) => {
        if (!(n instanceof T.Mesh || n instanceof T.Points)) return
        if (o.id === 'P01' || o.id === 'P02' || o.id === 'P03') n.layers.enable(1)
        n.castShadow = true
        n.receiveShadow = true
        const material = (src: T.Material) => {
          const existing = materials.get(src)
          if (existing) return existing
          const m = src instanceof T.ShaderMaterial && o.id === 'P03' ? src : src.clone()
          materials.set(src, m)
          if (m instanceof T.MeshStandardMaterial) {
            if (['P04', 'P05', 'P06'].includes(o.id)) {
              m.metalness = 0
              m.roughness = Math.max(0.88, m.roughness ?? 0.88)
              m.envMapIntensity = 0.22
              m.emissiveIntensity = 0
              // Baked ORM has mirror-smooth texels underneath the snowy branches.
              m.onBeforeCompile = (shader) => {
                shader.fragmentShader = shader.fragmentShader
                  .replace(
                    '#include <roughnessmap_fragment>',
                    '#include <roughnessmap_fragment>\nroughnessFactor = max(.88, roughnessFactor);'
                  )
                  .replace(
                    '#include <normal_fragment_maps>',
                    `#include <normal_fragment_maps>
                    vec3 face = cross(dFdx(-vViewPosition),dFdy(-vViewPosition));
                    vec3 surface = face * inversesqrt(max(dot(face,face),1.e-10));
                    if(any(isnan(normal)) || any(isinf(normal)) || dot(normal,normal)<.1) normal = surface;
                  `
                  )
                  .replace(
                    '#include <opaque_fragment>',
                    `if(any(isnan(outgoingLight)) || any(isinf(outgoingLight))) {
                      outgoingLight=diffuseColor.rgb*vec3(.21,.25,.30)+vec3(.012,.015,.018);
                    }
                    vec3 outsideNormal = inverseTransformDirection(normal, viewMatrix);
                    float ceiling = mix(.105,.29,smoothstep(-.46,.68,outsideNormal.y));
                    float peak = max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
                    outgoingLight *= ceiling*(1.-exp(-peak/ceiling))/max(peak,.0001);
                    #include <opaque_fragment>`
                  )
              }
              m.customProgramCacheKey = () => 'matte-mountain-stone-and-pine'
            }
            if (o.id === 'P04') m.color.multiply(new T.Color(.35, .43, .45))
            if (o.id === 'P05') m.color.multiply(new T.Color(.62, .66, .68))
            if (o.id === 'P06') m.color.multiply(new T.Color(0.48, 0.56, 0.61))
            if (o.id === 'P02') {
              m.color.multiply(new T.Color(0.73, 0.61, 0.43))
              m.metalness = Math.max(0.2, m.metalness)
            }
          }
          if (m instanceof T.MeshStandardMaterial && m.map && o.id === 'P03') {
            m.envMapIntensity = .36
            m.metalness = .045
            m.roughness = Math.max(.78, m.roughness)
            m.onBeforeCompile = shader => {
              shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>',
                '#include <roughnessmap_fragment>\nroughnessFactor=max(.73,roughnessFactor);')
            }
            m.customProgramCacheKey = () => 'hall-painted-timber'
          }
          if (m instanceof T.MeshStandardMaterial && m.map && o.id === 'P01') {
            m.onBeforeCompile = (program) => {
              program.fragmentShader = program.fragmentShader.replace('#include <emissivemap_fragment>',
                `#include <emissivemap_fragment>
                float wick=smoothstep(.16,.43,diffuseColor.r-diffuseColor.b)*smoothstep(.33,.70,diffuseColor.r);
                totalEmissiveRadiance+=wick*vec3(.94,.43,.135);`)
            }
            m.customProgramCacheKey = () => 'lamp-flame'
          }
          o.mats.push(m)
          return m
        }
        n.material = Array.isArray(n.material) ? n.material.map(material) : material(n.material)
      })
      this.occluders.push(new SightOccluder(sightBounds(o.id, o.g), o.mats))
    }
  }
  materialEvidence() {
    return Object.fromEntries(
      ['P04', 'P05', 'P06'].map((id) => {
        const mats = this.objects
          .filter((o) => o.id === id)
          .flatMap((o) => o.mats)
          .filter((mat): mat is T.MeshStandardMaterial => mat instanceof T.MeshStandardMaterial)
        return [
          id,
          {
            meshes: mats.length,
            metalnessMax: Math.max(...mats.map((m) => m.metalness)),
            roughnessMin: Math.min(...mats.map((m) => m.roughness)),
            envMapIntensity: mats[0]?.envMapIntensity
          }
        ]
      })
    )
  }
  warmSightlines(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera) {
    // Double-sided lanterns and architecture use different programs when the eye passes behind them.
    // compileAsync queues those programs synchronously. Restore the visible state before the next frame.
    const previous = this.occluders.map(o => o.opacity)
    try {
      for (const o of this.occluders) o.setOpacity(.25)
      return renderer.compileAsync(scene, camera)
    } finally {
      this.occluders.forEach((o, i) => o.setOpacity(previous[i]))
    }
  }
  update(s: World, time: number, cam: T.PerspectiveCamera, chest: T.Vector3, dt: number) {
    this.hallClock.value = time
    this.gate.update(s.stage, s.gateOpen, time)
    const ray = this.sight
    cam.getWorldPosition(ray.origin)
    ray.direction.subVectors(chest, ray.origin)
    const lengthSq = ray.direction.lengthSq()
    ray.direction.normalize()
    for (const o of this.objects) {
      const dist = o.g.position.distanceToSquared(ray.origin)
      o.g.visible = dist < (o.id === 'P03' || o.id === 'P02' ? 172 : 82) ** 2
    }
    for (const o of this.occluders) {
      let blocked = false
      for (const box of o.bounds) {
        if (lengthSq > 0 && (box.containsPoint(ray.origin) ||
          (ray.intersectBox(box, this.crossing) && ray.origin.distanceToSquared(this.crossing) < lengthSq))) {
          blocked = true
          break
        }
      }
      o.update(blocked, dt)
    }
    this.lights.forEach((l, i) => {
      l.intensity = (i >= this.lamps.length ? 10 : 13) * (1 + .029 * Math.sin(time * 4.8 + i))
    })
    this.hazards.forEach((ward, i) => {
      const active = s.stage === 2 && s.phase === 'battle' && s.ai.law.arenaShrinkLightning
      const beat = (s.stageTick + i * 101) % 196
      ward.update(time, active ? 0.3 + 0.58 * Math.exp(-Math.pow((beat - 143) / 32, 2)) : 0)
    })
    this.doors.forEach((door, i) => {
      door.rotation.y = (i === 0 ? 1 : -1) * s.gateOpen * 1.44
    })
    this.seals.forEach((ward, i) => {
      const opening = s.stage === i + 1 && (s.phase === 'interlude' || s.phase === 'bridgeYield')
      const progress =
        s.brothers?.saluted && i === 1 && s.phase === 'interlude'
          ? 1
          : opening
            ? Math.min(1, s.sceneTick / 138)
            : 0
      ward.update(time, s.stage > i + 1 ? 0 : 1 - T.MathUtils.smoothstep(progress, 0, 0.85), progress)
    })
  }
}
