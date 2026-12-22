import assert from 'node:assert/strict'
import { test } from 'node:test'
import { packGLB } from '../src/mesh-glb.ts'
import { reconstruct, ScanError } from '../src/reconstruction.ts'
import { scanFrames } from './scan-fixture.mjs'

test('multiple ordered views reconstruct a closed colored surface, not a fixed model', () => {
  const result = reconstruct(scanFrames(), 54, () => {})
  const other = reconstruct(scanFrames({ shape: 'tall' }), 54, () => {})
  assert.ok(result.indices.length > 1500)
  assert.notEqual(result.indices.length, other.indices.length)
  assert.equal(result.normals.length, result.positions.length)
  assert.ok(result.positions.every(Number.isFinite) && result.normals.every(Number.isFinite))
  assert.ok(result.colors.some(value => value < .15) && result.colors.some(value => value > .3))
  const allEdges = new Map()
  let directional = 0
  for (let i = 0; i < result.indices.length; i += 3) {
    const [a, b, c] = result.indices.subarray(i, i + 3)
    for (const [left, right] of [[a, b], [b, c], [c, a]]) {
      assert.ok(left < result.positions.length / 3)
      const key = `${Math.min(left, right)}:${Math.max(left, right)}`
      allEdges.set(key, (allEdges.get(key) ?? 0) + 1)
    }
    const p = result.positions, n = result.normals
    const x = p[b*3]-p[a*3], y = p[b*3+1]-p[a*3+1], z = p[b*3+2]-p[a*3+2]
    const u = p[c*3]-p[a*3], v = p[c*3+1]-p[a*3+1], w = p[c*3+2]-p[a*3+2]
    directional += (y*w-z*v)*n[a*3] + (z*u-x*w)*n[a*3+1] + (x*v-y*u)*n[a*3+2] > 0 ? 1 : 0
  }
  assert.ok([...allEdges.values()].filter(count => count !== 2).length / allEdges.size < .01, 'near-watertight edges')
  assert.ok(directional / (result.indices.length / 3) > .95, 'consistent winding')
  const binary = packGLB(result), header = new DataView(binary)
  assert.equal(header.getUint32(0, true), 0x46546c67)
  assert.equal(header.getUint32(8, true), binary.byteLength)
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(binary, 20, header.getUint32(12, true))))
  assert.equal(json.meshes[0].primitives[0].attributes.COLOR_0, 2)
})

test('a photo without a foreground object identifies the offending view', () => {
  const frames = scanFrames()
  frames[3].pixels.fill(241)
  assert.throws(() => reconstruct(frames, 40, () => {}), error => error instanceof ScanError && error.code === 'background' && error.view === 3)
})
