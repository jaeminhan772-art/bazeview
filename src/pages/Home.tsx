import React, { useEffect, useRef, useState } from 'react'
import { Aperture, Box, Camera, ChevronRight, CircleHelp, Crosshair, ImagePlus, Layers3, LockKeyhole, Mouse, ScanLine, Sparkles, Upload } from 'lucide-react'
import Viewer from '../viewer'
import { estimateDepth, type DepthFrame } from '../depth'
import ObjectScan from './ObjectScan'

type Photo = { url: string; width: number; height: number }
type CameraState = 'idle' | 'opening' | 'on'

export default function Home() {
  const [mode, setMode] = useState<'object' | 'fast'>('object')
  const [help, setHelp] = useState(false)
  return <>
    <a className="skip" href="#studio">스튜디오로 바로가기</a>
    <header className="topbar"><div className="top-inner">
      <div className="brand"><span className="brand-mark"><Box size={21} /></span><span>리얼리티뷰<small translate="no">RealityView</small></span></div>
      <div className="top-actions"><span className="local-badge"><span /> 기기에서 처리</span><button type="button" className="help-button" onClick={() => setHelp(!help)} aria-expanded={help} aria-controls="guide"><CircleHelp size={17} /> 사용 안내</button></div>
    </div></header>
    <main id="studio" className="main">
      <div className="intro"><div className="breadcrumb">리얼리티뷰 <ChevronRight size={14} /> <span>스튜디오</span></div>
        <h1>3D 변환 스튜디오</h1><p>{mode === 'object' ? '한 물체를 여러 각도에서 찍어, 표면과 색까지 3D로 복원해 보세요.' : '카메라로 담거나 사진을 불러와, 평면 이미지에 깊이를 더해 보세요.'}</p></div>
      <div className="studio-mode" role="group" aria-label="변환 방식">
        <button type="button" aria-pressed={mode === 'object'} onClick={() => setMode('object')}><Box size={18} /><span><strong>고품질 물체 스캔</strong><small>여러 각도의 사진</small></span></button>
        <button type="button" aria-pressed={mode === 'fast'} onClick={() => setMode('fast')}><Layers3 size={18} /><span><strong>한 장 빠른 변환</strong><small>사진 한 장으로 깊이 추정</small></span></button>
      </div>
      <div id="guide" className="help-panel" hidden={!help}><strong>사용 안내</strong><p>{mode === 'object' ? '단색 배경 앞에서 카메라를 물체 중간 높이에 두고, 물체를 조금씩 돌려 한 바퀴를 찍어 주세요. 예를 들어 24장이면 약 15°씩 돌리고, 마지막에 처음 각도를 다시 찍지 않아도 돼요. 사진의 배율과 방향을 유지하고 촬영 순서대로 넣어 주세요.' : '사진을 준비한 뒤 ‘3D 변환’을 눌러 주세요. 처음에는 모델을 내려받는 데 시간이 걸릴 수 있어요. 3D 화면은 드래그나 방향키로 돌릴 수 있어요.'}</p></div>
      <section hidden={mode !== 'object'} aria-label="고품질 물체 스캔"><ObjectScan active={mode === 'object'} /></section>
      {mode === 'fast' && <FastScan />}
    </main>
    <footer className="footer"><span>리얼리티뷰</span><span><Upload size={14} /> 앱에 사진을 보관하지 않아요</span></footer>
  </>
}

function FastScan() {
  const input = useRef<HTMLInputElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const alive = useRef(false)
  const sourceRequest = useRef(0)
  const cameraRequest = useRef(0)
  const [camera, setCamera] = useState<CameraState>('idle')
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [result, setResult] = useState<DepthFrame | null>(null)
  const [preview, setPreview] = useState<'example' | 'original' | 'depth'>('example')
  const [strength, setStrength] = useState(100)
  const [dragging, setDragging] = useState(false)
  const [loadingPhoto, setLoadingPhoto] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      cameraRequest.current++
      stream.current?.getTracks().forEach(track => track.stop())
    }
  }, [])
  useEffect(() => {
    if (camera === 'on' && video.current) video.current.srcObject = stream.current
  }, [camera])
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url) }, [photo])

  function stopCamera() {
    cameraRequest.current++
    stream.current?.getTracks().forEach(track => track.stop())
    stream.current = null
    setCamera('idle')
  }

  async function openCamera() {
    setError('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('이 화면에서는 카메라를 열 수 없어요. 사진 불러오기를 이용해 주세요.')
      return
    }
    const request = ++cameraRequest.current
    setCamera('opening')
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false })
      if (!alive.current || request !== cameraRequest.current) {
        media.getTracks().forEach(track => track.stop())
        return
      }
      stream.current = media
      media.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (stream.current !== media) return
        stopCamera()
        setError('카메라 연결이 끊겼어요. 다시 열거나 사진을 불러와 주세요.')
      }, { once: true })
      setCamera('on')
    } catch (issue) {
      if (!alive.current || request !== cameraRequest.current) return
      setCamera('idle')
      setError(issue instanceof DOMException && issue.name === 'NotAllowedError'
        ? '카메라 권한이 없어요. 브라우저에서 허용하거나 사진을 불러와 주세요.'
        : '카메라를 열지 못했어요. 연결을 확인하거나 사진을 불러와 주세요.')
    }
  }

  async function loadPhoto(file: Blob) {
    if (progress) return
    const request = ++sourceRequest.current
    setError('')
    if (file.size > 20 * 1024 * 1024) {
      setLoadingPhoto(false)
      setError('사진이 너무 커요. 20 MB 이하로 불러와 주세요.')
      return
    }
    stopCamera()
    setLoadingPhoto(true)
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.src = url
    try {
      await img.decode()
      if (!alive.current || request !== sourceRequest.current) { URL.revokeObjectURL(url); return }
      setPhoto({ url, width: img.naturalWidth, height: img.naturalHeight })
      setResult(null)
      setPreview('example')
      setStrength(100)
    } catch {
      URL.revokeObjectURL(url)
      if (request === sourceRequest.current) setError('사진을 열지 못했어요. JPG, PNG 또는 WebP 사진으로 다시 시도해 주세요.')
    } finally {
      if (request === sourceRequest.current) setLoadingPhoto(false)
    }
  }

  function capture() {
    const source = video.current
    if (!source?.videoWidth) { setError('카메라 영상이 준비되면 다시 촬영해 주세요.'); return }
    const canvas = document.createElement('canvas')
    canvas.width = source.videoWidth
    canvas.height = source.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) { setError('사진을 촬영하지 못했어요. 사진을 불러와 주세요.'); return }
    ctx.drawImage(source, 0, 0)
    stopCamera()
    canvas.toBlob(blob => { if (blob && alive.current) void loadPhoto(blob) }, 'image/jpeg', .92)
  }

  async function convert() {
    if (!photo || progress) return
    setError('')
    setProgress('깊이 모델 준비 중…')
    try {
      const frame = await estimateDepth(photo, setProgress)
      if (!alive.current) return
      setResult(frame)
      setPreview('original')
    } catch {
      if (alive.current) setError('3D로 변환하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.')
    } finally { if (alive.current) setProgress(null) }
  }

  const busy = Boolean(progress) || loadingPhoto
  const example = preview === 'example'

  return <>
      <div className="workspace">
        <section className="panel" aria-labelledby="source-title">
          <div className="panel-heading"><span className="panel-icon"><ScanLine size={20} /></span><div><h2 id="source-title">원본 이미지</h2><p>장면을 촬영하거나 불러오세요</p></div><span className="step">01</span></div>
          <div className="source-body">
            <div className={`source-view ${dragging ? 'is-drop' : ''}`} onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); const file = event.dataTransfer.files[0]; if (file && !busy) void loadPhoto(file) }}>
              {camera === 'on' ? <video ref={video} autoPlay playsInline muted aria-label="카메라 영상" /> : photo && camera !== 'opening' ? <img src={photo.url} width={photo.width} height={photo.height} alt="3D 변환에 사용할 원본" /> : <>
                <span className="finder corner-tl" /><span className="finder corner-tr" /><span className="finder corner-bl" /><span className="finder corner-br" />
                <div className="empty"><div className="empty-symbol"><Aperture size={30} strokeWidth={1.5} /></div><strong>{camera === 'opening' ? '카메라 연결 중…' : loadingPhoto ? '사진 읽는 중…' : '장면을 준비해 주세요'}</strong><p>{camera === 'opening' ? '브라우저에서 카메라를 허용해 주세요.' : '카메라로 촬영하거나 이곳에 사진을 놓아 보세요.'}</p></div>
              </>}
              {photo && camera === 'idle' && <span className="image-size">{photo.width} × {photo.height}</span>}
            </div>
            <input ref={input} type="file" accept="image/*" name="photo" aria-label="원본 사진" hidden onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void loadPhoto(file) }} />
            <div className="source-actions">
              <button type="button" className="action" disabled={busy} onClick={camera === 'on' ? capture : camera === 'opening' ? stopCamera : openCamera}><Camera size={17} /> {camera === 'on' ? '사진 촬영' : camera === 'opening' ? '연결 취소' : '카메라 열기'}</button>
              <button type="button" className="action" disabled={busy} onClick={() => input.current?.click()}><ImagePlus size={17} /> 사진 불러오기</button>
            </div>
            <button type="button" className="convert" disabled={!photo || busy || camera !== 'idle'} onClick={convert}><Sparkles size={17} /> {progress ?? '3D 변환'}</button>
            {error && <p className="message error" role="alert">{error}</p>}
          </div>
        </section>
        <section className="panel result-panel" aria-labelledby="result-title">
          <div className="panel-heading"><span className="panel-icon"><Box size={20} /></span><div><h2 id="result-title">3D 미리보기</h2><p>깊이가 더해진 장면을 살펴보세요</p></div><span className="step">02</span></div>
          <div className="result-body">
            <Viewer frame={example ? null : result} mode={preview === 'depth' ? 'depth' : 'original'} strength={strength} />
            <div className="result-controls">
              <div className="switch" role="group" aria-label="3D 보기 모드"><button type="button" aria-pressed={example} onClick={() => setPreview('example')}>예시</button><button type="button" disabled={!result} aria-pressed={preview === 'original'} onClick={() => setPreview('original')}>원본 색상</button><button type="button" disabled={!result} aria-pressed={preview === 'depth'} onClick={() => setPreview('depth')}>깊이 색상</button></div>
              <label className="intensity"><Layers3 size={15} /><span>깊이</span><input name="strength" type="range" min={0} max={180} value={strength} onChange={event => setStrength(Number(event.target.value))} /><output>{strength}%</output></label>
            </div>
            <p className="viewer-hint"><Mouse size={15} /> 드래그로 회전 <span /> 클릭 후 스크롤로 확대·축소</p>
          </div>
        </section>
      </div>
      <div className="notes"><p><LockKeyhole size={16} /> 사진은 이 기기에서만 처리하며 외부로 보내지 않아요.</p><p><Crosshair size={16} /> 한 장의 사진으로 상대 깊이를 추정해요. 보이지 않는 뒷면은 만들지 않아요.</p></div>
      <div role="status" className="sr-only">{progress || (result ? '3D 변환이 끝났어요.' : photo ? '원본 사진을 불러왔어요.' : '')}</div>
  </>
}
