import {
  access,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pack, animationsOnly } from './glb.mjs'
export { animationsOnly } from './glb.mjs'

const source = path.resolve(
  process.argv.slice(2).find((x) => !x.startsWith('--')) ||
    '/Users/qiaoran/Workspace/Personal/魔搭AI造游戏大赛/01-方案与报名/meshy-delivery/v2'
)
const dest = path.resolve(fileURLToPath(new URL('../public/assets/v2/', import.meta.url)))
const exists = (f) =>
  access(f).then(
    () => true,
    () => false
  )
async function files(dir) {
  const entries = await readdir(dir, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  return (
    await Promise.all(
      entries.map((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : path.join(dir, e.name)))
    )
  )
    .flat()
    .sort()
}

async function sync() {
  const partial = process.argv.includes('--partial')
  if (
    !partial &&
    !(
      (await exists(path.join(source, 'V2-ASSETS-HANDOFF.md'))) &&
      (await exists(path.join(source, 'audio/voice/voice-manifest.json')))
    )
  )
    throw Error(
      '完整同步需要 V2-ASSETS-HANDOFF.md 与 audio/voice/voice-manifest.json；可用 --partial 集成已交付资源'
    )
  await mkdir(path.dirname(dest), { recursive: true })
  const stage = await mkdtemp(dest + '-sync-')
  try {
    const manifest = {
      props: {},
      mocap: { C01: {}, C02: {}, C03: {} },
      mocapPacks: {},
      textures: {},
      ui: {},
      audio: { voice: {}, sfx: {}, music: {} }
    }
    async function put(rel, file, transform) {
      const target = path.join(stage, rel),
        tmp = target + '.' + process.pid + '.tmp'
      await mkdir(path.dirname(target), { recursive: true })
      try {
        if (transform) await writeFile(tmp, await transform(await readFile(file)))
        else await copyFile(file, tmp)
        await rename(tmp, target)
      } finally {
        await rm(tmp, { force: true })
      }
      return '/assets/v2/' + rel
    }
    for (const id of ['P01', 'P02', 'P03', 'P04', 'P05', 'P06', 'L01', 'L02']) {
      const f = path.join(source, 'props', id, 'selected/model.glb')
      if (await exists(f))
        manifest.props[id] = await put('props/' + id + '.glb', f, (b) => pack(b, 'scenery'))
    }
    const motionFile = path.join(source, 'mocap', 'mocap-manifest.json')
    if (await exists(motionFile)) {
      const motion = JSON.parse(await readFile(motionFile, 'utf8'))
      for (const [id, character] of Object.entries(motion.characters)) {
        const file = path.join(source, 'mocap', character.pack_file)
        if (!(await exists(file))) continue
        const keyed = Object.fromEntries(character.clips.map((c) => [c.semantic_key, c.animation_name]))
        manifest.mocapPacks[id] = await put('mocap/' + id + '/' + id + '_mocap_pack.glb', file, (bytes) => {
          const out = animationsOnly(bytes),
            gltf = JSON.parse(out.subarray(20, 20 + out.readUInt32LE(12)))
          const names = new Set(gltf.animations.map((clip) => clip.name))
          for (const name of Object.values(keyed))
            if (!names.has(name)) throw Error(id + ' 动作包缺轨 ' + name)
          return out
        })
        manifest.mocap[id] = keyed
      }
    }
    const audioCredits = path.join(source, 'audio/audio-manifest.json')
    if (await exists(audioCredits)) await put('audio/audio-manifest.json', audioCredits)
    for (const group of ['textures', 'ui', 'audio/voice', 'audio/sfx', 'audio/music']) {
      const target = group.split('/').reduce((o, k) => o[k], manifest)
      for (const f of await files(path.join(source, group))) {
        if (
          !/\.(png|jpe?g|webp|mp3|wav|ogg|m4a|flac)$/i.test(f) &&
          path.basename(f) !== 'voice-manifest.json'
        )
          continue
        const rel = path.relative(path.join(source, group), f),
          key = rel.replace(/\.[^.]+$/, '').replaceAll('/', '_')
        target[key] = await put(group + '/' + rel, f)
      }
    }
    const counts = {
      props: Object.keys(manifest.props).length,
      mocap: Object.values(manifest.mocap).reduce((n, m) => n + Object.keys(m).length, 0),
      textures: Object.keys(manifest.textures).length,
      ui: Object.keys(manifest.ui).length,
      voices: Object.values(manifest.audio.voice).filter((x) => !x.endsWith('.json')).length,
      sfx: Object.keys(manifest.audio.sfx).length,
      music: Object.keys(manifest.audio.music).length
    }
    if (!partial) {
      const missing = []
      function requireEntries(group, assets, keys) {
        for (const key of keys) if (!assets[key]) missing.push(group + '/' + key)
      }
      for (const [character, n] of Object.entries({ C01: 10, C02: 8, C03: 7 })) {
        if (Object.keys(manifest.mocap[character]).length < n)
          missing.push(character + ' 动捕 ' + n + ' 条')
      }
      const maps = ['floor', 'trail', 'rock'].flatMap((id) => [id + '_diff', id + '_nor'])
      requireEntries('textures', manifest.textures, [
        ...maps,
        'floor_rough',
        'trail_rough',
        'ink_streak',
        'noise_erosion'
      ])
      requireEntries('ui', manifest.ui, [
        'title-zhanyuan',
        ...['dodge', 'gourd', 'heavy', 'parry', 'slash', 'soul1', 'soul2', 'ult'].map((id) => 'icon_' + id)
      ])
      requireEntries('music', manifest.audio.music, ['bgm_explore', 'bgm_combat', 'bgm_boss'])
      const variations = ['sword_swing', 'sword_hit', 'parry_clang'].flatMap((id) =>
        [1, 2, 3].map((i) => id + '_' + i)
      )
      requireEntries('sfx', manifest.audio.sfx, [
        ...variations,
        'loot_chime',
        'wind_snow_loop',
        'heavy_slam',
        'gourd_heal'
      ])
      const lines = JSON.parse(await readFile(path.join(stage, 'audio/voice/voice-manifest.json'), 'utf8'))
      requireEntries(
        'voice',
        manifest.audio.voice,
        lines.map((line) => line.id)
      )
      if (counts.props !== 8 || new Set(lines.map((line) => line.id)).size < 14 || missing.length) {
        throw Error('交付尚不完整 ' + JSON.stringify({ ...counts, missing }))
      }
    }
    const propBytes = (
      await Promise.all(
        Object.keys(manifest.props).map(
          async (id) => (await stat(path.join(stage, 'props', id + '.glb'))).size
        )
      )
    ).reduce((a, b) => a + b, 0)
    if (propBytes > 8000000) throw Error('场景道具超过 8 MB ' + propBytes)
    await writeFile(path.join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    const backup = stage + '-old',
      present = await exists(dest)
    if (present) await rename(dest, backup)
    try {
      await rename(stage, dest)
    } catch (error) {
      if (present) await rename(backup, dest)
      throw error
    }
    if (present) await rm(backup, { recursive: true, force: true })
    console.log(JSON.stringify({ ...counts, propBytes }))
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--cast') || process.argv.includes('--hero')) {
    const { syncCast } = await import('./sync-cast.mjs')
    await syncCast(source, process.argv.includes('--hero'))
  } else {
    await sync()
    if (
      (await exists(path.join(source, 'C01-v2'))) ||
      (await exists(path.join(source, 'C04'))) ||
      (await exists(path.join(source, 'C05')))
    ) {
      const { syncCast } = await import('./sync-cast.mjs')
      await syncCast(source)
    }
  }
}
