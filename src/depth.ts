export type DepthFrame = { width: number; height: number; rgba: Uint8ClampedArray; depth: Uint8Array }
export type DepthRequest = { width: number; height: number; rgb: Uint8Array }
type Reply = { state: 'progress'; label: string } | { state: 'done'; depth: Uint8Array } | { state: 'error' }

let worker: Worker | undefined

export async function estimateDepth(photo: {url: string; width: number; height: number}, onProgress: (label: string) => void): Promise<DepthFrame> {
  const image = new Image()
  image.src = photo.url
  await image.decode()
  const scale = Math.min(560 / Math.max(photo.width, photo.height), 1)
  const width = Math.max(1, Math.round(photo.width * scale))
  const height = Math.max(1, Math.round(photo.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#222'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(image, 0, 0, width, height)
  const { data: rgba } = ctx.getImageData(0, 0, width, height)
  const rgb = new Uint8Array(width * height * 3)
  for (let i = 0; i < width * height; i++) rgb.set(rgba.subarray(i * 4, i * 4 + 3), i * 3)
  return new Promise((resolve, reject) => {
    const active = worker ??= new Worker(new URL('./depth.worker.ts', import.meta.url), { type: 'module' })
    function clean() {
      window.clearTimeout(timeout)
      active.removeEventListener('message', receive)
      active.removeEventListener('error', fail)
    }
    function fail() {
      clean()
      active.terminate()
      worker = undefined
      reject(new Error('Depth estimation failed'))
    }
    function receive(event: MessageEvent<Reply>) {
      const message = event.data
      if (message.state === 'progress') onProgress(message.label)
      else if (message.state === 'done' && message.depth.length === width * height) {
        clean()
        resolve({ width, height, rgba, depth: message.depth })
      } else fail()
    }
    const timeout = window.setTimeout(fail, 150_000)
    active.addEventListener('message', receive)
    active.addEventListener('error', fail)
    active.postMessage({ width, height, rgb } satisfies DepthRequest, [rgb.buffer])
  })
}
