import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { relative, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = new URL('../', import.meta.url)
const studio = 'https://www.modelscope.cn/studios/QiaoRan2979/slash-the-abyss'
const media = 'docs/media/'
const demo = media + 'demo-preview.gif'
const cover = media + 'cover-keyart.jpg'
const gallery = ['showcase-sheathe-sprint.jpg', 'showcase-mist-dash.jpg', 'showcase-ult-swords.jpg']
  .map(name => media + name)
const evolution = media + 'showcase-evolution.jpg'
const allStills = [cover, ...gallery, evolution]
const diagram = media + 'ai-pipeline-architecture.svg'
const languages = [
  { page: 'README.md', other: 'README.en.md', hook: '师父会记住你的每一次闪避与贪刀' },
  { page: 'README.en.md', other: 'README.md', hook: 'who studies your footwork across chapters' }
]

function linkDestinations(markdown: string) {
  // Fenced examples, inline code and comments describe syntax without creating links.
  const markup = markdown.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, '')
    .replace(/(`+)[^`]*?\1/g, '').replace(/<!--[\s\S]*?-->/g, '')
  const links = new Set<string>()
  for (const tag of markup.matchAll(/<(?:a|img|source)\b[^>]*>/gi)) {
    for (const attr of tag[0].matchAll(/\s(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      links.add(attr[1] ?? attr[2] ?? attr[3])
    }
  }
  // A closing bracket handles both the inner image and outer link of a linked picture.
  // Reference definitions can use the same angle-delimited or bare destinations.
  for (const match of markup.matchAll(/\]\([ \t\n]*|^ {0,3}\[[^\]\n]+\]:[ \t]*/gm)) {
    let pos = match.index + match[0].length
    const angled = markup[pos] === '<'
    if (angled) pos++
    let level = 0, value = ''
    for (; pos < markup.length; pos++) {
      const ch = markup[pos]
      if (ch === '\\' && pos + 1 < markup.length) value += markup[++pos]
      else if (angled ? ch === '>' : /\s/.test(ch) || (ch === ')' && level === 0)) break
      else {
        if (ch === '(') level++
        if (ch === ')') level--
        value += ch
      }
    }
    if (value) links.add(value)
  }
  return [...links].map(value => value.replaceAll('&amp;', '&'))
}

for (const { page, other, hook } of languages) {
  test(page + ' shows the bilingual hero, play link and artwork in reading order', async () => {
    const md = await readFile(new URL(page, root), 'utf8')
    assert.match(md, /<h1 align="center">斩渊：断刃关 · Slash the Abyss: Broken Blade Pass<\/h1>/)
    assert.ok(md.includes(hook))
    const hero = md.split(/^## /m)[0]
    assert.ok(hero.includes('href="' + other + '"'))
    assert.ok(hero.includes(studio))
    const badges = [...hero.matchAll(/<img\b[^>]*src="https:\/\/img\.shields\.io\/badge\/[^"]+"[^>]*>/g)]
    assert.equal(badges.length, 4)
    for (const [i, label] of ['ModelScope', 'Qwen3-32B', 'Three.js WebGL2 · 60 FPS', 'MIT'].entries()) {
      assert.ok(badges[i][0].includes(label), page + ' badge ' + label)
    }
    assert.ok(hero.includes('<a href="' + studio + '">' + badges[0][0] + '</a>'))
    assert.ok(hero.includes('<a href="LICENSE">' + badges[3][0] + '</a>'))
    const image = hero.match(/<img\b[^>]*src="docs\/media\/demo-preview\.gif"[^>]*>/)?.[0]
    assert.ok(image?.includes('width="760"'))
    assert.ok(hero.indexOf(demo) > badges[3].index && hero.lastIndexOf(studio) > hero.indexOf(demo))

    const tables = [...md.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)].map(m => m[0])
    const cells = (html: string) => [...html.matchAll(/<td\b[^>]*>[\s\S]*?<\/td>/gi)].map(m => m[0])
    const intro = cells(tables[0])
    assert.equal(intro.length, 2)
    assert.ok(intro[0].includes(cover))
    assert.equal((intro[1].match(/<strong>/g) ?? []).length, 4)
    const galleryRow = tables[1].match(/<tr\b[^>]*>[\s\S]*?<\/tr>/i)
    assert.ok(galleryRow)
    const frames = cells(galleryRow[0])
    assert.equal(frames.length, gallery.length)
    gallery.forEach((file, i) => assert.ok(frames[i].includes('src="' + file + '"'), file))
    assert.ok(md.indexOf(evolution) > md.indexOf(gallery[2]))
    assert.ok(md.indexOf(diagram) > md.indexOf(evolution))
    for (const required of ['Qwen/Qwen3-32B', 'MODELSCOPE_API_KEY', 'DASHSCOPE_API_KEY', 'OPENAI_API_KEY',
      '873 KB', '15.33°', '1,392', '4.2–6.0', 'docker run', '7860:7860', 'npm run dev']) {
      assert.ok(md.includes(required), page + ' lacks ' + required)
    }
  })

  test(page + ' resolves every relative image and document to a nonempty repository file', async () => {
    const url = new URL(page, root)
    const links = linkDestinations(await readFile(url, 'utf8'))
    for (const required of [other, 'LICENSE', 'Dockerfile', 'docs/x-launch-kit.md', demo, ...allStills, diagram]) {
      assert.ok(links.includes(required), page + ' lacks ' + required)
    }
    for (const link of links) {
      if (/^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(link)) continue
      const path = fileURLToPath(new URL(link, url))
      const local = relative(fileURLToPath(root), path)
      assert.ok(local && local !== '..' && !local.startsWith('..' + sep), link)
      const entry = await stat(path)
      assert.ok(entry.isFile() && entry.size > 0, page + ' → ' + link)
    }
  })
}

test('the release media fits the download budget and decodes at showcase resolution', async () => {
  let bytes = 0
  for (const file of [demo, ...allStills, diagram]) {
    bytes += (await stat(new URL(file, root))).size
  }
  assert.ok(bytes < 6_500_000, 'showcase media: ' + bytes + ' bytes')
  const gif = await readFile(new URL(demo, root))
  assert.ok(gif.length < 4_500_000)
  const anim = await sharp(gif, { animated: true }).metadata()
  assert.equal(anim.format, 'gif')
  assert.equal(anim.width, 640)
  assert.equal(anim.pageHeight, 360)
  assert.equal(anim.loop, 0)
  assert.ok(anim.pages && anim.pages >= 72)
  const duration = (anim.delay ?? []).reduce((sum, ms) => sum + ms, 0)
  assert.ok(Math.abs(duration - 6000) < 250, 'loop duration in ms: ' + duration)
  for (const file of allStills) {
    const jpeg = await readFile(new URL(file, root))
    const meta = await sharp(jpeg).metadata()
    assert.equal(meta.format, 'jpeg', file)
    assert.ok(meta.width >= 960 && meta.height >= 540 && jpeg.length > 12_000, file)
    await sharp(jpeg, { failOn: 'warning' }).resize(160).raw().toBuffer()
  }
})

test('the architecture is accessible, self-contained XML that rasterizes on a dark canvas', async () => {
  const svg = await readFile(new URL(diagram, root))
  const source = svg.toString('utf8')
  assert.match(source, /<svg\b[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  assert.match(source, /aria-labelledby="([^"]+)"/)
  for (const id of source.match(/aria-labelledby="([^"]+)"/)![1].split(/\s+/)) {
    assert.ok(source.includes('id="' + id + '"'), 'accessible label ' + id)
  }
  assert.match(source, /<title\b[^>]*>[^<]+<\/title>/)
  assert.match(source, /<desc\b[^>]*>[^<]+<\/desc>/)
  assert.doesNotMatch(source, /<script\b|<foreignObject\b|(?:href|src)\s*=\s*["'](?:https?:|\/\/)/i)
  for (const label of ['Qoder', 'Meshy', 'Pavo', 'Gemini Lyria', 'Voice masters',
    'Qwen/Qwen3-32B', 'Local fallback', '/api/master-judge', '/api/forge-soul']) {
    assert.ok(source.includes(label), label)
  }
  // sharp's SVG loader parses XML and renders through librsvg on all supported platforms.
  const meta = await sharp(svg, { failOn: 'warning' }).metadata()
  assert.equal(meta.format, 'svg')
  const pixel = await sharp(svg, { failOn: 'warning' }).extract({ left: 22, top: 40, width: 1, height: 1 })
    .ensureAlpha().raw().toBuffer()
  assert.equal(pixel[3], 255)
  assert.ok(Math.max(...pixel.subarray(0, 3)) < 85, 'drawing supplies its own dark background')
})
