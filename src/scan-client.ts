import type { Frame } from './reconstruction'

export const MIN_PHOTOS = 20
export const MAX_PHOTOS = 48
export type ScanPhoto = { id: string; name: string; frame: Frame; thumbnail: string }
export type ScanResult = { glb: ArrayBuffer; triangles: number }

export async function preparePhoto(file: File): Promise<ScanPhoto> {
  if (!/^image\/(jpeg|png|webp|heic|heif|avif)$/i.test(file.type) && !/\.(jpe?g|png|webp|hei[cf]|avif)$/i.test(file.name)) throw new Error('format')
  if (file.size > 25 * 1024 * 1024) throw new Error('large')
  const id = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())), b => b.toString(16).padStart(2, '0')).join('')
  const source = URL.createObjectURL(file)
  const image = new Image()
  const canvas = document.createElement('canvas')
  try {
    image.src = source
    await image.decode()
    const { naturalWidth: w, naturalHeight: h } = image
    if (Math.min(w, h) < 300 || Math.max(w, h) < 480) throw new Error('small')
    const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
    const resize = (max: number) => {
      const ratio = Math.min(1, max / Math.max(w, h))
      canvas.width = Math.max(1, Math.round(w * ratio)); canvas.height = Math.max(1, Math.round(h * ratio))
      context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
    }
    resize(400)
    const frame = { width: canvas.width, height: canvas.height, pixels: context.getImageData(0, 0, canvas.width, canvas.height).data }
    resize(180)
    const preview = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('format')), 'image/jpeg', .8))
    return { id, name: file.name, frame, thumbnail: URL.createObjectURL(preview) }
  } finally { canvas.width = 0; URL.revokeObjectURL(source) }
}

export function buildScan(photos: ScanPhoto[], resolution: number, onProgress: (stage: string, percent: number) => void, signal: AbortSignal): Promise<ScanResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return }
    const worker = new Worker(new URL('./reconstruction.worker.ts', import.meta.url), { type: 'module' })
    const cleanup = () => { worker.terminate(); signal.removeEventListener('abort', cancel) }
    function cancel() { cleanup(); reject(signal.reason) }
    signal.addEventListener('abort', cancel, { once: true })
    worker.onmessage = ({ data }) => {
      if (data.kind === 'progress') { onProgress(data.stage, data.percent); return }
      cleanup()
      if (data.kind === 'done') resolve({ glb: data.glb, triangles: data.triangles })
      else reject(new Error(data.view === undefined ? data.code : `${data.code}:${data.view + 1}`))
    }
    worker.onerror = () => { cleanup(); reject(new Error('unexpected')) }
    const frames = photos.map(({ frame }) => ({ ...frame, pixels: frame.pixels.slice() }))
    worker.postMessage({ frames, resolution }, frames.map(frame => frame.pixels.buffer))
  })
}
