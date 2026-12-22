import React, { useEffect, useRef, useState } from 'react'
import { Minus, Plus, RotateCcw, RotateCw } from 'lucide-react'
import { AmbientLight, Box3, DirectionalLight, Group, LoadingManager, MathUtils, PerspectiveCamera, Scene, Spherical, Vector3, WebGLRenderer, type Mesh, type Object3D, type Texture } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

function disposeModel(root: Object3D) {
  const textures = new Set<Texture>()
  root.traverse(model => {
    const mesh = model as Mesh
    mesh.geometry?.dispose()
    if (!mesh.material) return
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value)
      material.dispose()
    }
  })
  textures.forEach(texture => { texture.image?.close?.(); texture.dispose() })
}

type ViewAction = 'plus' | 'minus' | 'turn' | 'left' | 'up' | 'down' | 'reset'

export default function MeshViewer({ url }: { url: string }) {
  const host = useRef<HTMLDivElement>(null)
  const action = useRef<(key: ViewAction) => void>(() => {})
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    const node = host.current!
    let renderer: WebGLRenderer
    try { renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' }) }
    catch { setState('error'); return }
    setState('loading')
    let stopped = false
    let model: Object3D | undefined
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
    renderer.domElement.setAttribute('aria-hidden', 'true')
    node.appendChild(renderer.domElement)
    const scene = new Scene()
    const camera = new PerspectiveCamera(38, 1, .025, 80)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enablePan = false
    controls.minDistance = 1.1
    controls.maxDistance = 12
    const light = new DirectionalLight(0xffffff, 1.85)
    light.position.set(4, 6, 5)
    const fill = new DirectionalLight(0xa7baff, .55)
    fill.position.set(-4, 1, -3)
    scene.add(new AmbientLight(0xffffff, 1.75), light, fill)
    const render = () => { if (!stopped) renderer.render(scene, camera) }
    controls.addEventListener('change', render)
    const reset = () => {
      const far = camera.aspect < 1 ? Math.min(7, 4 / camera.aspect) : 4
      camera.position.set(far * .49, far * .31, far * .82)
      controls.target.set(0, 0, 0); controls.update(); render()
    }
    action.current = key => {
      if (key === 'reset') { reset(); return }
      const spherical = new Spherical().setFromVector3(camera.position.clone().sub(controls.target))
      if (key === 'turn' || key === 'left') spherical.theta += key === 'turn' ? .33 : -.33
      if (key === 'up' || key === 'down') spherical.phi = MathUtils.clamp(spherical.phi + (key === 'up' ? -.2 : .2), .08, Math.PI - .08)
      if (key === 'plus' || key === 'minus') spherical.radius = MathUtils.clamp(spherical.radius * (key === 'plus' ? .82 : 1.22), controls.minDistance, controls.maxDistance)
      camera.position.setFromSpherical(spherical).add(controls.target); controls.update(); render()
    }
    const observer = new ResizeObserver(() => {
      if (!node.clientWidth || !node.clientHeight) return
      camera.aspect = node.clientWidth / node.clientHeight
      camera.updateProjectionMatrix()
      renderer.setSize(node.clientWidth, node.clientHeight, false)
      if (!model) reset(); else render()
    })
    observer.observe(node)
    const manager = new LoadingManager()
    manager.setURLModifier(resource => {
      if (resource === url || /^(blob:|data:)/.test(resource)) return resource
      throw new Error('Only embedded model assets are supported')
    })
    const loader = new GLTFLoader(manager)
    loader.loadAsync(url).then(result => {
      if (stopped) { disposeModel(result.scene); return }
      const bounds = new Box3().setFromObject(result.scene)
      const extent = bounds.getSize(new Vector3()).length()
      if (bounds.isEmpty() || !Number.isFinite(extent) || extent <= 0) { disposeModel(result.scene); setState('error'); return }
      const group = new Group()
      group.add(result.scene)
      group.scale.setScalar(2.1 / extent)
      group.position.copy(bounds.getCenter(new Vector3())).multiplyScalar(-group.scale.x)
      model = group
      scene.add(group)
      reset(); setState('ready')
    }).catch(() => { if (!stopped) setState('error') })
    return () => {
      stopped = true; action.current = () => {}
      observer.disconnect(); controls.dispose()
      if (model) disposeModel(model)
      renderer.dispose(); renderer.domElement.remove()
    }
  }, [url])

  return <>
    <div className="viewer scan-mesh">
      <div ref={host} className="mesh-canvas" tabIndex={state === 'ready' ? 0 : undefined} aria-label="복원된 3D 모델. 방향키로 회전하고 더하기와 빼기 키로 크기를 조절해요." onKeyDown={event => {
        const key = ({ ArrowLeft: 'left', ArrowRight: 'turn', ArrowUp: 'up', ArrowDown: 'down', '+': 'plus', '=': 'plus', '-': 'minus', Home: 'reset' } as Record<string, ViewAction>)[event.key]
        if (key) { event.preventDefault(); action.current(key) }
      }} />
      {state === 'ready' ? <><div className="viewer-badge"><span /> 복원 결과</div><div className="viewer-tools" role="group" aria-label="모델 보기 도구">
        <button type="button" aria-label="확대" title="확대" onClick={() => action.current('plus')}><Plus size={18} /></button><button type="button" aria-label="축소" title="축소" onClick={() => action.current('minus')}><Minus size={18} /></button>
        <button type="button" aria-label="모델 회전" title="모델 회전" onClick={() => action.current('turn')}><RotateCw size={17} /></button><button type="button" aria-label="보기 초기화" title="보기 초기화" onClick={() => action.current('reset')}><RotateCcw size={17} /></button>
      </div></> : <p className="mesh-status" role="status">{state === 'error' ? '이 브라우저에서 모델을 미리 볼 수 없어요. 파일을 내려받아 확인해 주세요.' : '3D 모델을 여는 중…'}</p>}
    </div>
    {state === 'ready' && <p className="viewer-hint">드래그로 회전 · 두 손가락으로 확대·축소</p>}
  </>
}
