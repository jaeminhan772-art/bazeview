import { defineConfig } from 'vite'

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  optimizeDeps: { include: ['@huggingface/transformers', 'three', 'three/addons/controls/OrbitControls.js', 'three/addons/loaders/GLTFLoader.js'] },
  server: { host: '0.0.0.0', allowedHosts: true, watch: { ignored: ['**/.baze/**'] } },
  worker: { format: 'es' },
})
