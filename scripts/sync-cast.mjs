import { readFile, writeFile, mkdir, rename, rm, readdir, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pack, animationsOnly } from './glb.mjs'
const publicDir = fileURLToPath(new URL('../public/assets/', import.meta.url))
const payload = (b) => JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)))
const exists = (f) =>
  stat(f).then(
    (s) => s.isFile(),
    () => false
  )
const roles = [
  'combat_idle',
  'slash_right',
  'slash_left',
  'combo_triple',
  'heavy_slash',
  'sword_judgment',
  'sword_parry',
  'roll_dodge',
  'hit_react',
  'dead'
]
async function publish(file, bytes) {
  const target = path.join(publicDir, file),
    tmp = target + '.' + process.pid + '.tmp'
  const existing = await readFile(target).catch(() => null)
  if (existing?.equals(typeof bytes === 'string' ? Buffer.from(bytes) : bytes)) return
  await mkdir(path.dirname(target), { recursive: true })
  try {
    await writeFile(tmp, bytes)
    await rename(tmp, target)
  } finally {
    await rm(tmp, { force: true })
  }
}
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 13)
async function motion(folder, manifest) {
  const lists = ['mocap/mocap-manifest.json', 'mocap-manifest.json', 'selected/mocap-manifest.json']
  for (const rel of lists) {
    const file = path.join(folder, rel)
    if (!(await exists(file))) continue
    const raw = JSON.parse(await readFile(file, 'utf8')),
      c = raw.characters?.['C01-v2'] || raw.characters?.C01 || raw
    if (!c.pack_file || !Array.isArray(c.clips)) continue
    const bytes = animationsOnly(await readFile(path.resolve(path.dirname(file), c.pack_file)))
    const names = new Set(payload(bytes).animations.map((x) => x.name))
    const mapping = Object.fromEntries(c.clips.map((x) => [x.semantic_key, x.animation_name]))
    for (const role of roles) if (!names.has(mapping[role])) throw Error('新版角色动捕缺少 ' + role)
    const target = 'v2/mocap/C01/C01-' + digest(bytes) + '.glb'
    await publish(target, bytes)
    manifest.mocap.C01 = mapping
    manifest.mocapPacks.C01 = '/assets/' + target
    delete manifest.motionFiles?.C01
    return roles.length
  }
  const dirs = [
    'mocap/clips',
    'mocap/C01/clips',
    'clips',
    'selected/clips',
    'mocap',
    'animations',
    'selected'
  ]
  const files = {}
  for (const dir of dirs) {
    const loc = path.join(folder, dir)
    for (const f of await readdir(loc).catch(() => [])) {
      const role = roles.find(
        (k) => f === k + '.glb' || f === 'C01_' + k + '.glb' || f === 'C01-v2_' + k + '.glb'
      )
      if (role) files[role] = path.join(loc, f)
    }
  }
  if (!roles.every((k) => files[k])) return 0
  const map = {},
    keys = {}
  for (const role of roles) {
    const bytes = animationsOnly(await readFile(files[role])),
      name = payload(bytes).animations[0].name
    const target = 'v2/mocap/C01/' + role + '-' + digest(bytes) + '.glb'
    await publish(target, bytes)
    map[role] = '/assets/' + target
    keys[role] = name
  }
  manifest.motionFiles ??= {}
  manifest.motionFiles.C01 = map
  manifest.mocap.C01 = keys
  delete manifest.mocapPacks.C01
  return roles.length
}
export async function syncCast(source, onlyHero = false) {
  const manifest = JSON.parse(await readFile(path.join(publicDir, 'v2/manifest.json'), 'utf8')),
    result = {}
  for (const [id, name] of onlyHero
    ? [['C01', 'C01-v2']]
    : [
        ['C01', 'C01-v2'],
        ['C04', 'C04'],
        ['C05', 'C05']
      ]) {
    const direct = onlyHero && (await exists(source)),
      folder = direct ? path.dirname(source) : onlyHero ? source : path.join(source, name)
    const candidates = direct
      ? [source]
      : [
          'selected/rigged.glb',
          'selected/rigged_character.glb',
          'selected/rigged_character_armature.glb',
          'rigging/download/rigged_character.glb',
          'rigging/rigged_character.glb',
          'rigging/rigged_character_armature.glb',
          id + '.glb',
          name + '.glb',
          'selected/model.glb'
        ].map((f) => path.join(folder, f))
    let selected
    for (const f of candidates) {
      if (!(await exists(f))) continue
      const b = await readFile(f)
      if (b.length < 28 || b.toString('ascii', 0, 4) !== 'glTF' || b.readUInt32LE(8) !== b.length) continue
      const g = payload(b),
        joints = new Set(g.skins?.flatMap((s) => s.joints.map((k) => g.nodes[k].name)))
      if (
        ['Hips', 'Spine', 'RightHand', 'RightForeArm', 'LeftArm', 'RightArm', 'neck'].every((k) =>
          joints.has(k)
        ) &&
        g.meshes?.some((m) => m.primitives.some((p) => p.attributes.WEIGHTS_0 !== undefined))
      ) {
        selected = await pack(b, 'featured')
        break
      }
    }
    if (!selected) {
      result[id] = 'awaiting-rig'
      continue
    }
    const clips = id === 'C01' ? await motion(folder, manifest) : 0
    if (id === 'C01')
      for (const [role, filename] of [
        ['walk', 'walking_armature_glb.glb'],
        ['run', 'running_armature_glb.glb']
      ]) {
        const movement = [
          path.join(folder, 'selected', filename),
          path.join(folder, 'rigging/download', filename)
        ]
        for (const f of movement)
          if (await exists(f)) {
            await publish('models/C01-' + role + '.glb', animationsOnly(await readFile(f)))
            break
          }
      }
    await publish('models/' + id + '.glb', selected)
    result[id] = { bytes: selected.length, sha256: digest(selected), newClips: clips }
  }
  if (result.C01?.newClips) await publish('v2/manifest.json', JSON.stringify(manifest, null, 2) + '\n')
  console.log(JSON.stringify(result))
  return result
}
