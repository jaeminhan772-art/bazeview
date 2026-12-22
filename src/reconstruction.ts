export type Frame = { width: number; height: number; pixels: Uint8ClampedArray }
export const MIN_PHOTOS = 1
export const MAX_PHOTOS = 20
type Mask = Frame & { distance: Float32Array; left: number; right: number; top: number; bottom: number; center: number }
export type Geometry = { positions: Float32Array; normals: Float32Array; colors: Float32Array; indices: Uint32Array }
export class ScanError extends Error {
  readonly code: 'background' | 'framing' | 'empty' | 'count'
  readonly view?: number
  constructor(code: ScanError['code'], view?: number) { super(code); this.code = code; this.view = view }
}

const median = (values: number[]) => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)] }
const percentile = (values: number[], pos: number) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * pos)]

function distanceFrom(mask: Uint8Array, width: number, height: number, target: number) {
  const inf = width + height
  const d = Float32Array.from(mask, bit => bit === target ? 0 : inf)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x
    if (x > 0) d[i] = Math.min(d[i], d[i - 1] + 1)
    if (y > 0) {
      d[i] = Math.min(d[i], d[i - width] + 1)
      if (x > 0) d[i] = Math.min(d[i], d[i - width - 1] + Math.SQRT2)
      if (x + 1 < width) d[i] = Math.min(d[i], d[i - width + 1] + Math.SQRT2)
    }
  }
  for (let y = height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--) {
    const i = y * width + x
    if (x + 1 < width) d[i] = Math.min(d[i], d[i + 1] + 1)
    if (y + 1 < height) {
      d[i] = Math.min(d[i], d[i + width] + 1)
      if (x > 0) d[i] = Math.min(d[i], d[i + width - 1] + Math.SQRT2)
      if (x + 1 < width) d[i] = Math.min(d[i], d[i + width + 1] + Math.SQRT2)
    }
  }
  return d
}

// Walk in from all four sides, allowing gradual color changes but stopping at
// sharp edges. Separate wall, floor and shadow colors can all be background.
function borderForeground(frame: Frame, threshold: number) {
  const { width: w, height: h, pixels } = frame
  const bits = new Uint8Array(w * h).fill(1)
  const queue = new Int32Array(bits.length)
  let end = 0
  const mark = (i: number) => { if (bits[i]) { bits[i] = 0; queue[end++] = i } }
  for (let x = 0; x < w; x++) { mark(x); mark((h - 1) * w + x) }
  for (let y = 0; y < h; y++) { mark(y * w); mark(y * w + w - 1) }
  const limit = threshold * threshold
  for (let head = 0; head < end; head++) {
    const i = queue[head], x = i % w, p = i * 4
    const follow = (j: number) => {
      if (!bits[j]) return
      const q = j * 4
      const r = pixels[p] - pixels[q], g = pixels[p + 1] - pixels[q + 1], b = pixels[p + 2] - pixels[q + 2]
      if (r * r + g * g + b * b <= limit) mark(j)
    }
    if (x > 0) follow(i - 1)
    if (x + 1 < w) follow(i + 1)
    if (i >= w) follow(i - w)
    if (i + w < bits.length) follow(i + w)
  }
  return bits
}

function solidForeground(frame: Frame) {
  const { width: w, height: h, pixels } = frame
  const edge: number[] = []
  for (let x = 0; x < w; x += 3) edge.push(x, (h - 1) * w + x)
  for (let y = 0; y < h; y += 3) edge.push(y * w, y * w + w - 1)
  const bg = [0, 1, 2].map(channel => median(edge.map(i => pixels[i * 4 + channel])))
  const contrast = (i: number) => {
    const k = i * 4
    return Math.hypot(pixels[k] - bg[0], pixels[k + 1] - bg[1], pixels[k + 2] - bg[2])
  }
  const variation = percentile(edge.map(contrast), .82)
  if (variation > 55) return null
  const threshold = Math.max(24, variation * 1.5 + 12)
  return Uint8Array.from({ length: w * h }, (_, i) => contrast(i) > threshold ? 1 : 0)
}

function foregroundComponent(bits: Uint8Array, w: number, h: number, centered: boolean) {
  const visited = new Uint8Array(bits.length)
  const queue = new Int32Array(bits.length)
  let largest = new Int32Array(0)
  let bestScore = 0
  for (let start = 0; start < bits.length; start++) {
    if (!bits[start] || visited[start]) continue
    queue[0] = start; visited[start] = 1
    let end = 1, central = 0
    for (let head = 0; head < end; head++) {
      const i = queue[head], x = i % w
      const y = (i / w) | 0
      if (x > w * .25 && x < w * .75 && y > h * .25 && y < h * .75) central++
      const add = (n: number) => { if (bits[n] && !visited[n]) { visited[n] = 1; queue[end++] = n } }
      if (x > 0) add(i - 1)
      if (x + 1 < w) add(i + 1)
      if (i >= w) add(i - w)
      if (i + w < bits.length) add(i + w)
    }
    if (centered && (central < .002 * bits.length || central < .10 * end)) continue
    const score = centered ? end + 3 * central : end
    if (score > bestScore) { bestScore = score; largest = queue.slice(0, end) }
  }
  if (largest.length < .012 * w * h || largest.length > .84 * w * h) return null
  let left = w, top = h, right = 0, bottom = 0
  for (const i of largest) {
    const x = i % w, y = (i / w) | 0
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y)
  }
  return { largest, left, right, top, bottom, clipped: left < 2 || top < 2 || right >= w - 2 || bottom >= h - 2 }
}

export function silhouette(frame: Frame, view: number): Mask {
  const { width: w, height: h } = frame
  const solid = solidForeground(frame)
  let component = solid ? foregroundComponent(solid, w, h, false) : null
  let clipped = component?.clipped
  if (!component || component.clipped) {
    for (const threshold of [42, 29, 19]) {
      const candidate = foregroundComponent(borderForeground(frame, threshold), w, h, true)
      if (candidate?.clipped) clipped = true
      if (candidate && !candidate.clipped) { component = candidate; break }
    }
  }
  if (!component || component.clipped) throw new ScanError(clipped ? 'framing' : 'background', view)
  const { largest, left, right, top, bottom } = component
  const bits = new Uint8Array(w * h)
  for (const i of largest) bits[i] = 1
  const outside = distanceFrom(bits, w, h, 1)
  const inside = distanceFrom(bits, w, h, 0)
  for (let i = 0; i < inside.length; i++) inside[i] = bits[i] ? inside[i] - .5 : .5 - outside[i]
  return { ...frame, distance: inside, left, right, top, bottom, center: (left + right) / 2 - (w - 1) / 2 }
}

function sample(mask: Mask, u: number, v: number) {
  if (u < 0 || u >= mask.width - 1 || v < 0 || v >= mask.height - 1) return -24
  const x = u | 0, y = v | 0, a = u - x, b = v - y, i = y * mask.width + x, d = mask.distance
  return (d[i] * (1 - a) + d[i + 1] * a) * (1 - b) + (d[i + mask.width] * (1 - a) + d[i + mask.width + 1] * a) * b
}

const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]

export function reconstruct(frames: Frame[], resolution: number, progress: (stage: string, percent: number) => void): Geometry {
  if (frames.length < MIN_PHOTOS || frames.length > MAX_PHOTOS) throw new ScanError('count')
  const masks = frames.map((frame, i) => {
    if (Math.abs(frame.width / frame.height - frames[0].width / frames[0].height) > .1) throw new ScanError('framing', i)
    const mask = silhouette(frame, i)
    progress('silhouette', 5 + Math.round(23 * (i + 1) / frames.length))
    return mask
  })
  const heights = masks.map(m => m.bottom - m.top)
  const medianHeight = median(heights), centerX = median(masks.map(m => m.center))
  const centerY = median(masks.map(m => (m.top + m.bottom - m.height + 1) / 2))
  const centerTolerance = Math.max(20, medianHeight * .24)
  masks.forEach((m, i) => {
    if (Math.abs(m.center - centerX) > centerTolerance || Math.abs((m.top + m.bottom - m.height + 1) / 2 - centerY) > centerTolerance || Math.abs(heights[i] - medianHeight) > medianHeight * .28) throw new ScanError('framing', i)
  })
  const span = Math.max(...masks.map(m => Math.max(
    Math.abs(m.left - (m.width - 1) / 2 - centerX), Math.abs(m.right - (m.width - 1) / 2 - centerX),
    Math.abs(m.top - (m.height - 1) / 2 - centerY), Math.abs(m.bottom - (m.height - 1) / 2 - centerY),
  )))

  const n = Math.max(40, Math.min(108, Math.round(resolution))), plane = n * n
  const mid = (n - 1) / 2, scale = (span + 5) / (mid - 4)
  const index = (x: number, y: number, z: number) => x + y * n + z * plane
  const cams = masks.map((mask, i) => {
    const angle = i * 2 * Math.PI / masks.length
    return { mask, c: Math.cos(angle), s: Math.sin(angle), u: (mask.width - 1) / 2 + centerX, v: (mask.height - 1) / 2 + centerY }
  })
  // One view (or a front/back pair) leaves the depth unconstrained. Give the
  // silhouette a bounded, rounded thickness instead of extending to the grid edge.
  const shallow = cams.length <= 2
  const halfDepth = Math.max(scale * 2, Math.min(median(masks.map(m => m.right - m.left)), medianHeight) * .22)
  const allowOutlier = cams.length >= 8
  const field = new Float32Array(n * plane).fill(-8)
  for (let z = 1; z < n - 1; z++) {
    const wz = (z - mid) * scale
    if (shallow && Math.abs(wz) > halfDepth + 8) continue
    const bevel = shallow ? scale * 2 * (wz / halfDepth) ** 2 : 0
    const u = cams.map(cam => Float32Array.from({ length: n }, (_, x) => cam.u + cam.c * (x - mid) * scale - cam.s * wz))
    for (let y = 1; y < n - 1; y++) {
      const wy = (y - mid) * scale
      const v = cams.map(cam => cam.v - wy)
      for (let x = 1; x < n - 1; x++) {
        let min = Infinity, next = Infinity
        for (let i = 0; i < cams.length; i++) {
          const d = sample(cams[i].mask, u[i][x], v[i])
          if (d < min) { next = min; min = d } else if (d < next) next = d
          if ((allowOutlier ? next : min) < -8.22) break
        }
        // Keep every available constraint when there are only a few views.
        const outline = (allowOutlier ? next : min) + .22 - bevel
        const distance = shallow ? Math.min(outline, halfDepth - Math.abs(wz)) : outline
        field[index(x, y, z)] = Math.max(-8, Math.min(8, distance))
      }
    }
    if (z % 3 === 0) progress('volume', 29 + Math.round(z * 45 / n))
  }

  const smooth = field.slice()
  for (let z = 1; z < n - 1; z++) for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
    const i = index(x, y, z)
    smooth[i] = field[i] * .62 + .38 / 6 * (field[i - 1] + field[i + 1] + field[i - n] + field[i + n] + field[i - plane] + field[i + plane])
  }

  progress('mesh', 77)
  const ids = new Int32Array(field.length).fill(-1), coords: number[] = [], normals: number[] = [], colors: number[] = [], faces: number[] = []
  const values = new Float32Array(8)
  for (let z = 0; z < n - 1; z++) for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
    let inside = 0
    for (let k = 0; k < 8; k++) { values[k] = smooth[index(x + (k & 1), y + ((k >> 1) & 1), z + (k >> 2))]; if (values[k] >= 0) inside++ }
    if (inside === 0 || inside === 8) continue
    let vx = 0, vy = 0, vz = 0, count = 0
    for (const [a, b] of edges) {
      if ((values[a] >= 0) === (values[b] >= 0)) continue
      const t = values[a] / (values[a] - values[b])
      vx += (a & 1) * (1 - t) + (b & 1) * t
      vy += ((a >> 1) & 1) * (1 - t) + ((b >> 1) & 1) * t
      vz += (a >> 2) * (1 - t) + (b >> 2) * t
      count++
    }
    const dx = values[0] + values[2] + values[4] + values[6] - values[1] - values[3] - values[5] - values[7]
    const dy = values[0] + values[1] + values[4] + values[5] - values[2] - values[3] - values[6] - values[7]
    const dz = values[0] + values[1] + values[2] + values[3] - values[4] - values[5] - values[6] - values[7]
    const length = Math.hypot(dx, dy, dz) || 1
    ids[index(x, y, z)] = coords.length / 3
    coords.push((x + vx / count - mid) * scale, (y + vy / count - mid) * scale, (z + vz / count - mid) * scale)
    normals.push(dx / length, dy / length, dz / length)
  }
  function quad(a: number, b: number, c: number, d: number, outward: boolean) {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    if (outward) faces.push(a, b, c, a, c, d); else faces.push(a, d, c, a, c, b)
  }
  for (let z = 1; z < n - 1; z++) for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
    const i = index(x, y, z), positive = smooth[i] >= 0
    if (positive !== (smooth[i + 1] >= 0)) quad(ids[i - n - plane], ids[i - plane], ids[i], ids[i - n], positive)
    if (positive !== (smooth[i + n] >= 0)) quad(ids[i - 1 - plane], ids[i - 1], ids[i], ids[i - plane], positive)
    if (positive !== (smooth[i + plane] >= 0)) quad(ids[i - 1 - n], ids[i - n], ids[i], ids[i - 1], positive)
  }
  if (coords.length < 300 || !faces.length) throw new ScanError('empty')

  progress('color', 88)
  const toLinear = Float32Array.from({ length: 256 }, (_, i) => i < 11 ? i / 255 / 12.92 : ((i / 255 + .055) / 1.055) ** 2.4)
  for (let i = 0; i < coords.length; i += 3) {
    const [x, y, z] = [coords[i], coords[i + 1], coords[i + 2]]
    let red = 0, green = 0, blue = 0, total = 0
    for (const cam of cams) {
      const u = cam.u + cam.c * x - cam.s * z, v = cam.v - y
      const px = Math.round(u), py = Math.round(v), mask = cam.mask
      if (px < 0 || px >= mask.width || py < 0 || py >= mask.height) continue
      const location = py * mask.width + px, margin = mask.distance[location]
      if (margin < 1) continue
      const facing = Math.max(0, normals[i] * cam.s + normals[i + 2] * cam.c)
      if (shallow && facing < .05) continue
      const weight = (.003 + facing ** 5) * Math.min(1, margin / 5)
      red += toLinear[mask.pixels[location * 4]] * weight
      green += toLinear[mask.pixels[location * 4 + 1]] * weight
      blue += toLinear[mask.pixels[location * 4 + 2]] * weight
      total += weight
    }
    const divisor = total || 1
    colors.push(total ? red / divisor : .32, total ? green / divisor : .32, total ? blue / divisor : .32)
    coords[i] /= span; coords[i + 1] /= span; coords[i + 2] /= span
  }
  return { positions: Float32Array.from(coords), normals: Float32Array.from(normals), colors: Float32Array.from(colors), indices: Uint32Array.from(faces) }
}
