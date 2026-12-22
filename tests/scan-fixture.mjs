// Render orthographic views of overlapping colored ellipsoids using analytic ray intersections.
export function scanFrames({ count = 20, width = 160, height = 140, shape = 'vase', background = 'solid' } = {}) {
  const shapes = shape === 'vase'
    ? [[0, -.20, 0, .76, .63, .59], [.23, .52, 0, .37, .49, .35], [.56, -.13, .13, .46, .26, .24]]
    : [[0, 0, 0, .54, .88, .45], [0, .72, 0, .60, .22, .47]]
  return Array.from({ length: count }, (_, frame) => {
    const angle = Math.PI * 2 * frame / count, c = Math.cos(angle), s = Math.sin(angle)
    const pixels = new Uint8ClampedArray(width * height * 4), scale = Math.min(width, height) * .402
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const u = (x - (width - 1) / 2) / scale, v = -(y - (height - 1) / 2) / scale
      let depth = -Infinity, color = [240, 239, 235]
      if (background === 'room') {
        const shade = Math.round(21 * x / width + 19 * y / height)
        color = y > .58 * height ? [192 + shade, 132 + shade, 72 + shade]
          : x < .31 * width ? [55 + shade, 115 + shade, 64 + shade] : [210 + shade, 198 + shade, 160 + shade]
      }
      for (const [cx, cy, cz, rx, ry, rz] of shapes) {
        const ox = (c * u - cx) / rx, oy = (v - cy) / ry, oz = (-s * u - cz) / rz
        const dx = s / rx, dz = c / rz
        const a = dx * dx + dz * dz, b = ox * dx + oz * dz, k = ox * ox + oy * oy + oz * oz - 1
        const disc = b * b - a * k
        if (disc < 0) continue
        const hit = (-b + Math.sqrt(disc)) / a
        if (hit <= depth) continue
        depth = hit
        const wx = c * u + s * hit, wz = -s * u + c * hit
        const band = .5 + .5 * Math.sin(wx * 18 + v * 9 + wz * 7)
        color = [42 + 105 * band, 56 + 40 * (1 - band), 164 + 38 * band]
      }
      pixels.set([...color, 255], (y * width + x) * 4)
    }
    return { pixels, width, height }
  })
}
