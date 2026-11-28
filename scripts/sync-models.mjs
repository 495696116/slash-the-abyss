import { access, copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pack } from './glb.mjs'
const compact = process.argv.includes('--compact')
const source =
  process.argv.slice(2).find((arg) => !arg.startsWith('--')) ||
  '/Users/qiaoran/Workspace/Personal/魔搭AI造游戏大赛/01-方案与报名/meshy-delivery/v1'
const dest = fileURLToPath(new URL('../public/assets/models/', import.meta.url))
await mkdir(dest, { recursive: true })
const copied = []
for (const id of ['C01', 'C02', 'C03', 'W01', 'W02', 'W03']) {
  const choices = [
    id + '.glb',
    ...(id[0] === 'C' ? [id + '/selected/rigged.glb'] : []),
    id + '/selected/model.glb'
  ]
  for (const name of choices) {
    const file = path.join(source, name)
    if (
      !(await access(file).then(
        () => true,
        () => false
      ))
    )
      continue
    try {
      const out = await pack(await readFile(file), compact),
        target = path.join(dest, id + '.glb'),
        temp = target + '.' + process.pid + '.tmp'
      await writeFile(temp, out)
      await rename(temp, target)
      copied.push(id + ' (' + (out.length / 1048576).toFixed(2) + ' MiB)')
      break
    } catch {
      console.warn(id + ' 候选文件无效，尝试下一份交付')
    }
  }
  if (id[0] === 'C')
    for (const [name, out] of [
      ['walking', 'walk'],
      ['running', 'run']
    ]) {
      const clip = path.join(source, id, 'attempt-01/rigging', name + '_armature_glb.glb')
      if (
        await access(clip).then(
          () => true,
          () => false
        )
      ) {
        const target = path.join(dest, id + '-' + out + '.glb'),
          temp = target + '.' + process.pid + '.tmp'
        await copyFile(clip, temp)
        await rename(temp, target)
      }
    }
}
console.log(copied.length ? '已同步 ' + copied.join('、') : '未发现可同步 GLB，程序化装甲可直接使用。')
