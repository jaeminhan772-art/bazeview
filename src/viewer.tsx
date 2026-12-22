import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Minus, MoveUpRight, Plus, RotateCcw } from 'lucide-react'
import type { DepthFrame } from './depth'

type Point = { x: number; y: number; z: number; color: string }
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))
const palette = Array.from({ length: 256 }, (_, n) => {
  const t = n / 255
  return `rgb(${Math.round(50 + t ** 2 * 131)},${Math.round(76 + t * 145)},${Math.round(156 + t * 98)})`
})

function terrain(): Point[] {
  const dots: Point[] = []
  const hill = (x: number, z: number, cx: number, cz: number, a: number, sx: number, sz: number) => a * Math.exp(-(((x - cx) / sx) ** 2 + ((z - cz) / sz) ** 2))
  for (let j = 0; j < 79; j++) for (let i = 0; i < 110; i++) {
    const x = (i / 109 - .5) * 2.84
    const z = (j / 78 - .5) * 2.1
    if (Math.abs(x) + Math.abs(z) * .36 > 1.73) continue
    const ridge = hill(x, z, -.48, .26, .81, .41, .39) + hill(x, z, .23, -.23, 1.02, .44, .60) + hill(x, z, .77, .14, .46, .32, .42)
    const grit = Math.sin(x * 31 + z * 21) * Math.cos(x * 17 - z * 37) * (.01 + ridge * .085)
    const y = ridge + grit + Math.sin(x * 7 - z * 6) * .035
    dots.push({ x, y: y - .29, z, color: palette[Math.round(clamp(48 + y * 164 + 29 * Math.sin(i * 8.8 + j * 6.7), 0, 255))] })
  }
  return dots
}
const sample = terrain()

function photoPoints({ width, height, depth, rgba }: DepthFrame, mode: 'original' | 'depth'): Point[] {
  const dots: Point[] = []
  const size = Math.max(width, height)
  const columns = Math.max(1, Math.round(width / size * 168))
  const rows = Math.max(1, Math.round(height / size * 168))
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const px = Math.min(width - 1, Math.floor((i + .5) / columns * width))
    const py = Math.min(height - 1, Math.floor((j + .5) / rows * height))
    const index = py * width + px
    const n = depth[index]
    const offset = index * 4
    dots.push({ x: (px + .5 - width / 2) * 2.7 / size, y: (height / 2 - py - .5) * 2.7 / size,
      z: (n / 255 - .5) * .95, color: mode === 'depth' ? palette[n] : `rgb(${rgba[offset]},${rgba[offset + 1]},${rgba[offset + 2]})` })
  }
  return dots
}

const baseView = (isExample: boolean) => isExample ? { yaw: .47, pitch: .60, zoom: .94 } : { yaw: .18, pitch: .12, zoom: 1 }

export default function Viewer({ frame, mode, strength }: { frame: DepthFrame | null; mode: 'original' | 'depth'; strength: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const pointer = useRef<{id: number; x: number; y: number} | null>(null)
  const [view, setView] = useState(() => baseView(!frame))
  const points = useMemo(() => frame ? photoPoints(frame, mode) : sample, [frame, mode])
  useEffect(() => setView(baseView(!frame)), [frame])

  useEffect(() => {
    const target = canvas.current!
    const ctx = target.getContext('2d')!
    let request = 0
    const draw = () => {
      const w = target.clientWidth
      const h = target.clientHeight
      if (!w || !h) return
      const dpr = Math.min(devicePixelRatio || 1, 2)
      if (target.width !== Math.round(w * dpr)) target.width = Math.round(w * dpr)
      if (target.height !== Math.round(h * dpr)) target.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const sinY = Math.sin(view.yaw), cosY = Math.cos(view.yaw), sinX = Math.sin(view.pitch), cosX = Math.cos(view.pitch)
      const scale = Math.min(w * .26, h * (frame ? .29 : .38)) * view.zoom
      const project = (x: number, y: number, z: number) => {
        const horizontal = x * cosY + z * sinY
        const yz = z * cosY - x * sinY
        const elevation = y * cosX - yz * sinX
        const distance = y * sinX + yz * cosX
        const perspective = 6 / (6 - distance)
        return { x: w / 2 + horizontal * scale * perspective, y: h * .51 - elevation * scale * perspective, distance, perspective }
      }
      if (!frame) {
        function line(x1: number, z1: number, x2: number, z2: number) {
          const a = project(x1, -.34, z1), b = project(x2, -.34, z2)
          ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y)
        }
        ctx.beginPath()
        for (let i = -8; i <= 8; i++) { line(i * .235, -1.63, i * .235, 1.63); line(-1.88, i * .204, 1.88, i * .204) }
        ctx.strokeStyle = '#38568682'
        ctx.lineWidth = .75
        ctx.stroke()
      }
      const factor = strength / 100
      const dots = points.map(point => ({ ...project(point.x, frame ? point.y : point.y * factor, frame ? point.z * factor : point.z), color: point.color }))
      dots.sort((a, b) => a.distance - b.distance)
      for (const p of dots) {
        const side = frame ? Math.max(1, scale * p.perspective * .023) : clamp(scale * p.perspective * .018, .85, 3.3)
        ctx.fillStyle = p.color
        ctx.fillRect(p.x - side / 2, p.y - side / 2, side, side)
      }
    }
    const queue = () => { cancelAnimationFrame(request); request = requestAnimationFrame(draw) }
    const observer = new ResizeObserver(queue)
    observer.observe(target)
    queue()
    return () => { observer.disconnect(); cancelAnimationFrame(request) }
  }, [frame, points, strength, view])

  function zoom(direction: number) {
    setView(old => ({ ...old, zoom: clamp(old.zoom * 1.17 ** direction, .55, 2.8) }))
  }
  function turn(yaw: number, pitch: number) {
    setView(old => ({ ...old, yaw: old.yaw + yaw, pitch: clamp(old.pitch + pitch, -1.45, 1.45) }))
  }
  useEffect(() => {
    const el = canvas.current!
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || document.activeElement !== el) return
      event.preventDefault()
      zoom(event.deltaY < 0 ? 1 : -1)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])

  return <div className="viewer">
    <canvas ref={canvas} tabIndex={0} aria-label={frame ? '변환한 3D 장면. 방향키로 돌리고 더하기, 빼기 키로 확대, 축소해요.' : '예시 3D 점 구름. 방향키로 돌리고 더하기, 빼기 키로 확대, 축소해요.'}
      onPointerDown={event => { if (event.button !== 0) return; event.currentTarget.focus({ preventScroll: true }); event.currentTarget.setPointerCapture(event.pointerId); pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY } }}
      onPointerMove={event => { const old = pointer.current; if (old?.id !== event.pointerId) return; turn((event.clientX - old.x) * .009, (event.clientY - old.y) * .009); pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY } }}
      onLostPointerCapture={() => { pointer.current = null }}
      onKeyDown={event => {
        switch (event.key) {
          case 'ArrowLeft': turn(-.16, 0); break
          case 'ArrowRight': turn(.16, 0); break
          case 'ArrowUp': turn(0, -.15); break
          case 'ArrowDown': turn(0, .15); break
          case '+': case '=': zoom(1); break
          case '-': zoom(-1); break
          case 'Home': setView(baseView(!frame)); break
          default: return
        }
        event.preventDefault()
      }} />
    <div className="viewer-badge"><span /> {frame ? '변환 결과' : '예시 장면'}</div>
    <div className="viewer-tools" aria-label="3D 보기 도구"><button type="button" aria-label="확대" title="확대" onClick={() => zoom(1)}><Plus size={17} /></button><button type="button" aria-label="축소" title="축소" onClick={() => zoom(-1)}><Minus size={17} /></button><button type="button" aria-label="회전" title="회전" onClick={() => turn(.32, 0)}><MoveUpRight size={16} /></button><button type="button" aria-label="보기 초기화" title="보기 초기화" onClick={() => setView(baseView(!frame))}><RotateCcw size={16} /></button></div>
    <div className="axis" aria-hidden="true"><svg viewBox="0 0 56 47"><path d="M26 26 26 9" stroke="#83a6f6"/><path d="M26 26 43 34" stroke="#b7a2fe"/><path d="M26 26 11 35" stroke="#57bcd9"/><circle cx="26" cy="26" r="2" fill="#d5deef"/><text x="23" y="7" fill="#a0bcff">Y</text><text x="45" y="39" fill="#c5b6ff">X</text><text x="4" y="43" fill="#7ccadd">Z</text></svg></div>
  </div>
}
