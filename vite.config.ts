import { defineConfig } from 'vite'

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  optimizeDeps: { include: ['@huggingface/transformers'] },
  server: { host: '0.0.0.0', allowedHosts: true, watch: { ignored: ['**/.baze/**'] } },
  worker: { format: 'es' },
})
