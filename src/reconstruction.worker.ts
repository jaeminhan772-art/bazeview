import { reconstruct, ScanError, type Frame } from './reconstruction'
import { packGLB } from './mesh-glb'

self.addEventListener('message', (event: MessageEvent<{ frames: Frame[]; resolution: number }>) => {
  try {
    const geometry = reconstruct(event.data.frames, event.data.resolution, (stage, percent) => self.postMessage({ kind: 'progress', stage, percent }))
    const glb = packGLB(geometry)
    self.postMessage({ kind: 'done', glb, triangles: geometry.indices.length / 3 }, { transfer: [glb] })
  } catch (error) {
    self.postMessage({ kind: 'error', code: error instanceof ScanError ? error.code : 'unexpected', view: error instanceof ScanError ? error.view : undefined })
  }
})
