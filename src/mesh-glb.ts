import type { Geometry } from './reconstruction'

export function packGLB(mesh: Geometry): ArrayBuffer {
  const { positions, normals, colors, indices } = mesh
  const parts = [positions, normals, colors, indices]
  let size = 0
  const bufferViews = parts.map((part, i) => {
    const view = { buffer: 0, byteOffset: size, byteLength: part.byteLength, target: i === 3 ? 34963 : 34962 }
    size += part.byteLength
    return view
  })
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i++) { const axis = i % 3; min[axis] = Math.min(min[axis], positions[i]); max[axis] = Math.max(max[axis], positions[i]) }
  const encoded = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0', generator: 'RealityView' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: .92 } }], buffers: [{ byteLength: size }], bufferViews,
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count: normals.length / 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: colors.length / 3, type: 'VEC3' },
      { bufferView: 3, componentType: 5125, count: indices.length, type: 'SCALAR' },
    ],
  }))
  const jsonLength = Math.ceil(encoded.length / 4) * 4
  const result = new ArrayBuffer(28 + jsonLength + size)
  const data = new DataView(result), bytes = new Uint8Array(result)
  data.setUint32(0, 0x46546c67, true); data.setUint32(4, 2, true); data.setUint32(8, result.byteLength, true)
  data.setUint32(12, jsonLength, true); data.setUint32(16, 0x4e4f534a, true)
  bytes.fill(0x20, 20, 20 + jsonLength); bytes.set(encoded, 20)
  data.setUint32(20 + jsonLength, size, true); data.setUint32(24 + jsonLength, 0x004e4942, true)
  parts.forEach((part, i) => bytes.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), 28 + jsonLength + bufferViews[i].byteOffset))
  return result
}
