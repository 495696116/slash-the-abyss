import path from 'node:path'
import { readdir, stat, readFile } from 'node:fs/promises'
export const slots = {
  intro: '01-intro',
  brothers: '02-bridge-brothers',
  draw: '03-draw-blade',
  gate: '04-gate-open'
}
export async function presentations(roots) {
  const result = { cutscenes: {}, stills: {}, captions: {}, audio: { voice: {}, music: {}, sfx: {} } }
  const stills = { intro: '01-intro', brothers: '02-bridge', draw: '03-blade', gate: '04-gate' }
  for (const root of roots) {
    const title = 'cutscenes/00-title-loop.mp4'
    const loop = await stat(path.join(root, title)).catch(() => null)
    if (loop?.isFile() && loop.size > 32) result.titleLoop = '/assets/' + title + '?v=' + Math.trunc(loop.mtimeMs)
    for (const [key, id] of Object.entries(slots)) {
      for (const [field, name] of [
        ['stills', stills[key] + '-still.webp'],
        ['cutscenes', id.slice(0, 2) + '.mp4'],
        ['cutscenes', id + '.mp4']
      ]) {
        const rel = 'cutscenes/' + name
        const s = await stat(path.join(root, rel)).catch(() => null)
        if (s?.isFile() && s.size > 32) result[field][key] = '/assets/' + rel + '?v=' + Math.trunc(s.mtimeMs)
      }
    }
    for (const rel of ['v2/audio/voice/voice-manifest.json', 'audio/voice/voice-manifest.json']) {
      const lines = await readFile(path.join(root, rel), 'utf8')
        .then(JSON.parse)
        .catch(() => [])
      for (const line of Array.isArray(lines) ? lines : lines.lines || [])
        if (line.id && line.text)
          result.captions[line.id] = { role: line.role, text: line.text, duration: line.duration }
    }
    for (const sub of ['audio', 'audio/music', 'audio/voice', 'audio/sfx']) {
      const entries = await readdir(path.join(root, sub), { withFileTypes: true }).catch(() => [])
      for (const ent of entries) {
        if (!ent.isFile() || !/^[\w-]+\.(?:mp3|wav|ogg|m4a|flac)$/i.test(ent.name)) continue
        const id = path.parse(ent.name).name,
          group =
            sub.split('/')[1] || (/^bgm_/.test(id) ? 'music' : /^(b[12]|m|d)_/.test(id) ? 'voice' : 'sfx')
        const rel = sub + '/' + ent.name,
          st = await stat(path.join(root, rel)).catch(() => null)
        if (st?.size) result.audio[group][id] = '/assets/' + rel + '?v=' + Math.trunc(st.mtimeMs)
      }
    }
  }
  return result
}
