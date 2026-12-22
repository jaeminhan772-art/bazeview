import { env, pipeline, RawImage, type DepthEstimationPipeline } from '@huggingface/transformers'
import type { DepthRequest } from './depth'

env.allowLocalModels = false
if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1
let model: DepthEstimationPipeline | undefined

self.addEventListener('message', async (event: MessageEvent<DepthRequest>) => {
  const { width, height, rgb } = event.data
  try {
    model ??= await pipeline<'depth-estimation'>('depth-estimation', 'onnx-community/depth-anything-v2-small', {
      device: 'wasm', dtype: 'q8', revision: '4472b7362082ad9968fee890ca0f1e5aca36b93d',
      progress_callback: info => {
        if (info.status === 'progress' && info.file.endsWith('.onnx') && Number.isFinite(info.progress)) {
          self.postMessage({ state: 'progress', label: `깊이 모델 내려받는 중… ${Math.round(info.progress)}%` })
        }
      },
    })
    self.postMessage({ state: 'progress', label: '사진의 깊이 계산 중…' })
    // Keep extreme panoramas from ballooning at the model's aspect-preserving resize.
    const paddedWidth = Math.max(width, Math.ceil(height / 3))
    const paddedHeight = Math.max(height, Math.ceil(width / 3))
    const x0 = Math.floor((paddedWidth - width) / 2)
    const y0 = Math.floor((paddedHeight - height) / 2)
    let input = rgb
    if (x0 || y0 || paddedWidth !== width || paddedHeight !== height) {
      input = new Uint8Array(paddedWidth * paddedHeight * 3)
      for (let y = 0; y < paddedHeight; y++) for (let x = 0; x < paddedWidth; x++) {
        const p = (Math.min(height - 1, Math.max(0, y - y0)) * width + Math.min(width - 1, Math.max(0, x - x0))) * 3
        input.set(rgb.subarray(p, p + 3), (y * paddedWidth + x) * 3)
      }
    }
    const output = await model(new RawImage(input, paddedWidth, paddedHeight, 3))
    const map = (Array.isArray(output) ? output[0] : output).depth
    const depth = new Uint8Array(width * height)
    for (let y = 0; y < height; y++) {
      const start = (y + y0) * paddedWidth + x0
      depth.set(map.data.subarray(start, start + width), y * width)
    }
    self.postMessage({ state: 'done', depth }, { transfer: [depth.buffer] })
  } catch {
    self.postMessage({ state: 'error' })
  }
})
