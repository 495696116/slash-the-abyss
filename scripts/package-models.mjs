import { readFile, writeFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { pack } from './glb.mjs'
// The featured models arrive ready for the web. Preserve their 2048px colour maps and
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
