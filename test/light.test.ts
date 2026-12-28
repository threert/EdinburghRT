import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fitted, original, parted } from '../tools/normals.ts'
import { Store, write, type Piece } from '../tools/pieces.ts'
import { blocker, tracer, tree } from '../tools/sight.ts'
import { withoutLight } from '../tools/walk-cache.ts'

const dice = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647

test('pieces that are drawn as coarse lie next to each other, over one block of vertices', () => {
  const piece = (vertices: number, lods: number[][], errors: number[]): Piece => ({
    position: new Float32Array(3 * vertices), normal: new Int8Array(4 * vertices), color: new Uint16Array(4 * vertices), uv: new Float32Array(2 * vertices),
    lods: lods.map((lod) => new Uint32Array(lod)), errors, sphere: [0, 0, 0, 1],
  })
  const store = new Store(), { block, pieces } = write(store, [piece(5, [[0, 1, 2, 2, 1, 3], [0, 1, 4]], [0.1, 0.3]), piece(4, [[0, 1, 2, 0, 2, 3]], [0.1]), piece(3, [[2, 1, 0]], [0.3])])
  const [count, , , , , bytes, at, total] = block as number[], { bytes: file } = store
  assert.deepEqual([count, bytes, total], [12, 2, 18])
  const index = [...new Uint16Array(file.buffer, file.byteOffset + at!, total)]
  // The two at 0.1 m, then the two at 0.3 m, each over its own vertices.
  assert.deepEqual(index, [0, 1, 2, 2, 1, 3, 5, 6, 7, 5, 7, 8, 0, 1, 4, 11, 10, 9])
  assert.deepEqual(pieces.map(([first, , starts, counts]) => [first, starts, counts]), [[0, [0, 12], [6, 3]], [5, [6], [6]], [9, [15], [3]]])
})

test('a ray finds the nearest triangle, and whether anything is in its way', () => {
  const random = dice(3), corners = new Float32Array(9 * 400)
  for (let t = 0; t < 400; t++) {
    const middle = [0, 1, 2].map(() => 20 * random() - 10)
    for (let k = 0; k < 9; k++) corners[9 * t + k] = middle[k % 3]! + 3 * random() - 1.5
  }
  const made = tree(corners, Uint32Array.from({ length: 400 }, (_, i) => i)), trace = tracer(made), blocked = blocker(made)
  let hits = 0
  for (let i = 0; i < 600; i++) {
    const from = [0, 1, 2].map(() => 30 * random() - 15), way = [0, 1, 2].map(() => random() - 0.5), long = Math.hypot(...way), [dx, dy, dz] = way.map((v) => v / long) as [number, number, number]
    let nearest = Infinity, owner = -1
    for (let t = 0; t < 400; t++) {
      // Möller and Trumbore, one triangle after the other.
      const [a, b, c] = [0, 3, 6].map((k) => corners.subarray(9 * t + k, 9 * t + k + 3)) as [Float32Array, Float32Array, Float32Array]
      const cross = (p: number[], q: number[]) => [p[1]! * q[2]! - p[2]! * q[1]!, p[2]! * q[0]! - p[0]! * q[2]!, p[0]! * q[1]! - p[1]! * q[0]!], dot = (p: number[], q: number[]) => p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!
      const e = [0, 1, 2].map((k) => b[k]! - a[k]!), f = [0, 1, 2].map((k) => c[k]! - a[k]!), p = cross([dx, dy, dz], f), det = dot(e, p)
      if (Math.abs(det) < 1e-9) continue
      const s = [0, 1, 2].map((k) => from[k]! - a[k]!), u = dot(s, p) / det, q = cross(s, e), v = dot([dx, dy, dz], q) / det, far = dot(f, q) / det
      if (u >= 0 && v >= 0 && u + v <= 1 && far > 1e-4 && far < nearest) { nearest = far; owner = t }
    }
    const [x, y, z] = from as [number, number, number], got = trace(x, y, z, dx, dy, dz)
    assert.equal(got.part, owner)
    if (owner < 0) { assert.ok(!blocked(x, y, z, dx, dy, dz, 1000)); continue }
    hits++
    assert.ok(blocked(x, y, z, dx, dy, dz, nearest + 0.01))
    assert.ok(!blocked(x, y, z, dx, dy, dz, nearest - 0.01))
  }
  assert.ok(hits > 50, `${hits} rays that hit`)
})

test('a package is made without the light street, which stays', () => {
  const root = mkdtempSync(join(tmpdir(), 'walk-')), folder = join(root, 'walk', 'scene')
  try {
    mkdirSync(folder, { recursive: true })
    for (const name of ['light.json', 'light.bin', 'sky.bin', 'still.bin', 'still.json']) writeFileSync(join(folder, name), name)
    assert.deepEqual(withoutLight(root, () => readdirSync(folder)), ['sky.bin'])
    assert.throws(() => withoutLight(root, () => { throw new Error('no') }), /no/)
    assert.deepEqual(readdirSync(folder).sort(), ['light.bin', 'light.json', 'sky.bin', 'still.bin', 'still.json'])
    assert.deepEqual(readdirSync(join(root, 'walk')), ['scene'])
  } finally { rmSync(root, { recursive: true }) }
})

test('a corner of the reduced people parts where a mirror meets its frame, and nowhere on a round one', () => {
  // A strip of `turns` that lean by `angle` against each other, with corners shared along the edges.
  const strip = (turns: number, angle: number) => {
    const position = [0, 0, 0, 0, 0.1, 0], normal: number[] = [], index: number[] = []
    let x = 0, z = 0
    for (let i = 0; i < turns; i++) {
      x += 0.05 * Math.cos(i * angle); z += 0.05 * Math.sin(i * angle)
      position.push(x, 0, z, x, 0.1, z)
      index.push(2 * i, 2 * i + 2, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 1)
    }
    for (let i = 0; i <= turns; i++) { const a = Math.max(0, i - 0.5) * angle; for (let k = 0; k < 2; k++) normal.push(Math.sin(a), 0, -Math.cos(a)) }
    return { position: Float32Array.from(position), normal: Float32Array.from(normal), index: Uint32Array.from(index) }
  }
  const flat = (corners: ReturnType<typeof strip>) => {
    // The original of the frame: each side with normals of its own.
    const position: number[] = [], normal: number[] = []
    for (let t = 0; t < corners.index.length; t += 6) for (const v of corners.index.slice(t, t + 6)) {
      position.push(...corners.position.slice(3 * v, 3 * v + 3))
      normal.push(...(t ? [1, 0, 0] : [0, 0, -1]))
    }
    return { position: Float32Array.from(position), normal: Float32Array.from(normal), index: Uint32Array.from(position.slice(0, position.length / 3).keys()) }
  }
  const frame = strip(2, Math.PI / 2), split = parted(original(flat(frame)), frame)
  assert.deepEqual([...split.from].sort((a, b) => a - b), [0, 1, 2, 2, 3, 3, 4, 5])
  assert.deepEqual([...split.index].map((v) => split.from[v]), [...frame.index])
  const own = { position: Float32Array.from(split.from.flatMap((v) => [...frame.position.slice(3 * v, 3 * v + 3)])), normal: Float32Array.from(split.from.flatMap((v) => [...frame.normal.slice(3 * v, 3 * v + 3)])), index: split.index }
  const looks = fitted(original(flat(frame)), own)
  split.index.forEach((v, i) => assert.ok(looks[3 * v + (i < 6 ? 2 : 0)]! * (i < 6 ? -1 : 1) > 0.99))
  const round = strip(8, Math.PI / 8)
  assert.equal(parted(original(round), round).from.length, 18)
})
