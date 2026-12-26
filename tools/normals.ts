// A reduced surface keeps the normals of the corners it kept, and a corner of a rim has the rim's: between it and the
// next one, a mirror turns away over the whole triangle. Here the corners get other normals, those with which the
// surface looks most like the original, by least squares over points all over it.

/** Metres between points on the original surface and on the reduced one, and how far apart they may be. */
const SPACING = [0.005, 0.008] as const, REACH = 0.05

/** Places in metres. */
export type Corners = { position: Float32Array; normal: Float32Array; index: Uint32Array }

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
export function original(from: Corners) {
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

/** The way a triangle faces, on the side of a normal: its corners may still have the normals of a rim that is gone. */
function facing(p: Float32Array, index: Uint32Array, t: number, nx: number, ny: number, nz: number): [number, number, number] {
  const [a, b, c] = [3 * index[t]!, 3 * index[t + 1]!, 3 * index[t + 2]!]
  const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, long = (Math.hypot(x, y, z) || 1) * (x * nx + y * ny + z * nz < 0 ? -1 : 1)
  return [x / long, y / long, z / long]
}

/** A mirror and its frame may share a corner, and no normal is right for both. Such a corner becomes several: triangles
 * around it stay together as long as the original looks alike on the two sides of the edge between them. Gives the
 * triangles, and which corner each of theirs was. */
export function parted(near: ReturnType<typeof original>, { position, normal, index }: Corners, alike = 0.8) {
  // How the original looks inside each triangle, near each of its corners.
  const looks = Array.from(index, (v, i) => {
    const t = i - (i % 3), at = [0, 1, 2].map((a) => [0, 1, 2].reduce((s, k) => s + (t + k === i ? 0.7 : 0.15) * position[3 * index[t + k]! + a]!, 0)) as [number, number, number]
    const face = facing(position, index, t, normal[3 * v]!, normal[3 * v + 1]!, normal[3 * v + 2]!)
    return near(...at, ...face) ?? face
  })
  const parent = Array.from(index, (_, i) => i), root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)))
  const edges = new Map<string, [number, number]>()
  for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
    // Corners i and j of this triangle, and those of the triangle on the other side.
    const i = t + k, j = t + ((k + 1) % 3), back = index[i]! > index[j]!, [low, high] = back ? [j, i] : [i, j], key = index[low]! + ' ' + index[high]!, other = edges.get(key)
    if (!other) { edges.set(key, [low, high]); continue }
    for (const [mine, its] of [[low, other[0]], [high, other[1]]] as const) if (looks[mine]!.reduce((s, x, a) => s + x * looks[its]![a]!, 0) > alike) parent[root(mine)] = root(its)
  }
  const numbers = new Map<string, number>(), from: number[] = []
  // Fans that meet in nothing but the corner, and look alike, are one again.
  const seen = new Map<number, number[]>()
  const out = Uint32Array.from(index, (v, i) => {
    const key = v + ' ' + root(i), had = numbers.get(key)
    if (had !== undefined) return had
    const fans = seen.get(v) ?? [], same = fans.find((f) => looks[f]!.reduce((s, x, a) => s + x * looks[root(i)]![a]!, 0) > alike)
    const number = same === undefined ? from.push(v) - 1 : numbers.get(v + ' ' + same)!
    if (same === undefined) seen.set(v, [...fans, root(i)])
    numbers.set(key, number)
    return number
  })
  return { index: out, from }
}

/** The normals with which a reduced surface looks most like the original. */
export function fitted(near: ReturnType<typeof original>, { position, normal, index }: Corners) {
  const n = position.length / 3, rows: number[] = [], weights: number[] = [], wanted: number[] = []
  spread({ position, index }, SPACING[1], 8, (t, ...w) => {
    const at = [0, 0, 0, 0, 0, 0]
    for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) {
      at[a]! += w[k]! * position[3 * index[t + k]! + a]!
      at[3 + a]! += w[k]! * normal[3 * index[t + k]! + a]!
    }
    const look = near(at[0]!, at[1]!, at[2]!, ...facing(position, index, t, at[3]!, at[4]!, at[5]!))
    if (!look) return
    const share = Math.sqrt(w[3]!)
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
