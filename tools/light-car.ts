// The car of 829 000 triangles for a device without room for it. A coat mirrors the street at every pixel, so what its
// normals say matters more than its shape: what is left of a level of detail gets the normals with which it looks most
// like the original, by least squares over points all over it.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptEncoder as encoder, MeshoptSimplifier as simplifier } from 'meshoptimizer'
import { fitted, original } from './normals.ts'
import { Store, write, type Piece } from './pieces.ts'
import { blocker, tree } from './sight.ts'

/** What each level may be off by, in metres. */
const ERRORS = [0.002, 0.008, 0.024, 0.07]
/** Metres that a normal off by one counts as. */
const TURN: Record<string, number> = { paint: 0.12, window: 0.08, roof: 0.08 }, ELSE = 0.04
/** Letters and what they stand on: few triangles, and a stroke is as wide as an error. */
const PRINT = new Set(['ink', 'plates', 'badge'])
/** Places around the car to look at it from, */
const EYES = 320
/** and below it: without its floor a low sun shines in there and out of the windows, into the car's own shadow. */
const BELOW = 80

/** Which triangles somebody outside can see, or light from outside meets. The windows can be seen through. */
function outside(meshes: { points: Float32Array; index: Uint32Array; clear: boolean }[]) {
  const all = meshes.flatMap(({ clear, index }, k) => (clear ? [] : [{ k, n: index.length / 3 }])), total = all.reduce((s, { n }) => s + n, 0)
  const solid = new Float32Array(9 * total)
  let at = 0
  for (const { k } of all) for (const v of meshes[k]!.index) { solid.set(meshes[k]!.points.subarray(3 * v, 3 * v + 3), at); at += 3 }
  const blocked = blocker(tree(solid, Uint32Array.from({ length: total }, (_, i) => i)))
  const eyes = Array.from({ length: EYES }, (_, i) => {
    const turn = i * Math.PI * (3 - Math.sqrt(5)), high = 0.25 + 3.2 * ((i * 0.7548776662) % 1), far = 3.2 + 6 * ((i * 0.569840291) % 1)
    return [far * Math.cos(turn), high, far * Math.sin(turn)] as const
  })
  for (let i = 0; i < BELOW; i++) {
    const turn = i * Math.PI * (3 - Math.sqrt(5)), far = 3.4 * Math.sqrt((i + 0.5) / BELOW)
    eyes.push([far * Math.cos(turn), -0.4 - 1.6 * ((i * 0.7548776662) % 1), far * Math.sin(turn)])
  }
  return meshes.map(({ points, index }) => {
    const kept: number[] = []
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [index[t]!, index[t + 1]!, index[t + 2]!], [x, y, z] = [0, 1, 2].map((k) => (points[3 * a + k]! + points[3 * b + k]! + points[3 * c + k]!) / 3) as [number, number, number]
      const seen = eyes.some(([ex, ey, ez]) => {
        const d = Math.hypot(ex - x, ey - y, ez - z), dx = (ex - x) / d, dy = (ey - y) / d, dz = (ez - z) / d
        return !blocked(x + 0.002 * dx, y + 0.002 * dy, z + 0.002 * dz, dx, dy, dz, d)
      })
      if (seen) kept.push(a, b, c)
    }
    return new Uint32Array(kept)
  })
}

/** Every mesh of the model by its name, for walk/vehicle.ts to put in the place of the model's own. */
export async function lightCar(model: Buffer) {
  await Promise.all([simplifier.ready, encoder.ready])
  const { scene } = await new GLTFLoader().parseAsync(model.buffer.slice(model.byteOffset, model.byteOffset + model.byteLength) as ArrayBuffer, '')
  scene.updateMatrixWorld()
  const meshes: { mesh: T.Mesh; hub: T.Object3D | undefined; clear: boolean; points: Float32Array; index: Uint32Array }[] = []
  scene.traverse((mesh) => {
    if (!(mesh instanceof T.Mesh)) return
    const g = mesh.geometry as T.BufferGeometry, p = g.getAttribute('position'), v = new T.Vector3(), points = new Float32Array(3 * p.count)
    for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).toArray(points, 3 * i)
    let hub: T.Object3D | undefined
    for (let o: T.Object3D | null = mesh; o; o = o.parent) if (/^(front|rear)(Left|Right)$/.test(o.name)) hub = o
    meshes.push({ mesh, hub, clear: (mesh.material as T.Material).transparent, points, index: new Uint32Array(g.index!.array) })
  })
  // A wheel turns: only the rest of it hides it for good.
  for (const hub of new Set(meshes.map((m) => m.hub))) {
    const group = meshes.filter((m) => m.hub === hub)
    outside(group).forEach((index, k) => { group[k]!.index = index })
  }
  const before = meshes.reduce((s, { mesh }) => s + (mesh.geometry as T.BufferGeometry).index!.count / 3, 0), triangles = [before, ...ERRORS.map(() => 0)]
  const pieces = meshes.map(({ mesh, index }): Piece => {
    const g = mesh.geometry as T.BufferGeometry, n = g.getAttribute('position').count, name = (mesh.material as T.Material).name
    const all = <K extends string>(key: K, size: number, otherwise: number) => {
      const a = g.getAttribute(key), out = new Float32Array(size * n).fill(otherwise)
      if (a) for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) out[size * i + k] = a.getComponent(i, k)
      return out
    }
    const position = all('position', 3, 0), normal = all('normal', 3, 0), color = all('color', 3, 1), uv = all('uv', 2, 0)
    const looks = new Float32Array(8 * n)
    for (let i = 0; i < n; i++) {
      looks.set(normal.subarray(3 * i, 3 * i + 3), 8 * i)
      looks.set(color.subarray(3 * i, 3 * i + 3), 8 * i + 3)
      looks.set(uv.subarray(2 * i, 2 * i + 2), 8 * i + 6)
    }
    const metre = 1 / simplifier.getScale(position, 3), turn = TURN[name] ?? ELSE
    const weights = [turn, turn, turn, 0.03, 0.03, 0.03, 0.02, 0.02].map((x) => x * metre)
    const near = index.length ? original({ position, normal, index }) : () => undefined
    const made: { p: number[]; n: number[]; c: number[]; u: number[]; lods: Uint32Array[]; errors: number[] } = { p: [], n: [], c: [], u: [], lods: [], errors: [] }
    let current = index
    for (const [level, error] of ERRORS.entries()) {
      const next = PRINT.has(name) ? index : new Uint32Array(simplifier.simplifyWithAttributes(current as Uint32Array<ArrayBuffer>, position, 3, looks, 8, weights, null, 0, error, ['ErrorAbsolute', 'Permissive', 'Prune'])[0])
      if (level && next.length > 0.85 * current.length) { triangles[level + 1]! += made.lods.at(-1)!.length / 3; continue }
      if (!next.length && level) { triangles[level + 1]! += made.lods.at(-1)!.length / 3; break }
      current = next
      // Vertices of its own: with its normals it could not share them.
      const order = next.slice(), [to] = encoder.reorderMesh(order, true, false), used: number[] = []
      to.forEach((k, v) => { if (k !== 0xffffffff) used[k] = v })
      const take = (from: Float32Array, size: number) => Float32Array.from({ length: size * used.length }, (_, i) => from[size * used[Math.floor(i / size)]! + (i % size)]!)
      const own = { position: take(position, 3), normal: take(normal, 3), index: order }, first = made.p.length / 3
      for (const x of own.position) made.p.push(x)
      for (const x of fitted(near, own)) made.n.push(x)
      for (const x of take(color, 3)) made.c.push(x)
      for (const x of take(uv, 2)) made.u.push(x)
      made.lods.push(order.map((v) => v + first))
      made.errors.push(error)
      triangles[level + 1]! += order.length / 3
    }
    const count = made.p.length / 3, box = new T.Box3().setFromArray(made.p), centre = box.isEmpty() ? new T.Vector3() : box.getCenter(new T.Vector3()), v = new T.Vector3()
    let radius = 0
    for (let i = 0; i < count; i++) radius = Math.max(radius, v.fromArray(made.p, 3 * i).distanceTo(centre))
    const four = <A extends Int8Array | Uint16Array>(out: A, from: number[], full: number, last: number) => {
      for (let i = 0; i < count; i++) { for (let a = 0; a < 3; a++) out[4 * i + a] = Math.round(T.MathUtils.clamp(from[3 * i + a]!, -1, 1) * full); out[4 * i + 3] = last }
      return out
    }
    return {
      position: new Float32Array(made.p), normal: four(new Int8Array(4 * count), made.n, 127, 0), color: four(new Uint16Array(4 * count), made.c, 65535, 65535), uv: new Float32Array(made.u),
      lods: made.lods, errors: made.errors, sphere: [...centre.toArray(), radius].map((x) => Math.round(x * 1000) / 1000) as Piece['sphere'],
    }
  })
  const store = new Store()
  return { car: { names: meshes.map(({ mesh }) => mesh.name), ...write(store, pieces) }, bytes: store.bytes, triangles }
}

if (import.meta.main) {
  // Only the cars, into the files that light-scene.ts wrote.
  const { readFileSync, writeFileSync } = await import('node:fs'), folder = new URL('../walk/scene/', import.meta.url)
  const began = performance.now(), { car, bytes, triangles } = await lightCar(readFileSync(new URL('model-y-performance-v2.bin', folder)))
  const plan = JSON.parse(readFileSync(new URL('light.json', folder), 'utf8'))
  writeFileSync(new URL('light-car.bin', folder), bytes)
  writeFileSync(new URL('light.json', folder), JSON.stringify({ ...plan, car }))
  console.log(`A car: ${triangles.map((n) => (n / 1000).toFixed(1) + 'k').join(' / ')} triangles, ${(bytes.length / 1048576).toFixed(1)} MiB, ${((performance.now() - began) / 1000).toFixed(0)} s`)
}
