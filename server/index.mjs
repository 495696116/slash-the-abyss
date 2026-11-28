import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile, stat } from 'node:fs/promises'
import { runOracle } from './api.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || 4399)
const host = process.env.HOST || '127.0.0.1'
const vite = dev
  ? await (await import('vite')).createServer({ server: { middlewareMode: true }, appType: 'spa' })
  : null
const ids = [
  'C01',
  'C02',
  'C03',
  'W01',
  'W02',
  'W03',
  ...['C01', 'C02', 'C03'].flatMap((id) => [id + '-walk', id + '-run'])
]
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.png': 'image/png'
}
const json = (res, code, data) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}
const bases = [path.join(root, 'public/assets/models'), path.join(dist, 'assets/models')]
async function modelPath(id) {
  const options = await Promise.all(
    bases.map(async (base) => {
      const file = path.join(base, id + '.glb'),
        s = await stat(file).catch(() => null)
      return s?.isFile() ? { file, modified: s.mtimeMs } : null
    })
  )
  const [source, packed] = options
  if (!source) return packed?.file
  if (!packed || dev || source.modified > packed.modified + 2) return source.file
  return packed.file
}
const server = http.createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname)
    if (url === '/api/assets' && req.method === 'GET') {
      const found = await Promise.all(ids.map(async (id) => ((await modelPath(id)) ? id : null)))
      return json(res, 200, found.filter(Boolean))
    }
    const model = /^\/assets\/models\/(C0[1-3](?:-walk|-run)?|W0[1-3])\.glb$/.exec(url)
    if (model && req.method === 'GET') {
      const file = await modelPath(model[1])
      if (!file) return json(res, 404, {})
      res.writeHead(200, { 'Content-Type': mime['.glb'] })
      return res.end(await readFile(file))
    }
    if (url === '/api/master-judge' || url === '/api/forge-soul') {
      if (req.method !== 'POST') return json(res, 405, { error: 'POST required' })
      let size = 0
      const chunks = []
      for await (const chunk of req) {
        size += chunk.length
        if (size > 16000) return json(res, 413, { error: 'Body too large' })
        chunks.push(chunk)
      }
      let body
      try {
        body = JSON.parse(Buffer.concat(chunks).toString())
      } catch {
        return json(res, 400, { error: 'JSON required' })
      }
      return json(res, 200, await runOracle(url.slice(5), body))
    }
    if ((url === '/' || url === '/index.html') && ['GET', 'HEAD'].includes(req.method)) {
      const html = await readFile(path.join(vite ? root : dist, 'index.html'), 'utf8')
      const served = html.replace(
        'name="zhanyuan-service" content="static"',
        'name="zhanyuan-service" content="fullstack"'
      )
      const body = vite ? await vite.transformIndexHtml(url, served) : served
      res.writeHead(200, { 'Content-Type': mime['.html'], 'Cache-Control': 'no-cache' })
      return res.end(req.method === 'HEAD' ? undefined : body)
    }
    if (vite) return vite.middlewares(req, res)
    if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, {})
    const file = path.resolve(dist, '.' + (url === '/' ? '/index.html' : url))
    if (!file.startsWith(dist + path.sep)) return json(res, 404, {})
    const data = await readFile(file).catch(() => null)
    if (!data) return json(res, 404, {})
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' })
    res.end(req.method === 'HEAD' ? undefined : data)
  } catch {
    if (!res.headersSent) json(res, 400, { error: 'Invalid request' })
    else res.end()
  }
})
server.listen(port, host, () => console.log(`断刃关  http://${host}:${port}/`))
