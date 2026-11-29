import * as T from 'three'
import { fullstack, packagedModels } from './deployment'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

export type CharacterId = 'C01' | 'C02' | 'C03'
export type AssetMap = Record<string, string>
export interface Catalog {
  props: AssetMap
  mocap: Record<CharacterId, AssetMap>
  motionFiles?: Partial<Record<CharacterId, AssetMap>>
  mocapPacks: Partial<Record<CharacterId, string>>
  textures: AssetMap
  ui: AssetMap
  audio: { voice: AssetMap; sfx: AssetMap; music: AssetMap }
}
export const emptyCatalog: Catalog = {
  props: {},
  mocap: { C01: {}, C02: {}, C03: {} },
  mocapPacks: {},
  textures: {},
  ui: {},
  audio: { voice: {}, sfx: {}, music: {} }
}
export const catalog: Promise<Catalog> = fetch('/assets/v2/manifest.json', { cache: 'no-cache' })
  .then(async (r) => (r.ok ? await r.json() : emptyCatalog))
  .catch(() => emptyCatalog)
export const loader = new GLTFLoader()
export function findAsset(map: AssetMap, regex: RegExp) {
  return Object.entries(map).find(([key]) => regex.test(key))?.[1]
}
const textureRequests = new Map<string, Promise<T.Texture>>()
export function texture(url: string, color = false) {
  const key = url + (color ? '#color' : '#data')
  let pending = textureRequests.get(key)
  if (!pending) {
    pending = new T.TextureLoader()
      .loadAsync(url)
      .then((t) => {
        t.wrapS = t.wrapT = T.RepeatWrapping
        t.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace
        t.anisotropy = 4
        return t
      })
      .catch((error) => {
        textureRequests.delete(key)
        throw error
      })
    textureRequests.set(key, pending)
  }
  return pending
}

export const availableModels: Promise<string[]> = fullstack
  ? fetch('/api/assets')
      .then((r) => (r.ok ? r.json() : packagedModels))
      .catch(() => packagedModels)
  : Promise.resolve(packagedModels)
