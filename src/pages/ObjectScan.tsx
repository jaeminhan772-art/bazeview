import React, { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Aperture, ArrowLeft, ArrowRight, Box, Camera, Check, Download, Images, ImagePlus, LockKeyhole, ScanLine, Sparkles, X } from 'lucide-react'
import { buildScan, MAX_PHOTOS, MIN_PHOTOS, preparePhoto, type ScanPhoto } from '../scan-client'

const MeshViewer = lazy(() => import('../scan-viewer'))
const labels: Record<string, string> = { start: '사진 준비 중…', silhouette: '배경을 걸러내고 물체 윤곽 찾는 중…', volume: '물체 윤곽으로 입체 형태 만드는 중…', mesh: '3D 표면 만드는 중…', color: '사진 색상 입히는 중…' }
const errors: Record<string, string> = {
  background: '번 사진에서 물체를 배경과 구분하기 어려워요. 물체를 가운데 놓고 윤곽이 또렷하게 다시 찍어 주세요.',
  framing: '번 사진의 물체가 잘렸거나 다른 사진과 크기·위치가 달라요. 같은 위치와 배율로 다시 찍어 주세요.',
  empty: '맞물리는 윤곽을 찾지 못했어요. 같은 물체를 한 바퀴 돌며 찍은 순서인지 확인해 주세요.',
  count: '사진을 1~20장 골라 주세요.',
  unexpected: '이 기기에서 복원하지 못했어요. 표준 품질로 다시 시도해 주세요.',
}

function OrbitGuide() {
  return <svg className="orbit-guide" viewBox="0 0 310 170" aria-hidden="true">
    <ellipse cx="155" cy="94" rx="133" ry="46" fill="none" stroke="#6889ce" strokeOpacity=".48" strokeDasharray="4 6" />
    <ellipse cx="155" cy="94" rx="100" ry="34" fill="none" stroke="#4a649c" strokeOpacity=".4" />
    <path d="m155 35 60 34v49l-60 34-60-34V69l60-34Z" fill="#192a49" stroke="#8cacfc" strokeWidth="1.4" />
    <path d="m155 103 60-34m-60 34L95 69m60 34v49m-30-100 60 34v49M125 135V86l60-34" fill="none" stroke="#8cacfc" strokeOpacity=".7" />
    <circle cx="31" cy="110" r="5" fill="#b7a7ff" /><circle cx="114" cy="138" r="5" fill="#94bcff" /><circle cx="250" cy="125" r="5" fill="#b7a7ff" /><circle cx="284" cy="83" r="5" fill="#94bcff" /><circle cx="246" cy="61" r="4" fill="#94bcff" />
    <path d="m262 119 8-6-9-1" stroke="#b7a7ff" strokeWidth="1.4" fill="none" />
  </svg>
}

export default function ObjectScan({ active }: { active: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const files = useRef<ScanPhoto[]>([])
  const reading = useRef(false)
  const controller = useRef<AbortController | null>(null)
  const live = useRef(false)
  const [photos, setPhotos] = useState<ScanPhoto[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [resolution, setResolution] = useState(104)
  const [progress, setProgress] = useState<{ stage: string; percent: number } | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [result, setResult] = useState<{ mesh: string; triangles: number; views: number } | null>(null)
  const [dropping, setDropping] = useState(false)

  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      controller.current?.abort()
      files.current.forEach(photo => URL.revokeObjectURL(photo.thumbnail))
    }
  }, [])
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.mesh) }, [result])

  const busy = !!progress
  const lockPhotos = busy || checking
  const needed = Math.max(0, MIN_PHOTOS - photos.length)
  const currentIndex = photos.findIndex(photo => photo.id === selected)

  async function addPhotos(chosen: File[]) {
    if (!chosen.length || lockPhotos || reading.current) return
    reading.current = true
    setError(''); setNotice(''); setChecking(true)
    const issues = { format: 0, small: 0, large: 0, duplicate: 0, full: 0 }
    try {
      for (const [index, file] of chosen.entries()) {
        if (files.current.length >= MAX_PHOTOS) { issues.full = chosen.length - index; break }
        try {
          const photo = await preparePhoto(file)
          if (!live.current) { URL.revokeObjectURL(photo.thumbnail); return }
          if (files.current.some(old => old.id === photo.id)) { URL.revokeObjectURL(photo.thumbnail); issues.duplicate++ }
          else { files.current = [...files.current, photo]; setPhotos(files.current) }
        } catch (issue) {
          if (!live.current) return
          const reason = (issue as Error).message
          if (reason === 'small' || reason === 'large') issues[reason]++
          else issues.format++
        }
      }
      const notes = [issues.duplicate && `같은 사진 ${issues.duplicate}장을 제외했어요.`, issues.small && `해상도가 낮은 사진 ${issues.small}장을 제외했어요.`, issues.large && `25 MB를 넘는 사진 ${issues.large}장을 제외했어요.`, issues.format && `열 수 없는 사진 ${issues.format}장을 제외했어요. JPG나 PNG로 다시 골라 주세요.`, issues.full && `최대 ${MAX_PHOTOS}장까지 추가할 수 있어요.`]
      setNotice(notes.filter(Boolean).join(' '))
    } finally { reading.current = false; if (live.current) setChecking(false) }
  }

  function removePhoto(id: string) {
    const photo = files.current.find(item => item.id === id)
    if (photo) URL.revokeObjectURL(photo.thumbnail)
    files.current = files.current.filter(item => item.id !== id)
    setPhotos(files.current); setError(''); if (selected === id) setSelected(null)
  }

  function movePhoto(offset: number) {
    const destination = currentIndex + offset
    if (lockPhotos || currentIndex < 0 || destination < 0 || destination >= photos.length) return
    const next = [...files.current]
    const [photo] = next.splice(currentIndex, 1)
    next.splice(destination, 0, photo)
    files.current = next; setPhotos(next); setError('')
  }

  async function run() {
    if (controller.current || needed || checking) return
    const request = new AbortController()
    controller.current = request
    const current = files.current
    setProgress({ stage: 'start', percent: 0 }); setError(''); setNotice(''); setResult(null)
    try {
      const model = await buildScan(current, resolution, (stage, percent) => setProgress({ stage, percent }), request.signal)
      if (!request.signal.aborted && live.current) setResult({ mesh: URL.createObjectURL(new Blob([model.glb], { type: 'model/gltf-binary' })), triangles: model.triangles, views: current.length })
    } catch (issue) {
      if (!request.signal.aborted && live.current) {
        const [code, view] = (issue as Error).message.split(':')
        setError(`${view ?? ''}${errors[code] ?? errors.unexpected}`)
        if (view) setSelected(current[Number(view) - 1]?.id ?? null)
      }
    } finally { controller.current = null; if (live.current) setProgress(null) }
  }

  const chooseFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    void addPhotos(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ''
  }

  return <>
    <div className="workspace scan-workspace">
      <section className="panel" aria-labelledby="scan-input-title">
        <div className="panel-heading"><span className="panel-icon"><ScanLine size={20} /></span><div><h2 id="scan-input-title">스캔 사진</h2><p>원하는 만큼 촬영하거나 골라 주세요 ({MIN_PHOTOS}~{MAX_PHOTOS}장)</p></div><span className="step">01</span></div>
        <div className="source-body scan-source">
          <input ref={input} name="scan-photos" type="file" accept="image/*,.heic,.heif" aria-label="스캔용 사진" multiple hidden onChange={chooseFiles} />
          <input ref={camera} name="scan-camera" type="file" accept="image/*" capture="environment" aria-label="스캔용 사진 촬영" hidden onChange={chooseFiles} />
          <div className={`scan-drop ${dropping ? 'is-drop' : ''}`} onDragOver={event => { event.preventDefault(); if (!lockPhotos) setDropping(true) }} onDragLeave={() => setDropping(false)} onDrop={event => { event.preventDefault(); setDropping(false); void addPhotos(Array.from(event.dataTransfer.files)) }}>
            {photos.length ? <ol className="scan-photos" aria-label="촬영 순서">{photos.map((photo, index) => <li key={photo.id}>
              <button className="use-scan-photo" type="button" disabled={lockPhotos} aria-pressed={selected === photo.id} aria-label={`${index + 1}번 사진 선택`} onClick={() => setSelected(photo.id)}><img src={photo.thumbnail} width={100} height={100} alt="" loading={index >= 8 ? 'lazy' : 'eager'} /><span>{index + 1}</span></button>
              <button className="remove-scan-photo" type="button" disabled={lockPhotos} aria-label={`${index + 1}번 사진 빼기`} onClick={() => removePhoto(photo.id)}><X size={15} /></button>
            </li>)}</ol> : <div className="scan-empty"><div className="empty-symbol"><Images size={27} strokeWidth={1.55} /></div><strong>사진 한 장으로도 시작할 수 있어요</strong><p>바로 촬영하거나 사진 보관함에서 골라 주세요.</p></div>}
          </div>
          <div className="scan-pick"><div className="scan-select-actions"><button type="button" className="action" disabled={lockPhotos || photos.length >= MAX_PHOTOS} onClick={() => input.current?.click()}><ImagePlus size={17} /> 사진 고르기</button><button type="button" className="action scan-camera" disabled={lockPhotos || photos.length >= MAX_PHOTOS} onClick={() => camera.current?.click()}><Camera size={16} /> 촬영</button></div><span className="scan-count" role="status"><strong>{photos.length}/{MAX_PHOTOS}장</strong><span>{checking ? '사진 확인 중…' : needed ? '사진을 추가해 주세요' : photos.length === MAX_PHOTOS ? '최대 장수에 도달했어요' : '지금 이 장수로 만들 수 있어요'}</span></span></div>
          {photos.length > 1 && <div className="scan-order"><p>{currentIndex < 0 ? '촬영 순서대로 배열해 주세요.' : `${currentIndex + 1}번 사진 선택됨`}</p><div className="scan-order-buttons"><button type="button" className="action" disabled={lockPhotos || currentIndex <= 0} onClick={() => movePhoto(-1)}><ArrowLeft size={14} /> 앞으로</button><button type="button" className="action" disabled={lockPhotos || currentIndex < 0 || currentIndex === photos.length - 1} onClick={() => movePhoto(1)}>뒤로 <ArrowRight size={14} /></button></div></div>}
          <div className="scan-quality"><span>표면 해상도</span><div className="switch" role="group" aria-label="표면 해상도"><button type="button" disabled={busy} aria-pressed={resolution === 80} onClick={() => setResolution(80)}>표준</button><button type="button" disabled={busy} aria-pressed={resolution === 104} onClick={() => setResolution(104)}>고품질</button></div></div>
          <button type="button" className="convert" disabled={!!needed || lockPhotos} onClick={() => void run()}><Sparkles size={18} /> {busy ? '3D 복원 중…' : '3D 모델 만들기'}</button>
          {notice && <p className="message scan-muted" role="status">{notice}</p>}
          {error && <p className="message error" role="alert">{error}</p>}
        </div>
      </section>
      <section className="panel" aria-labelledby="scan-result-title">
        <div className="panel-heading"><span className="panel-icon"><Box size={20} /></span><div><h2 id="scan-result-title">복원 모델</h2><p>사진의 윤곽과 색으로 만든 3D 결과</p></div><span className="step">02</span></div>
        <div className="result-body scan-result">
          {result && active ? <Suspense fallback={<div className="scan-stage"><p>3D 화면을 준비하는 중…</p></div>}><MeshViewer url={result.mesh} /></Suspense> : <div className="scan-stage"><OrbitGuide /><strong role="status">{progress ? labels[progress.stage] : '복원한 모델이 여기에 표시돼요'}</strong>{progress ? <div className="reconstruction-meter"><progress max={100} value={progress.percent} aria-label="3D 복원 진행률" /><span>{progress.percent}%</span></div> : <p>앞·옆·뒤 윤곽을 합쳐 하나의 3D 표면을 만들어요.</p>}</div>}
          {busy && <button type="button" className="action scan-retry" onClick={() => controller.current?.abort()}>복원 취소</button>}
          {result && <div className="scan-download"><a className="action" href={result.mesh} download="RealityView_3D.glb"><Download size={17} /> GLB 내려받기</a><span role="status">사진 {result.views}장 · 표면 조각 {result.triangles.toLocaleString('ko-KR')}개</span></div>}
          {result && result.views <= 2 && <p className="message scan-muted">사진에 없는 방향의 두께와 모양은 추정한 결과예요.</p>}
          <div className="capture-tips"><div><Camera size={17} /><strong>촬영하는 법</strong></div><ol><li><Check size={15} /> 배경은 자동으로 빼요. 물체는 화면 가운데 두고 윤곽이 또렷하게 찍어요.</li><li><Check size={15} /> 한 장은 물체의 윤곽이 잘 보이는 각도에서 찍고, 두 장은 앞뒤를 찍어요.</li><li><Check size={15} /> 세 장 이상은 카메라를 고정하고 물체를 일정한 각도로 돌려 한 바퀴를 찍어요.</li></ol></div>
        </div>
      </section>
    </div>
    <div className="notes"><p><LockKeyhole size={16} /> 사진과 모델은 이 기기에서만 처리해요.</p><p><Aperture size={16} /> 윤곽을 합치는 방식이라 깊은 홈이나 가려진 면은 정확하지 않을 수 있어요.</p></div>
  </>
}
