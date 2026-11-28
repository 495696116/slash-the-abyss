import * as T from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { Figure } from './figures'
import { driveRig, fitStatic } from './retarget'
import { bake, group, plate, ring, rod } from './art'
import { fullstack, packagedModels } from './deployment'

type CharacterId = 'C01' | 'C02' | 'C03'
type Id = CharacterId | 'W01' | 'W02' | 'W03' | `${CharacterId}-${'walk' | 'run'}`
const chars: CharacterId[] = ['C01', 'C02', 'C03']
const ids: Id[] = [
  ...chars,
  'W01',
  'W02',
  'W03',
  ...chars.flatMap((id) => [id + '-walk', id + '-run'] as Id[])
]
const key = (n: string) => n.toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]/g, '')
const left = /(left|^l|左)/,
  right = /(right|^r|右)/
const shin = /(lowerleg|calf|shin|ankle|foot|toe|小腿|脚|足)/
const shoulder = /(shoulder|upperarm|arm|clavicle|肩|上臂)/
const hip = /(hip|pelvis|root|armature|骨盆|根骨)/
const hand = /(hand|wrist|手掌|手腕)/
const sideMatch = (name: string, side: RegExp) =>
  side.test(name) || (side === left ? /l$/ : /r$/).test(name)
const point = new T.Vector3()
function palmAnchor(root: T.Group, hand: T.Object3D) {
  root.updateMatrixWorld(true)
  const wrist = hand.getWorldPosition(new T.Vector3()),
    points: T.Vector3[] = []
  root.traverse((node) => {
    if (!(node instanceof T.SkinnedMesh)) return
    const joint = node.skeleton.bones.indexOf(hand as T.Bone),
      idx = node.geometry.getAttribute('skinIndex'),
      weights = node.geometry.getAttribute('skinWeight')
    if (joint < 0 || !idx || !weights) return
    for (let i = 0; i < idx.count; i++) {
      let weight = 0
      for (let j = 0; j < 4; j++)
        if (idx.getComponent(i, j) === joint) weight += weights.getComponent(i, j)
      if (weight >= 0.68) points.push(node.localToWorld(node.getVertexPosition(i, new T.Vector3())))
    }
  })
  if (!points.length) return new T.Vector3()
  points.sort((a, b) => a.distanceToSquared(wrist) - b.distanceToSquared(wrist))
  const palm = points.slice(
    Math.floor(points.length * 0.16),
    Math.max(1, Math.ceil(points.length * 0.52))
  )
  const center = palm.reduce((a, b) => a.add(b), new T.Vector3()).multiplyScalar(1 / palm.length)
  return hand.worldToLocal(center)
}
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
            (b) =>
              sideMatch(key(b.name), left) && (shin.test(key(b.name)) || key(b.name).endsWith('leftleg'))
          )
        : []
    const omit: boolean[] = [],
      weighted = hidden.some(Boolean)
    for (let i = 0; i < pos.count; i++) {
      let weight = 0
      if (skin && weights)
        for (let k = 0; k < 4; k++)
          if (hidden[skin.getComponent(i, k)]) weight += weights.getComponent(i, k)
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
function normalise(source: T.Group, height: number, isMaster = false, isWeapon = false) {
  const wrapper = new T.Group(),
    asset = clone(source) as T.Group
  wrapper.add(asset)
  wrapper.updateMatrixWorld(true)
  let l: T.Object3D | undefined, r: T.Object3D | undefined, held: T.Object3D | undefined
  asset.traverse((n) => {
    const k = key(n.name)
    if (n instanceof T.Bone && shoulder.test(k)) {
      if (sideMatch(k, left) && !l) l = n
      if (sideMatch(k, right) && !r) r = n
    }
    if (n instanceof T.Bone && hand.test(k) && sideMatch(k, right) && !held) held = n
  })
  if (l && r) {
    const across = l.getWorldPosition(new T.Vector3()).sub(r.getWorldPosition(new T.Vector3()))
    wrapper.rotation.y = Math.atan2(across.z, across.x)
  } else if (!isWeapon && asset.userData.forward === '-Z') wrapper.rotation.y = Math.PI
  wrapper.updateMatrixWorld(true)
  let bounds = new T.Box3().setFromObject(wrapper, true)
  if (bounds.isEmpty()) return null
  const size = bounds.getSize(new T.Vector3())
  if (!Number.isFinite(size.y) || size.length() < 0.001) return null
  if (isWeapon && size.y < Math.max(size.x, size.z) * 0.65) {
    if (size.x > size.z) wrapper.rotation.z = Math.PI / 2
    else wrapper.rotation.x = -Math.PI / 2
    wrapper.updateMatrixWorld(true)
    bounds = new T.Box3().setFromObject(wrapper, true)
  }
  if (isMaster) trimMaster(wrapper, bounds)
  const scale = height / Math.max(0.001, bounds.max.y - bounds.min.y),
    center = bounds.getCenter(new T.Vector3())
  const node = new T.Group()
  node.add(wrapper)
  wrapper.scale.setScalar(scale)
  wrapper.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale)
  return { node, asset, held }
}
function stationary(clips: T.AnimationClip[], asset: T.Object3D) {
  return clips.map((c) => {
    const clip = c.clone()
    for (const track of clip.tracks) {
      if (!track.name.endsWith('.position') || track.getValueSize() !== 3) continue
      const binding = T.PropertyBinding.parseTrackName(track.name),
        name = binding.objectIndex || binding.nodeName || ''
      const obj = asset.getObjectByName(name)
      if (
        !hip.test(key(name)) &&
        obj !== asset &&
        obj?.parent !== asset &&
        !(obj instanceof T.Bone && !(obj.parent instanceof T.Bone))
      )
        continue
      const rest = obj?.position,
        values = track.values
      const x = rest?.x ?? values[0],
        z = rest?.z ?? values[2]
      for (let i = 0; i < values.length; i += 3) {
        values[i] = x
        values[i + 2] = z
      }
    }
    return clip
  })
}
export class AssetRegistry {
  private data = new Map<Id, GLTF>()
  private figures = new Set<Figure>()
  readonly status: Record<string, string> = Object.fromEntries(ids.map((i) => [i, 'procedural']))
  register(f: Figure) {
    this.figures.add(f)
    this.apply(f)
  }
  unregister(f: Figure) {
    this.figures.delete(f)
  }
  looseStaff() {
    const glb = this.data.get('W02')
    if (!glb) return null
    const made = normalise(glb.scene, 1.15, false, true)
    if (!made) return null
    made.node.position.y = -1.08
    return made.node
  }
  async discover() {
    try {
      const list = fullstack
        ? await fetch('/api/assets', { signal: AbortSignal.timeout(1800) }).then((r) => r.json())
        : packagedModels
      if (!Array.isArray(list)) return
      await Promise.all(
        ids
          .filter((id) => list.includes(id))
          .map(async (id) => {
            try {
              // Only self-contained files enter the loader. An embedded GLB cannot fetch a remote texture.
              const url = '/assets/models/' + id + '.glb',
                response = await fetch(url, { signal: AbortSignal.timeout(8000) })
              if (!response.ok) return
              const bytes = await response.arrayBuffer(),
                view = new DataView(bytes)
              if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) return
              const len = view.getUint32(12, true),
                json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, len)))
              if (
                [...(json.images || []), ...(json.buffers || [])].some(
                  (v) => v.uri && !String(v.uri).startsWith('data:')
                )
              )
                return
              const data = await new GLTFLoader().parseAsync(bytes, '')
              this.data.set(id, data)
              this.status[id] = 'glb'
            } catch {
              /* The procedural figure is already on stage. */
            }
          })
      )
      for (const f of this.figures) this.apply(f)
      performance.mark('zhanyuan:assets-ready')
    } catch {
      /* Offline discovery has no effect on gameplay. */
    }
  }
  private apply(f: Figure) {
    const id = f.kind === 'student' ? 'C01' : f.kind === 'master' ? 'C02' : 'C03'
    const model = this.data.get(id)
    if (model && !f.external) {
      const made = normalise(
        model.scene,
        id === 'C01' ? 1.78 : id === 'C02' ? 1.86 : 1.92,
        f.kind === 'master'
      )
      if (made) {
        let node = made.node
        if (made.held) {
          f.palmLocal.copy(palmAnchor(node, made.held))
          f.driveExternal = driveRig(f, node)
        } else {
          const fitted = fitStatic(f, node)
          node = fitted.node
          f.driveExternal = fitted.drive
        }
        f.backBone = made.asset.getObjectByName('Spine') || null
        for (const [i, side] of ['Right', 'Left'].entries()) {
          f.forearms[i] = made.asset.getObjectByName(side + 'ForeArm') || null
          f.palms[i] = made.asset.getObjectByName(side + 'Hand') || null
        }
        f.external = node
        f.root.add(node)
        f.externalMount = made.held || null
        for (const part of f.body.children) if (part instanceof T.SkinnedMesh) part.visible = false
        if (f.kind === 'master') {
          f.stumpBone = made.asset.getObjectByName('LeftLeg') || f.legs[1].lower
          f.stumpMark = group(f.root)
          ring(f.stumpMark, 0, 0, 0, 0.092, 0.011, 0xe9ac59, 'xz', true, 32)
          ring(f.stumpMark, 0, -0.027, 0, 0.071, 0.005, 0xb4894f, 'xz', false, 32)
          bake(f.stumpMark)
        }
        if (f.kind === 'master') {
          for (let j = 0; j < 3; j++) {
            const flap = group(f.tails[j]),
              w = 0.14,
              l = 0.77 + j * 0.065
            plate(
              flap,
              [
                [-w, 0],
                [w, 0.015],
                [w * 0.87, -l * 0.62],
                [w * 0.43, -l],
                [0, -l * 0.86],
                [-w * 0.64, -l * 0.98]
              ],
              0.012,
              0x273343
            )
            rod(flap, [-w * 0.71, -0.025, 0.017], [-w * 0.5, -l * 0.86, 0.017], 0.006, 0x967950)
            bake(flap)
          }
        }
        const clips = stationary(model.animations, made.asset)
        if (clips.length) {
          f.externalMixer = new T.AnimationMixer(made.asset)
          const idle = clips.find((c) => /idle|breath|stand|待机/i.test(c.name)) || clips[0]
          f.motionActions.idle = f.externalMixer.clipAction(idle).play()
          for (const gait of ['walk', 'run'] as const) {
            const archive = this.data.get(`${id}-${gait}`),
              clip = archive && stationary(archive.animations, made.asset)[0]
            if (clip)
              f.motionActions[gait] = f.externalMixer.clipAction(clip).play().setEffectiveWeight(0)
          }
        }
      }
    }
    for (const wid of ['W01', 'W02', 'W03'] as const) {
      const file = this.data.get(wid)
      if (!file || f.equipment[wid]?.userData.imported) continue
      const height = (wid === 'W02' ? 1.15 : wid === 'W01' ? 1.25 : 1.18) / f.root.scale.x
      const made = normalise(file.scene, height, false, true)
      if (!made) continue
      made.node.position.y = -height * (wid === 'W02' ? 0.895 / 0.951 : 0.125 / 0.951)
      made.node.userData.imported = true
      if (wid === 'W03')
        made.node.traverse((o) => {
          if (o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial) {
            o.material = o.material.clone()
            o.material.emissive.setHex(0xe98239)
            o.material.emissiveIntensity = 0.23
          }
        })
      const active = f.equipment[wid]?.parent === f.blade
      f.equipment[wid] = made.node
      if (active) {
        f.blade.clear()
        f.blade.add(made.node)
      }
    }
  }
}
