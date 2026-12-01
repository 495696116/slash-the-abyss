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
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
function retryUrl(url: string, attempt: number) {
  if (attempt === 0) return url
  return url + (url.includes('?') ? '&' : '?') + 'retry=' + attempt
}
async function retryLoad<T>(url: string, fn: (u: string) => Promise<T>, attempts = 3): Promise<T> {
  let lastErr: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn(retryUrl(url, i))
    } catch (err) {
      lastErr = err
      if (i + 1 < attempts) await sleep(350 * (i + 1))
    }
  }
  throw lastErr
}

const MAX_CONCURRENT = 6
let inFlight = 0
const queue: (() => void)[] = []
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (inFlight >= MAX_CONCURRENT) await new Promise<void>((r) => queue.push(r))
  inFlight++
  try {
    return await fn()
  } finally {
    inFlight--
    queue.shift()?.()
  }
}

let scheduledFiles = 0
let completedFiles = 0
export function assetLoadRatio() {
  return completedFiles / Math.max(32, scheduledFiles)
}

let resolveTitleGate!: () => void
const titleGatePromise = new Promise<void>((r) => {
  resolveTitleGate = r
  setTimeout(r, 1200)
})
export function setTitleGate(gate: Promise<unknown>) {
  void gate.then(() => resolveTitleGate(), () => resolveTitleGate())
}
export function waitForTitleGate() {
  return titleGatePromise
}

export async function loadImageSafe(target: HTMLImageElement | string): Promise<void> {
  const isUrl = typeof target === 'string'
  const baseSrc = isUrl ? target : (target.getAttribute('src') || target.src)
  const loadOnce = (u: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = isUrl ? new Image() : target
      if (!isUrl && u === baseSrc && img.complete) {
        if (img.naturalWidth > 0) return resolve(img)
      }
      const cleanup = () => {
        img.removeEventListener('load', onLoad)
        img.removeEventListener('error', onError)
      }
      const onLoad = () => {
        cleanup()
        resolve(img)
      }
      const onError = () => {
        cleanup()
        reject(new Error('Image load failed: ' + u))
      }
      img.addEventListener('load', onLoad)
      img.addEventListener('error', onError)
      if (isUrl || u !== baseSrc) img.src = u
      else if (img.complete && img.naturalWidth > 0) {
        cleanup()
        resolve(img)
      }
    })
  const task = async () => {
    const img = await retryLoad(baseSrc, loadOnce, 3)
    await img.decode?.().catch(() => {})
  }
  return isUrl ? withSlot(task) : task()
}

export const catalog: Promise<Catalog> = retryLoad(
  '/assets/v2/manifest.json',
  (u) => fetch(u).then(async (r) => {
    if (!r.ok) throw new Error('manifest ' + r.status)
    return await r.json()
  }),
  3
).catch(() => emptyCatalog)

const rawGltfLoader = new GLTFLoader()
export const loader = {
  loadAsync(url: string) {
    scheduledFiles++
    return withSlot(() => retryLoad(url, (u) => rawGltfLoader.loadAsync(u), 3)).finally(() => {
      completedFiles++
    })
  }
}

export function findAsset(map: AssetMap, regex: RegExp) {
  return Object.entries(map).find(([key]) => regex.test(key))?.[1]
}
const textureRequests = new Map<string, Promise<T.Texture>>()
const rawTextureLoader = new T.TextureLoader()
export function texture(url: string, color = false) {
  const key = url + (color ? '#color' : '#data')
  let pending = textureRequests.get(key)
  if (!pending) {
    scheduledFiles++
    pending = withSlot(() =>
      retryLoad(url, (u) => rawTextureLoader.loadAsync(u), 3).then((t) => {
        t.wrapS = t.wrapT = T.RepeatWrapping
        t.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace
        t.anisotropy = 4
        return t
      })
    )
      .catch((error) => {
        textureRequests.delete(key)
        throw error
      })
      .finally(() => {
        completedFiles++
      })
    textureRequests.set(key, pending)
  }
  return pending
}

export const availableModels: Promise<string[]> = fullstack
  ? retryLoad(
      '/api/assets',
      (u) => fetch(u).then((r) => {
        if (!r.ok) throw new Error('assets ' + r.status)
        return r.json()
      }),
      3
    ).catch(() => packagedModels)
  : Promise.resolve(packagedModels)
