import { defineConfig } from 'vite'
import { existsSync, readdirSync } from 'node:fs'
const modelDir = new URL('./public/assets/models/', import.meta.url)
const models = (existsSync(modelDir) ? readdirSync(modelDir) : [])
  .filter((f) => /^(C0[1-3](?:-walk|-run)?|W0[1-3])\.glb$/.test(f))
  .map((f) => f.slice(0, -4))

export default defineConfig({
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
