import { readFile, writeFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { pack } from './glb.mjs'
// The editable assets retain every resized texel. The shipping copy uses a compact GPU texture source.
const dir = fileURLToPath(new URL('../dist/assets/models/', import.meta.url))
const available = await readdir(dir).catch(() => [])
let bytes = 0
for (const name of available.filter((n) => n.endsWith('.glb'))) {
  const file = path.join(dir, name),
    original = await readFile(file)
  if (/^[CW]0[123]\.glb$/.test(name)) {
    const out = await pack(original, true)
    await writeFile(file, out)
    bytes += out.length
  } else bytes += original.length
}
if (bytes) console.log('发行模型与动作合计 ' + (bytes / 1048576).toFixed(2) + ' MiB')
