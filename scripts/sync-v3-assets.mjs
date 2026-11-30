import path from 'node:path'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, rename, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { pack } from './glb.mjs'

const source = path.resolve(
  process.argv[2] ||
    process.env.MESHY_V2_DIR ||
    '/Users/qiaoran/Workspace/Personal/魔搭AI造游戏大赛/01-方案与报名/meshy-delivery/v2'
)
const dest = fileURLToPath(new URL('../public/assets/', import.meta.url))
const exists = async (f) => (await stat(f).catch(() => null))?.isFile()
async function publish(file, data) {
  const dst = path.join(dest, file)
  await mkdir(path.dirname(dst), { recursive: true })
  const old = await readFile(dst).catch(() => null)
  if (old?.equals(Buffer.isBuffer(data) ? data : Buffer.from(data))) return
  const tmp = dst + '.' + process.pid + '.tmp'
  await writeFile(tmp, data)
  await rename(tmp, dst)
}
const images = process.argv[3] || path.resolve(source, '../../pavo-and-audio-kit/images')
if ((await stat(images).catch(() => null))?.isDirectory()) {
  for (const [input, name] of [
    ['03-cutscene1-gate-block', '01-intro'],
    ['07-cutscene-bridge-brothers', '02-bridge'],
    ['04-cutscene2-draw-broken-blade', '03-blade'],
    ['05-cutscene3-abyss-open', '04-gate']
  ]) {
    const movieStill = await sharp(path.join(images, input + '.png'))
      .resize(1600, 900, { fit: 'cover' })
      .webp({ quality: 88, effort: 6 })
      .toBuffer()
    await publish('cutscenes/' + name + '-still.webp', movieStill)
  }
  console.log('Cutscene stills 4 × 1600 × 900, WebP Q88')
}
const audio = path.join(source, 'audio-v3'),
  report = path.join(audio, 'audio-qc.json')
if (await exists(report)) {
  const qc = JSON.parse(await readFile(report, 'utf8'))
  const release = JSON.parse(await readFile(new URL('./release-media.json', import.meta.url), 'utf8'))
  for (const { category, filename, sha256 } of qc.assets) {
    const key = 'audio/' + category + '/' + filename
    if (release[key] && sha256 !== release[key]) throw Error('音源与发行母带不符 ' + key + '。请检查 audio-v3 素材包。')
  }
  const captions = []
  for (const entry of qc.assets) {
    const data = await readFile(path.join(audio, entry.filename))
    if (createHash('sha256').update(data).digest('hex') !== entry.sha256)
      throw Error('Audio checksum mismatch ' + entry.filename)
    await publish('audio/' + entry.category + '/' + entry.filename, data)
    if (entry.category === 'voice')
      captions.push({
        id: path.parse(entry.filename).name,
        role: entry.role,
        text: entry.script,
        duration: entry.seconds
      })
  }
  await publish('audio/voice/voice-manifest.json', JSON.stringify(captions, null, 2))
  console.log(
    'Audio',
    Object.fromEntries(
      ['voice', 'music', 'sfx'].map((k) => [k, qc.assets.filter((x) => x.category === k).length])
    )
  )
}
for (const id of ['W04', 'W05', 'C06', 'W06', 'P07', 'P08']) {
  const selected =
    id === 'C06'
      ? [
          'selected/rigged.glb',
          'selected/rigged_character.glb',
          id + '.glb',
          'rigging/download/rigged_character.glb'
        ]
      : [id + '.glb', 'selected/model.glb', 'model.glb', 'attempt-01-remesh/download/model.glb']
  let found = false
  for (const rel of selected) {
    const file = path.join(source, id, rel)
    if (!(await exists(file))) continue
    const data = await readFile(file)
    const meta = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)))
    if (id === 'C06' && !meta.skins?.length) continue
    await publish('models/' + id + '.glb', await pack(data, 'featured'))
    console.log(id, rel)
    found = true
    break
  }
  if (!found) console.log(id, 'awaiting delivery')
}
