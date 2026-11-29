import { presentations } from './server/presentation.mjs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { existsSync, readdirSync } from 'node:fs'
const modelDir = new URL('./public/assets/models/', import.meta.url)
const models = (existsSync(modelDir) ? readdirSync(modelDir) : [])
  .filter((f) => /^(C0[1-3](?:-walk|-run)?|C0[4-6]|W0[1-6]|P0[78])\.glb$/.test(f))
  .map((f) => f.slice(0, -4))

export default defineConfig({
  plugins: [
    {
      name: 'zhanyuan-presentation',
      configureServer(server) {
        server.middlewares.use('/assets/presentation.json', async (_, res) => {
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Cache-Control', 'no-store')
          res.end(
            JSON.stringify(
              await presentations([fileURLToPath(new URL('./public/assets', import.meta.url))])
            )
          )
        })
      },
      async generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'assets/presentation.json',
          source: JSON.stringify(
            await presentations([fileURLToPath(new URL('./public/assets', import.meta.url))])
          )
        })
      }
    }
  ],
  define: { __PACKAGED_MODELS__: JSON.stringify(models) },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/three/build/three.core.')) return 'three-core'
          if (id.includes('/three/build/three.module.')) return 'three-webgl'
          if (
            id.includes('/three/examples/jsm/loaders/') ||
            id.includes('/three/examples/jsm/utils/SkeletonUtils')
          )
            return 'gltf'
        }
      }
    }
  }
})
