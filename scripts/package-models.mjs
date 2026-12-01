import { readFile, writeFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { pack } from './glb.mjs'
// The featured models arrive ready for the web. Preserve their 2026px colour maps and
// avoid a second lossy WebP encode. Older master/weapon assets still need packaging.
const dir = fileURLToPath(new URL('../dist/assets/models/', import.meta.url))
const available = await readdir(dir).catch(() => [])
let bytes = 0
for (const name of available.filter((n) => n.endsWith('.glb'))) {
  const file = path.join(dir, name),
    original = await readFile(file)
  if (/^(?:C0[23]|W0[123])\.glb$/.test(name)) {
    const out = await pack(original, true)
    await writeFile(file, out)
    bytes += out.length
  } else bytes += original.length
}
if (bytes) console.log('发行模型与动作合计 ' + (bytes / 1048576).toFixed(2) + ' MiB')

const release = JSON.parse(await readFile(new URL('./release-media.json', import.meta.url), 'utf8'))
for (const [file, expected] of Object.entries(release)) {
  const shipped = await readFile(path.resolve(dir, '..', file))
  if (createHash('sha256').update(shipped).digest('hex') !== expected) throw Error('发行母带校验失败 ' + file)
}
console.log('已核对 ' + Object.keys(release).length + ' 项发行音画素材的 SHA-256')

// Pre-compress compressible static assets (.js, .css, .json, .svg, .glb) for zero-CPU fast streaming
const distRoot = fileURLToPath(new URL('../dist/', import.meta.url))
async function precompress(folder) {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const full = path.join(folder, entry.name)
    if (entry.isDirectory()) await precompress(full)
    else if (/\.(?:js|css|json|svg|glb)$/.test(entry.name)) {
      const raw = await readFile(full)
      if (raw.length >= 1024) {
        const gz = gzipSync(raw, { level: 6 })
        if (gz.length < raw.length * 0.95) await writeFile(full + '.gz', gz)
      }
    }
  }
}
await precompress(distRoot)
