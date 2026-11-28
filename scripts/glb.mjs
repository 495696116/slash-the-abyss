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
      const resized = img.resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      if (!keepAlpha) resized.removeAlpha()
      chunk = await resized
        .webp(compact ? { quality: 87, alphaQuality: 100, effort: 5 } : { lossless: true, effort: 6 })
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
  return Buffer.concat([header, json, Buffer.alloc(jlen - json.length, 32), bh, ...chunks])
}
