// The car of 829 000 triangles for a device without room for it. A coat mirrors the street at every pixel, so what its
// normals say matters more than its shape: what is left of a level of detail gets the normals with which it looks most
// like the original, by least squares over points all over it.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptEncoder as encoder, MeshoptSimplifier as simplifier } from 'meshoptimizer'
import { Store, write, type Piece } from './pieces.ts'
import { blocker, tree } from './sight.ts'

/** What each level may be off by, in metres. */
const ERRORS = [0.002, 0.008, 0.024, 0.07]
/** Metres that a normal off by one counts as. */
const TURN: Record<string, number> = { paint: 0.12, window: 0.08, roof: 0.08 }, ELSE = 0.04
/** Letters and what they stand on: few triangles, and a stroke is as wide as an error. */
const PRINT = new Set(['ink', 'plates', 'badge'])
/** Places around the car to look at it from. */
const EYES = 90
/** Metres between points on the original surface and on the reduced one, and how far apart they may be. */
const SPACING = [0.005, 0.008] as const, REACH = 0.05

type Corners = { position: Float32Array; normal: Float32Array; index: Uint32Array }

/** Which triangles somebody outside can see. The windows can be seen through. */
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

/** Points on triangles: `each` gets the triangle, its three weights and the area that a point stands for. */
function spread({ position: p, index }: Pick<Corners, 'position' | 'index'>, spacing: number, least: number, each: (t: number, a: number, b: number, c: number, area: number) => void) {
  let state = 5
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [3 * index[t]!, 3 * index[t + 1]!, 3 * index[t + 2]!]
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2, many = Math.max(least, Math.floor(area / spacing ** 2 + random()))
    for (let i = 0; i < many; i++) { const u = Math.sqrt(random()), v = random(); each(t, 1 - u, u * (1 - v), u * v, area / many) }
  }
}

/** Finds the normal of the original near a place, among those that look about the same way. */
function original(from: Corners) {
  const points: number[] = [], looks: number[] = [], grid = new Map<number, number[]>(), cell = 0.0125
  const key = (i: number, j: number, k: number) => (i * 73856093) ^ (j * 19349663) ^ (k * 83492791)
  spread(from, SPACING[0], 1, (t, ...w) => {
    const at = [0, 0, 0, 0, 0, 0]
    for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) {
      at[a]! += w[k]! * from.position[3 * from.index[t + k]! + a]!
      at[3 + a]! += w[k]! * from.normal[3 * from.index[t + k]! + a]!
    }
    const [x, y, z, nx, ny, nz] = at as [number, number, number, number, number, number], long = Math.hypot(nx, ny, nz)
    if (!long) return
    const id = key(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell)), list = grid.get(id), n = points.length / 3
    points.push(x, y, z)
    looks.push(nx / long, ny / long, nz / long)
    if (list) list.push(n)
    else grid.set(id, [n])
  })
  return (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    let best = -1, least = REACH
    const [i, j, k] = [x, y, z].map((v) => Math.floor(v / cell)) as [number, number, number]
    // Rings of cells around the place, until nothing nearer can come.
    for (let ring = 0; ring * cell - cell < least && ring < 5; ring++) for (let a = -ring; a <= ring; a++) for (let b = -ring; b <= ring; b++) {
      const edge = Math.max(Math.abs(a), Math.abs(b)) === ring
      for (let c = -ring; c <= ring; c += edge || !ring ? 1 : 2 * ring) for (const n of grid.get(key(i + a, j + b, k + c)) ?? []) {
        if (looks[3 * n]! * nx + looks[3 * n + 1]! * ny + looks[3 * n + 2]! * nz < 0.5) continue
        const away = Math.hypot(points[3 * n]! - x, points[3 * n + 1]! - y, points[3 * n + 2]! - z)
        if (away < least) { least = away; best = n }
      }
    }
    return best < 0 ? undefined : ([looks[3 * best]!, looks[3 * best + 1]!, looks[3 * best + 2]!] as const)
  }
}

/** The normals with which a reduced surface looks most like the original. */
function fitted(near: ReturnType<typeof original>, { position, normal, index }: Corners) {
  const n = position.length / 3, rows: number[] = [], weights: number[] = [], wanted: number[] = []
  spread({ position, index }, SPACING[1], 8, (t, ...w) => {
    const at = [0, 0, 0, 0, 0, 0]
    for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) {
      at[a]! += w[k]! * position[3 * index[t + k]! + a]!
      at[3 + a]! += w[k]! * normal[3 * index[t + k]! + a]!
    }
    // The way the triangle faces: its corners may still have the normals of a rim that is gone.
    const [a, b, c] = [3 * index[t]!, 3 * index[t + 1]!, 3 * index[t + 2]!], p = position
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
    const face = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], turned = face[0]! * at[3]! + face[1]! * at[4]! + face[2]! * at[5]! < 0 ? -1 : 1
    const area = w[3]!, long = (Math.hypot(face[0]!, face[1]!, face[2]!) || 1) * turned
    const look = near(at[0]!, at[1]!, at[2]!, face[0]! / long, face[1]! / long, face[2]! / long)
    if (!look) return
    const share = Math.sqrt(area)
    for (let k = 0; k < 3; k++) { rows.push(index[t + k]!); weights.push(w[k]! * share) }
    wanted.push(look[0] * share, look[1] * share, look[2] * share)
  })
  const many = wanted.length / 3, diagonal = new Float64Array(n)
  for (let i = 0; i < rows.length; i++) diagonal[rows[i]!]! += weights[i]! ** 2
  // A little of the old normal, where few points say anything.
  const keep = diagonal.map((d) => 0.02 * d + 1e-9), out = Float32Array.from(normal)
  /** The normal equations' left side. */
  const apply = (x: Float64Array) => {
    const y = x.map((v, i) => v * keep[i]!)
    for (let r = 0; r < many; r++) {
      const [a, b, c] = [3 * r, 3 * r + 1, 3 * r + 2], value = weights[a]! * x[rows[a]!]! + weights[b]! * x[rows[b]!]! + weights[c]! * x[rows[c]!]!
      y[rows[a]!]! += weights[a]! * value; y[rows[b]!]! += weights[b]! * value; y[rows[c]!]! += weights[c]! * value
    }
    return y
  }
  const dot = (a: Float64Array, b: Float64Array) => a.reduce((s, v, i) => s + v * b[i]!, 0)
  for (let axis = 0; axis < 3; axis++) {
    // Conjugate gradients.
    const x = Float64Array.from({ length: n }, (_, i) => normal[3 * i + axis]!), right = x.map((v, i) => v * keep[i]!)
    for (let r = 0; r < many; r++) for (let k = 0; k < 3; k++) right[rows[3 * r + k]!]! += weights[3 * r + k]! * wanted[3 * r + axis]!
    const r = apply(x).map((v, i) => right[i]! - v), scaled = () => r.map((v, i) => v / (diagonal[i]! + keep[i]!))
    let z = scaled(), p = z.slice(), rz = dot(r, z)
    for (let step = 0; step < 60 && rz > 1e-14; step++) {
      const q = apply(p), a = rz / dot(p, q)
      for (let i = 0; i < n; i++) { x[i]! += a * p[i]!; r[i]! -= a * q[i]! }
      z = scaled()
      const next = dot(r, z), b = next / rz
      p = p.map((v, i) => z[i]! + b * v)
      rz = next
    }
    for (let i = 0; i < n; i++) out[3 * i + axis] = x[i]!
  }
  for (let i = 0; i < n; i++) {
    const long = Math.hypot(out[3 * i]!, out[3 * i + 1]!, out[3 * i + 2]!)
    for (let a = 0; a < 3; a++) out[3 * i + a] = long > 0.1 ? out[3 * i + a]! / long : normal[3 * i + a]!
  }
  return out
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
