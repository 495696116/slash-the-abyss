import * as T from 'three'
import { coatMaterial, bladeMaterial } from './impact'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { Figure } from './figures'
import { fittedWeapon, makeGrasp, WeaponSocket, type Weapon } from './sockets'
import { CharacterAnimator } from './animator'
import { availableModels, catalog, loader, type CharacterId } from './library'
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const left = /left|^l/,
  right = /right|^r/,
  shin = /lowerleg|calf|shin|ankle|foot|toe/,
  shoulder = /shoulder|upperarm|arm|clavicle/
const sideMatch = (name: string, side: RegExp) => side.test(name) || (side === left ? /l$/ : /r$/).test(name)
const point = new T.Vector3()
function trimMaster(object: T.Group, bounds: T.Box3) {
  const center = bounds.getCenter(new T.Vector3()),
    h = bounds.max.y - bounds.min.y
  object.traverse((node) => {
    if (!(node instanceof T.Mesh)) return
    const name = key(node.name)
    if (sideMatch(name, left) && shin.test(name)) {
      node.visible = false
      return
    }
    const geom = node.geometry,
      pos = geom.getAttribute('position'),
      skin = geom.getAttribute('skinIndex'),
      weights = geom.getAttribute('skinWeight')
    if (!pos) return
    const hidden =
      node instanceof T.SkinnedMesh
        ? node.skeleton.bones.map(
            (b) => sideMatch(key(b.name), left) && (shin.test(key(b.name)) || key(b.name).endsWith('leftleg'))
          )
        : []
    const omit: boolean[] = [],
      weighted = hidden.some(Boolean)
    for (let i = 0; i < pos.count; i++) {
      let weight = 0
      if (skin && weights)
        for (let k = 0; k < 4; k++) if (hidden[skin.getComponent(i, k)]) weight += weights.getComponent(i, k)
      point.fromBufferAttribute(pos, i).applyMatrix4(node.matrixWorld)
      omit.push(
        weighted ? weight >= 0.5 : point.x > center.x + 0.016 * h && point.y < bounds.min.y + 0.264 * h
      )
    }
    const idx = geom.index,
      newIdx: number[] = []
    const count = idx?.count ?? pos.count,
      groups = geom.groups.length ? geom.groups : [{ start: 0, count, materialIndex: 0 }]
    const clipped = geom.clone()
    clipped.clearGroups()
    for (const g of groups) {
      const start = newIdx.length
      for (let j = g.start; j < Math.min(count, g.start + g.count); j += 3) {
        const a = idx ? idx.getX(j) : j,
          b = idx ? idx.getX(j + 1) : j + 1,
          c = idx ? idx.getX(j + 2) : j + 2
        if (!(omit[a] || omit[b] || omit[c])) newIdx.push(a, b, c)
      }
      clipped.addGroup(start, newIdx.length - start, g.materialIndex)
    }
    clipped.setIndex(newIdx)
    node.geometry = clipped
    node.userData.trimmedTriangles = (count - newIdx.length) / 3
  })
}
function normalise(source: T.Group, height: number, isMaster = false) {
  const wrapper = new T.Group(),
    asset = clone(source) as T.Group
  wrapper.add(asset)
  wrapper.updateMatrixWorld(true)
  let l: T.Object3D | undefined, r: T.Object3D | undefined
  asset.traverse((n) => {
    const k = key(n.name)
    if (n instanceof T.Bone && shoulder.test(k)) {
      if (sideMatch(k, left) && !l) l = n
      if (sideMatch(k, right) && !r) r = n
    }
  })
  if (l && r) {
    const across = l.getWorldPosition(new T.Vector3()).sub(r.getWorldPosition(new T.Vector3()))
    wrapper.rotation.y = Math.atan2(across.z, across.x)
  } else if (asset.userData.forward === '-Z') wrapper.rotation.y = Math.PI
  wrapper.updateMatrixWorld(true)
  const bounds = new T.Box3().setFromObject(wrapper, true)
  if (bounds.isEmpty()) return null
  const size = bounds.getSize(new T.Vector3())
  if (!Number.isFinite(size.y) || size.length() < 0.001) return null
  if (isMaster) trimMaster(wrapper, bounds)
  const scale = height / Math.max(0.001, bounds.max.y - bounds.min.y),
    center = bounds.getCenter(new T.Vector3())
  const node = new T.Group()
  node.add(wrapper)
  wrapper.scale.setScalar(scale)
  wrapper.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale)
  return { node }
}
export class AssetRegistry {
  private templates = new Map<string, T.Group>()
  private clips = new Map<CharacterId, Map<string, T.AnimationClip>>()
  private figures = new Set<Figure>()
  readonly status: Record<string, string> = {}
  loaded = 0
  total = 1
  register(f: Figure) {
    this.figures.add(f)
    this.apply(f)
  }
  looseStaff() {
    return this.templates.get('W02')?.clone(true)
  }
  async discover() {
    const lib = await catalog
    const models = (await availableModels).filter((id) => /^[CW]/.test(id))
    const jobs: { id: string; url: string; character?: CharacterId; role?: string }[] = models.map((id) => ({
      id,
      url: '/assets/models/' + id + '.glb'
    }))
    for (const char of ['C01', 'C02', 'C03'] as const) {
      this.clips.set(char, new Map())
      const url = lib.mocapPacks[char]
      if (lib.motionFiles?.[char])
        for (const [role, url] of Object.entries(lib.motionFiles[char]!))
          jobs.push({ id: char + '/' + role, url, character: char, role })
      else if (url) jobs.push({ id: char + '/mocap', url, character: char })
    }
    this.total = jobs.length
    const raw = new Map<string, GLTF>()
    await Promise.all(
      jobs.map(async (job) => {
        try {
          const g = await loader.loadAsync(job.url)
          raw.set(job.id, g)
          this.status[job.id] = 'glb'
        } finally {
          this.loaded++
        }
      })
    )
    for (const job of jobs) {
      const g = raw.get(job.id)!
      if (job.character) {
        for (const [role, name] of Object.entries(lib.mocap[job.character]).filter(
          ([k]) => !job.role || k === job.role
        )) {
          const clip = g.animations.find((c) => c.name === name)
          if (!clip) throw Error(job.character + ' 动捕缺轨 ' + name)
          this.clips.get(job.character)!.set(role, clip)
          this.status[job.character + '/' + role] = 'glb'
        }
      } else if (job.id[0] === 'C') {
        const char = job.id.slice(0, 3) as CharacterId,
          role = job.id.split('-')[1] || 'rest'
        if (g.animations[0]) this.clips.get(char)?.set(role, g.animations[0])
        if (job.id === char) {
          const made = normalise(
            g.scene,
            String(char) === 'C04'
              ? 1.88
              : String(char) === 'C05'
                ? 1.81
                : char === 'C01'
                  ? 1.8
                  : char === 'C02'
                    ? 1.9
                    : 1.92,
            char === 'C02'
          )
          if (made) {
            makeGrasp(made.node, char === 'C02', char === 'C01')
            this.templates.set(char, made.node)
          }
        }
      } else {
        const id = job.id as Weapon
        const made = fittedWeapon(g.scene, id)
        if (id === 'W03')
          made.traverse((o) => {
            if (o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial) {
              o.material = o.material.clone()
              o.material.emissive.setHex(0x9e561e)
              o.material.emissiveIntensity = 0.29
            }
          })
        this.templates.set(id, made)
      }
    }
    for (const f of this.figures) this.apply(f)
    performance.mark('zhanyuan:assets-ready')
  }
  private apply(f: Figure) {
    const char: CharacterId = ['student', 'elder', 'swift', 'sentinel'].includes(f.kind)
      ? 'C01'
      : f.kind === 'master'
        ? 'C02'
        : 'C03'
    const body =
      f.kind === 'elder' ? 'C04' : f.kind === 'swift' ? 'C05' : f.kind === 'sentinel' ? 'C06' : char
    const native = this.templates.get(body),
      source = native || this.templates.get(char)
    if (!source || f.external) return
    const model = clone(source) as T.Group
    if (!native && body !== char) {
      model.scale.setScalar(f.kind === 'elder' ? 1.88 / 1.92 : 1.81 / 1.8)
      this.status[body] = 'fallback-' + char
    }
    f.bodyId = native ? body : char
    f.root.add(model)
    f.external = model
    f.externalMount = model.getObjectByName('RightHand') || null
    f.backBone = model.getObjectByName('Spine') || null
    f.leftHand = model.getObjectByName('LeftHand') || null
    model.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.layers.enable(1)
        const apply = (m: T.Material) => {
          const copy = coatMaterial(m, f.flash, f.strikeSide, f.frost, f.kind === 'student' ? f.dashMist : undefined)
          if (!native && body !== char && copy instanceof T.MeshStandardMaterial)
            copy.color.multiply(new T.Color(f.kind === 'elder' ? 0xe5ba86 : 0x8fbebd))
          return copy
        }
        o.material = Array.isArray(o.material) ? o.material.map(apply) : apply(o.material)
        o.castShadow = true
        o.receiveShadow = true
        o.frustumCulled = false
      }
    })
    f.animator = new CharacterAnimator(model, this.clips.get(char)!, f.kind === 'student', this.templates.get('W01')?.userData.tipDirection)
    f.socket = new WeaponSocket(model, char === 'C02')
    model.traverse((o) => {
      if (o instanceof T.SkinnedMesh && o.morphTargetDictionary?.graspRight !== undefined)
        f.graspMeshes.push(o)
    })
    model.updateMatrixWorld(true)
    for (const wid of ['W01', 'W02', 'W03', 'W04', 'W05', 'W06'] as const) {
      const w = this.templates.get(wid)
      if (w) {
        const copy = w.clone(true),
          mats: T.MeshStandardMaterial[] = []
        copy.traverse((o) => {
          if (o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial) {
            o.layers.enable(1)
            o.material = bladeMaterial(o.material, wid !== 'W02')
            mats.push(o.material)
          }
        })
        f.equipment[wid] = copy
        f.edgeMaterials[wid] = mats
      }
    }
  }
}
