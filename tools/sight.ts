// What of the simplified street (light-scene.ts) can be seen from where a camera of the walk can be, and what throws a
// shadow on that. Most of a street stands behind the rest of it, and a weak GPU spends as long on it as on the picture.
// Rays from random eyes in each square of the walkable ground find the parts, until more eyes find no more. From what
// a ray hits another one goes to the sun, at any hour the walk has. Everything else is left out while the camera
// stands there. How large each is at most in the picture stays too, so that a coarse picture can do without the slivers.
// A gap of a few pixels far away can go unseen; walk/light.ts also asks the squares next to the camera's.
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { altitude, site, solarVector } from '../walk/site.ts'
import type { District } from '../walk/district.ts'

/** The side of a square in metres, and how many eyes it gets: at least, and at most. */
export const SQUARE = 3
const LEAST = 6, MOST = 28, RAYS = 14_000
const LEAF = 4

/** Corners of all triangles, nine numbers each, and the part each belongs to. */
export type Shared = { nodes: SharedArrayBuffer; triangles: SharedArrayBuffer; owner: SharedArrayBuffer; suns: Float32Array; parts: number
  /** Parts one can see through. */
  thin: Uint8Array }
export type Tree = Omit<Shared, 'suns' | 'parts' | 'thin'>

/** Halves the triangles where that leaves the least surface to test, from sixteen places along the longest side. */
export function tree(corners: Float32Array, part: Uint16Array | Uint32Array): Tree {
  const n = part.length, order = Uint32Array.from({ length: n }, (_, i) => i)
  const low = new Float32Array(3 * n), high = new Float32Array(3 * n), middle = new Float32Array(3 * n)
  for (let t = 0; t < n; t++) for (let a = 0; a < 3; a++) {
    const o = 9 * t + a, x = corners[o]!, y = corners[o + 3]!, z = corners[o + 6]!
    low[3 * t + a] = Math.min(x, y, z)
    high[3 * t + a] = Math.max(x, y, z)
    middle[3 * t + a] = (low[3 * t + a]! + high[3 * t + a]!) / 2
  }
  // Eight numbers a node: box, first child or first triangle, how many triangles (0: two children side by side).
  const nodes = new SharedArrayBuffer(32 * 2 * n), box = new Float32Array(nodes), info = new Uint32Array(nodes)
  let used = 1
  const BINS = 16, count = new Uint32Array(BINS), bins = new Float32Array(6 * BINS), right = new Float32Array(BINS)
  const area = (b: Float32Array, o: number) => {
    const x = b[o + 3]! - b[o]!, y = b[o + 4]! - b[o + 1]!, z = b[o + 5]! - b[o + 2]!
    return x < 0 ? 0 : x * y + y * z + z * x
  }
  const grow = (b: Float32Array, o: number, from: Float32Array, lo: number, to: Float32Array, hi: number) => {
    for (let a = 0; a < 3; a++) {
      if (from[lo + a]! < b[o + a]!) b[o + a] = from[lo + a]!
      if (to[hi + a]! > b[o + 3 + a]!) b[o + 3 + a] = to[hi + a]!
    }
  }
  const empty = (b: Float32Array, o: number) => { b.fill(Infinity, o, o + 3); b.fill(-Infinity, o + 3, o + 6) }
  const open: [node: number, start: number, end: number][] = [[0, 0, n]], span = new Float32Array(6), side = new Float32Array(6)
  while (open.length) {
    const [node, start, end] = open.pop()!, o = 8 * node
    empty(box, o)
    empty(span, 0)
    for (let i = start; i < end; i++) {
      const t = 3 * order[i]!
      grow(box, o, low, t, high, t)
      grow(span, 0, middle, t, middle, t)
    }
    let axis = 0
    for (let a = 1; a < 3; a++) if (span[3 + a]! - span[a]! > span[3 + axis]! - span[axis]!) axis = a
    const from = span[axis]!, wide = span[3 + axis]! - from
    let split = -1
    if (end - start > LEAF && wide > 0) {
      count.fill(0)
      for (let b = 0; b < BINS; b++) empty(bins, 6 * b)
      const scale = (BINS * 0.9999) / wide
      const bin = (t: number) => Math.min(BINS - 1, ((middle[3 * t + axis]! - from) * scale) | 0)
      for (let i = start; i < end; i++) {
        const t = order[i]!, b = bin(t)
        count[b]!++
        grow(bins, 6 * b, low, 3 * t, high, 3 * t)
      }
      empty(side, 0)
      for (let b = BINS - 1, c = 0; b > 0; b--) {
        grow(side, 0, bins, 6 * b, bins, 6 * b + 3)
        right[b] = area(side, 0) * (c += count[b]!)
      }
      empty(side, 0)
      let best = Infinity, at = 0
      for (let b = 0, c = 0; b < BINS - 1; b++) {
        grow(side, 0, bins, 6 * b, bins, 6 * b + 3)
        c += count[b]!
        const cost = c && c < end - start ? area(side, 0) * c + right[b + 1]! : Infinity
        if (cost < best) { best = cost; at = b }
      }
      if (best < Infinity) {
        let i = start, j = end - 1
        while (i <= j) {
          if (bin(order[i]!) <= at) i++
          else { const t = order[i]!; order[i] = order[j]!; order[j--] = t }
        }
        split = i
      }
    }
    if (split < 0 && end - start > 64) split = (start + end) >> 1
    if (split < 0) { info[o + 6] = start; info[o + 7] = end - start; continue }
    info[o + 6] = used
    info[o + 7] = 0
    open.push([used, start, split], [used + 1, split, end])
    used += 2
  }
  const triangles = new SharedArrayBuffer(36 * n), owner = new SharedArrayBuffer(4 * n)
  const to = new Float32Array(triangles), whose = new Uint32Array(owner)
  order.forEach((t, i) => {
    whose[i] = part[t]!
    for (let a = 0; a < 3; a++) {
      const o = corners[9 * t + a]!
      to[9 * i + a] = o
      to[9 * i + 3 + a] = corners[9 * t + 3 + a]! - o
      to[9 * i + 6 + a] = corners[9 * t + 6 + a]! - o
    }
  })
  return { nodes: nodes.slice(0, 32 * used) as unknown as SharedArrayBuffer, triangles, owner }
}

export function tracer({ nodes, triangles, owner }: Tree) {
  const box = new Float32Array(nodes), info = new Uint32Array(nodes), tri = new Float32Array(triangles), whose = new Uint32Array(owner)
  const stack = new Uint32Array(128), entry = new Float32Array(128)
  const hit = { distance: Infinity, part: -1, back: false, x: 0, y: 0, z: 0 }
  return (x: number, y: number, z: number, dx: number, dy: number, dz: number) => {
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz
    let best = Infinity, found = -1, top = 0, node = 0
    const enter = (o: number) => {
      const a = (box[o]! - x) * ix, b = (box[o + 3]! - x) * ix, c = (box[o + 1]! - y) * iy, d = (box[o + 4]! - y) * iy
      const e = (box[o + 2]! - z) * iz, f = (box[o + 5]! - z) * iz
      const near = Math.max(a < b ? a : b, c < d ? c : d, e < f ? e : f, 0), far = Math.min(a < b ? b : a, c < d ? d : c, e < f ? f : e)
      return near <= far && near < best ? near : Infinity
    }
    for (;;) {
      const o = 8 * node, many = info[o + 7]!, first = info[o + 6]!
      if (many) {
        for (let i = first; i < first + many; i++) {
          const t = 9 * i, ax = tri[t + 3]!, ay = tri[t + 4]!, az = tri[t + 5]!, bx = tri[t + 6]!, by = tri[t + 7]!, bz = tri[t + 8]!
          const px = dy * bz - dz * by, py = dz * bx - dx * bz, pz = dx * by - dy * bx, det = ax * px + ay * py + az * pz
          if (det === 0) continue
          const inv = 1 / det, sx = x - tri[t]!, sy = y - tri[t + 1]!, sz = z - tri[t + 2]!
          const u = (sx * px + sy * py + sz * pz) * inv
          if (u < 0 || u > 1) continue
          const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax, v = (dx * qx + dy * qy + dz * qz) * inv
          if (v < 0 || u + v > 1) continue
          const d = (bx * qx + by * qy + bz * qz) * inv
          if (d > 0 && d < best) { best = d; found = i }
        }
      } else {
        const a = enter(8 * first), b = enter(8 * first + 8), swap = b < a
        const near = swap ? b : a, far = swap ? a : b
        if (far < Infinity) { stack[top] = swap ? first : first + 1; entry[top++] = far }
        if (near < Infinity) { node = swap ? first + 1 : first; continue }
      }
      do { if (!top) { node = -1; break } node = stack[--top]! } while (entry[top]! >= best)
      if (node < 0) break
    }
    hit.distance = best
    hit.part = found < 0 ? -1 : whose[found]!
    if (found >= 0) {
      const t = 9 * found, ax = tri[t + 3]!, ay = tri[t + 4]!, az = tri[t + 5]!, bx = tri[t + 6]!, by = tri[t + 7]!, bz = tri[t + 8]!
      hit.x = ay * bz - az * by; hit.y = az * bx - ax * bz; hit.z = ax * by - ay * bx
      hit.back = hit.x * dx + hit.y * dy + hit.z * dz > 0
      const s = (hit.back ? -1 : 1) / (Math.hypot(hit.x, hit.y, hit.z) || 1)
      hit.x *= s; hit.y *= s; hit.z *= s
    }
    return hit
  }
}

/** Whether anything stands within `limit` metres of a place in some direction. What did for the ray before is tried first. */
export function blocker({ nodes, triangles }: Tree) {
  const box = new Float32Array(nodes), info = new Uint32Array(nodes), tri = new Float32Array(triangles), stack = new Uint32Array(128)
  let last = 0
  return (x: number, y: number, z: number, dx: number, dy: number, dz: number, limit: number) => {
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz
    const meets = (i: number) => {
      const t = 9 * i, ax = tri[t + 3]!, ay = tri[t + 4]!, az = tri[t + 5]!, bx = tri[t + 6]!, by = tri[t + 7]!, bz = tri[t + 8]!
      const px = dy * bz - dz * by, py = dz * bx - dx * bz, pz = dx * by - dy * bx, det = ax * px + ay * py + az * pz
      if (det === 0) return false
      const inv = 1 / det, sx = x - tri[t]!, sy = y - tri[t + 1]!, sz = z - tri[t + 2]!, u = (sx * px + sy * py + sz * pz) * inv
      if (u < 0 || u > 1) return false
      const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax, v = (dx * qx + dy * qy + dz * qz) * inv
      if (v < 0 || u + v > 1) return false
      const d = (bx * qx + by * qy + bz * qz) * inv
      return d > 0 && d < limit
    }
    const enter = (o: number) => {
      const a = (box[o]! - x) * ix, b = (box[o + 3]! - x) * ix, c = (box[o + 1]! - y) * iy, d = (box[o + 4]! - y) * iy
      const e = (box[o + 2]! - z) * iz, f = (box[o + 5]! - z) * iz
      const near = Math.max(a < b ? a : b, c < d ? c : d, e < f ? e : f, 0)
      return near <= Math.min(a < b ? b : a, c < d ? d : c, e < f ? f : e) && near < limit ? near : Infinity
    }
    if (meets(last)) return true
    for (let top = 0, node = 0; ; ) {
      const o = 8 * node, many = info[o + 7]!, first = info[o + 6]!
      if (many) {
        for (let i = first; i < first + many; i++) if (meets(i)) { last = i; return true }
      } else {
        // The nearer one first: what hides a place mostly lies close to it.
        const a = enter(8 * first), b = enter(8 * first + 8), swap = b < a
        if ((swap ? a : b) < Infinity) stack[top++] = swap ? first : first + 1
        if ((swap ? b : a) < Infinity) { node = swap ? first + 1 : first; continue }
      }
      if (!top) return false
      node = stack[--top]!
    }
  }
}

/** Four bits for a size in the picture, the side of a square in radians: 0 for nothing, then steps of √2 from 0.01. */
export const SMALLEST = 0.01
const coded = (steradians: number) => (steradians ? Math.max(1, Math.min(15, Math.round(1 + 2 * Math.log2(Math.sqrt(steradians) / SMALLEST)))) : 0)
/** The directions of an eye: two of three close to the horizon, where a street is long, the others anywhere. What each
 * stands for, in steradians. */
const BAND = 0.36, WIDE = 1 / (RAYS * (1 / 3 / (4 * Math.PI))), NARROW = 1 / (RAYS * (1 / 3 / (4 * Math.PI) + 2 / 3 / (4 * Math.PI * BAND)))

/** One square: the size of each part a camera there sees, then of each part's shadow. */
function look(shared: Shared, trace: ReturnType<typeof tracer>, eyes: Float32Array, seed: number) {
  const { suns, parts, thin } = shared, most = new Float32Array(2 * parts), now = new Float32Array(2 * parts)
  let state = seed + 1
  const random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  let quiet = 0
  for (let e = 0; e < eyes.length / 3 && !(e >= LEAST && quiet >= 3); e++) {
    const x = eyes[3 * e]!, y = eyes[3 * e + 1]!, z = eyes[3 * e + 2]!
    let fresh = 0
    now.fill(0)
    for (let r = 0; r < RAYS; r++) {
      // The angles are spread evenly, not thrown.
      const turn = 2 * Math.PI * ((r * 0.6180339887 + random() * 0.002) % 1)
      const up = (r % 3 ? BAND : 1) * (2 * random() - 1), share = Math.abs(up) < BAND ? NARROW : WIDE, flat = Math.sqrt(1 - up * up)
      const dx = flat * Math.cos(turn), dz = flat * Math.sin(turn)
      // The back of a triangle may be drawn or not: it counts, and so does what lies behind it. So with glass.
      let h = trace(x, y, z, dx, up, dz), far = 0
      for (let backs = 0; h.part >= 0; backs++) {
        now[h.part]! += share
        far += h.distance
        if (!(h.back || thin[h.part]) || backs === 5) break
        far += 1e-3
        h = trace(x + dx * far, y + up * far, z + dz * far, dx, up, dz)
      }
      if (h.part < 0) continue
      const s = 3 * ((random() * suns.length / 3) | 0), sx = suns[s]!, sy = suns[s + 1]!, sz = suns[s + 2]!
      if (h.x * sx + h.y * sy + h.z * sz <= 0) continue
      const c = trace(x + dx * far + h.x * 0.03, y + up * far + h.y * 0.03, z + dz * far + h.z * 0.03, sx, sy, sz).part
      if (c >= 0) now[parts + c]! += share
    }
    for (let i = 0; i < now.length; i++) if (now[i]! > most[i]!) {
      if (i < parts && !most[i]) fresh++
      most[i] = now[i]!
    }
    quiet = fresh ? 0 : quiet + 1
  }
  const codes = new Uint8Array(parts)
  for (let i = 0; i < parts; i++) codes[i] = coded(most[i]!) | (coded(most[parts + i]!) << 4)
  return codes
}

if (!isMainThread && !workerData.bake) {
  const shared = workerData as Shared, trace = tracer(shared)
  parentPort!.on('message', ([id, eyes]: [number, Float32Array]) => parentPort!.postMessage([id, look(shared, trace, eyes, id)]))
}

export type Sight = { square: number; from: [number, number]; size: [number, number]; parts: number; smallest: number }

/** `corners` in the scene's coordinates; `origin` leads from them to the survey's. */
export async function sight(corners: Float32Array, part: Uint16Array, thin: Uint8Array, street: District, origin: readonly number[], area: [number, number, number, number]) {
  const suns: number[] = [], parts = thin.length
  for (let hour = 7; hour <= 19; hour += 0.25) if (altitude(hour) > 0.02) {
    const { x, y, z } = solarVector(site.latitude, site.declination, hour, site.heading)
    suns.push(x, y, z)
  }
  const shared: Shared = { ...tree(corners, part), suns: new Float32Array(suns), parts, thin }
  const [x0, y0, x1, y1] = area, size: [number, number] = [Math.ceil((x1 - x0) / SQUARE), Math.ceil((y1 - y0) / SQUARE)]
  const jobs: Float32Array[] = [], where: number[] = []
  let state = 7
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647
  for (let j = 0; j < size[1]; j++) for (let i = 0; i < size[0]; i++) {
    const eyes: number[] = []
    // An eye may stand a little outside the square: the border belongs to both.
    for (let n = 0; n < 12 * MOST && eyes.length < 3 * MOST; n++) {
      const x = x0 + (i - 0.1 + 1.2 * random()) * SQUARE, y = y0 + (j - 0.1 + 1.2 * random()) * SQUARE
      if (!street.clear(x, y)) continue
      eyes.push(x - origin[0]!, street.elevation(x, y) + 0.4 + 3.4 * random() ** 1.4 - origin[2]!, origin[1]! - y)
    }
    if (eyes.length) { jobs.push(new Float32Array(eyes)); where.push(i + j * size[0]) }
  }
  const table = new Uint16Array(size[0] * size[1]), codes = new Uint8Array(jobs.length * parts)
  where.forEach((square, n) => { table[square] = n + 1 })
  let next = 0
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 2) }, () => new Promise<void>((done, failed) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: shared })
    const more = () => { if (next < jobs.length) worker.postMessage([next, jobs[next++]]); else void worker.terminate().then(() => done()) }
    worker.on('message', ([id, found]: [number, Uint8Array]) => { codes.set(found, id * parts); more() })
    worker.on('error', failed)
    more()
  })))
  return { plan: { square: SQUARE, from: [x0, y0], size, parts, smallest: SMALLEST } satisfies Sight, table, codes, squares: jobs.length }
}
