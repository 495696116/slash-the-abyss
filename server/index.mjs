import { presentations } from './presentation.mjs'
import { createReadStream } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile, stat } from 'node:fs/promises'
import { hallOfPasses, runOracle, sglangOracleTimeout } from './api.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || 4399)
const host = process.env.HOST || '127.0.0.1'
let vite
const ids = [
  'C01',
  'C02',
  'C03',
  'C04',
  'C05',
  'W01',
  'W02',
  'W03',
  'C06',
  'W04',
  'W05',
  'W06',
  'P07',
  'P08',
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
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.flac': 'audio/flac',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4'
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
  if (!packed || source.modified > packed.modified + 2) return source.file
  return packed.file
}
const server = http.createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname)
    if (url === '/assets/presentation.json')
      return json(
        res,
        200,
        await presentations([path.join(dist, 'assets'), path.join(root, 'public/assets')])
      )
    if (
      /^\/assets\/(?:cutscenes\/[\w-]+\.mp4|audio\/(?:voice\/|sfx\/|music\/)?[\w-]+\.(?:mp3|ogg|m4a|flac|wav))$/.test(
        url
      ) &&
      ['GET', 'HEAD'].includes(req.method)
    ) {
      for (const base of [path.join(root, 'public'), dist]) {
        const file = path.join(base, url),
          s = await stat(file).catch(() => null)
        if (!s?.isFile()) continue
        const headers = {
          'Content-Type': mime[path.extname(file)],
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-cache'
        }
        let start = 0,
          end = s.size - 1,
          status = 200
        if (req.headers.range) {
          const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range)
          if (!r || (!r[1] && !r[2])) {
            res.writeHead(416, { 'Content-Range': 'bytes */' + s.size })
            return res.end()
          }
          start = r[1] ? Number(r[1]) : Math.max(0, s.size - Number(r[2]))
          end = r[1] && r[2] ? Math.min(end, Number(r[2])) : end
          if (url.startsWith('/assets/audio/music/') && start === 0 && !r[2] && s.size > 262144)
            end = Math.min(end, 65535)
          if (start > end) {
            res.writeHead(416, { 'Content-Range': 'bytes */' + s.size })
            return res.end()
          }
          status = 206
          headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + s.size
        }
        res.writeHead(status, { ...headers, 'Content-Length': end - start + 1 })
        if (req.method === 'HEAD') return res.end()
        const stream = createReadStream(file, { start, end })
        res.on('close', () => stream.destroy())
        stream.on('error', () => res.destroy())
        return stream.pipe(res)
      }
    }
    if (url === '/api/assets' && req.method === 'GET') {
      const found = await Promise.all(ids.map(async (id) => ((await modelPath(id)) ? id : null)))
      return json(res, 200, found.filter(Boolean))
    }
    const model = /^\/assets\/models\/(C0[1-3](?:-walk|-run)?|C0[4-6]|W0[1-6]|P0[78])\.glb$/.exec(url)
    if (model && req.method === 'GET') {
      const file = await modelPath(model[1])
      if (!file) return json(res, 404, {})
      res.writeHead(200, { 'Content-Type': mime['.glb'] })
      return res.end(await readFile(file))
    }
    const oracle = {
      '/api/master-judge': 'master-judge',
      '/api/master-review': 'master-judge',
      '/api/forge-soul': 'forge-soul',
      '/api/forge-skill': 'forge-soul'
    }[url]
    const leaderboard = url === '/api/leaderboard'
    if (oracle || leaderboard) {
      const allowed = leaderboard ? ['GET', 'POST'] : ['POST']
      if (!allowed.includes(req.method)) {
        res.setHeader('Allow', allowed.join(', '))
        return json(res, 405, { error: 'Method not allowed' })
      }
      let body
      if (req.method === 'POST') {
        let size = 0
        const chunks = []
        for await (const chunk of req) {
          size += chunk.length
          if (size > 16000) return json(res, 413, { error: 'Body too large' })
          chunks.push(chunk)
        }
        try {
          body = JSON.parse(Buffer.concat(chunks).toString())
        } catch {
          return json(res, 400, { error: 'JSON required' })
        }
      }
      if (leaderboard) {
        try {
          const { status, data } = hallOfPasses(req.method, body)
          return json(res, status, data)
        } catch {
          return json(res, 503, { error: 'Hall of Passes unavailable' })
        }
      }
      return json(res, 200, await runOracle(oracle, body, process.env, { audit: true }))
    }
    if ((url === '/' || url === '/index.html') && ['GET', 'HEAD'].includes(req.method)) {
      const html = await readFile(path.join(vite ? root : dist, 'index.html'), 'utf8')
      const localTimeout = sglangOracleTimeout(process.env)
      const served = html.replace(
        'name="zhanyuan-service" content="static"',
        'name="zhanyuan-service" content="fullstack"'
      ).replace('</head>', localTimeout === null ? '</head>' :
        `<meta name="zhanyuan-oracle-timeout" content="${localTimeout}"></head>`)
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
if (dev) {
  const { createServer } = await import('vite')
  vite = await createServer({ server: { host, middlewareMode: true, hmr: { server } }, appType: 'spa' })
}
server.listen(port, host, () => console.log(`断刃关  http://${host}:${server.address().port}/`))
