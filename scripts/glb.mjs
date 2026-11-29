import sharp from 'sharp'
const padded = (n) => (n + 3) & ~3
export async function pack(bytes, compact = false) {
  if (
    bytes.length < 28 ||
    bytes.toString('ascii', 0, 4) !== 'glTF' ||
    bytes.readUInt32LE(4) !== 2 ||
    bytes.readUInt32LE(8) !== bytes.length
  )
    throw Error('格式无效')
  const jsonSize = bytes.readUInt32LE(12),
    data = JSON.parse(bytes.subarray(20, 20 + jsonSize).toString()),
    bin = bytes.subarray(28 + jsonSize)
  if (data.buffers?.length !== 1 || data.buffers[0].uri || (data.images || []).some((i) => i.uri))
    throw Error('须为自包含 GLB')
  const images = new Map((data.images || []).map((i) => [i.bufferView, i])),
    chunks = []
  const propProfile = compact === 'scenery'
  const albedoImages = new Set(
    (data.materials || [])
      .map((m) => m.pbrMetallicRoughness?.baseColorTexture?.index)
      .filter(Number.isInteger)
      .map((i) => data.textures[i].source ?? data.textures[i].extensions?.EXT_texture_webp?.source)
  )
  let length = 0
  for (const [index, view] of data.bufferViews.entries()) {
    let chunk = bin.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength)
    const image = images.get(index)
    if (image) {
      const img = sharp(chunk),
        pixel = await img.metadata()
      const keepAlpha =
        pixel.hasAlpha &&
        (data.materials || []).some((m) => m.alphaMode === 'MASK' || m.alphaMode === 'BLEND') &&
        (await img.stats()).channels.at(-1).min < 254
      const albedo = albedoImages.has(data.images.indexOf(image))
      const edge = compact === 'featured' && albedo ? 2048 : propProfile && !albedo ? 512 : 1024
      const resized = img.resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
      if (!keepAlpha) resized.removeAlpha()
      chunk = await resized
        .webp(
          compact
            ? { quality: propProfile ? 88 : 87, alphaQuality: 100, effort: 5 }
            : { lossless: true, effort: 6 }
        )
        .toBuffer()
      image.mimeType = 'image/webp'
    }
    view.byteOffset = length
    view.byteLength = chunk.length
    chunks.push(chunk, Buffer.alloc(padded(chunk.length) - chunk.length))
    length += padded(chunk.length)
  }
  data.buffers[0].byteLength = length
  if (images.size) {
    data.extensionsUsed = [...new Set([...(data.extensionsUsed || []), 'EXT_texture_webp'])]
    data.extensionsRequired = [...new Set([...(data.extensionsRequired || []), 'EXT_texture_webp'])]
    for (const t of data.textures || [])
      if (Number.isInteger(t.source)) {
        t.extensions = { ...t.extensions, EXT_texture_webp: { source: t.source } }
        delete t.source
      }
  }
  const json = Buffer.from(JSON.stringify(data)),
    jlen = padded(json.length),
    header = Buffer.alloc(20),
    bh = Buffer.alloc(8)
  header.write('glTF')
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(28 + jlen + length, 8)
  header.writeUInt32LE(jlen, 12)
  header.write('JSON', 16)
  bh.writeUInt32LE(length)
  bh.write('BIN\0', 4)
  const result = Buffer.concat([header, json, Buffer.alloc(jlen - json.length, 32), bh, ...chunks])
  // Keep the larger portrait/ornament colour map when it fits the per-asset Web delivery budget.
  return compact === 'featured' && result.length > 5_000_000 ? pack(bytes, true) : result
}

// glTF channels reference target nodes and sampler accessors by index. Copy only these
// accessors and their buffer views and keep node names/ancestry for Three's property binding.
export function animationsOnly(bytes) {
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(8) !== bytes.length)
    throw Error('Invalid GLB')
  const len = bytes.readUInt32LE(12),
    src = JSON.parse(bytes.subarray(20, 20 + len)),
    binary = bytes.subarray(28 + len)
  if (!src.animations?.length) throw Error('No animation clips')
  const accessors = [],
    views = [],
    chunks = [],
    accessMap = new Map(),
    viewMap = new Map()
  let offset = 0
  function view(old) {
    if (viewMap.has(old)) return viewMap.get(old)
    const v = src.bufferViews[old],
      start = v.byteOffset || 0,
      chunk = binary.subarray(start, start + v.byteLength)
    if (v.buffer !== 0 || chunk.length !== v.byteLength) throw Error('Invalid embedded animation buffer')
    const i = views.length
    views.push({ ...v, buffer: 0, byteOffset: offset })
    viewMap.set(old, i)
    chunks.push(chunk, Buffer.alloc(padded(chunk.length) - chunk.length))
    offset += padded(chunk.length)
    return i
  }
  function accessor(old) {
    if (accessMap.has(old)) return accessMap.get(old)
    const a = structuredClone(src.accessors[old])
    if (a.bufferView !== undefined) a.bufferView = view(a.bufferView)
    if (a.sparse)
      for (const item of [a.sparse.indices, a.sparse.values]) item.bufferView = view(item.bufferView)
    const index = accessors.length
    accessMap.set(old, index)
    accessors.push(a)
    return index
  }
  const animations = src.animations.map((a) => ({
    ...a,
    samplers: a.samplers.map((s) => ({ ...s, input: accessor(s.input), output: accessor(s.output) }))
  }))
  const nodes = src.nodes.map(({ name, translation, rotation, scale, matrix, children }) => ({
    name,
    translation,
    rotation,
    scale,
    matrix,
    children
  }))
  const gltf = {
    asset: { version: '2.0' },
    scene: src.scene ?? 0,
    scenes: src.scenes.map(({ nodes }) => ({ nodes })),
    nodes,
    animations,
    buffers: [{ byteLength: offset }],
    bufferViews: views,
    accessors
  }
  const json = Buffer.from(JSON.stringify(gltf)),
    js = padded(json.length),
    head = Buffer.alloc(20),
    bh = Buffer.alloc(8)
  head.write('glTF')
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(28 + js + offset, 8)
  head.writeUInt32LE(js, 12)
  head.write('JSON', 16)
  bh.writeUInt32LE(offset)
  bh.write('BIN\0', 4)
  return Buffer.concat([head, json, Buffer.alloc(js - json.length, 32), bh, ...chunks])
}
