// The light of the street, worked out once: how much of the sky each place sees, at which hours the sun reaches it,
// what the lamps give it and what the walls around send on. Everything the walk can change (the hour, the clouds, each
// circuit of lamps) stays a factor: walk/baked.ts lights the same street at noon and at night with a few products.
//
// Rays leave all samples in the same directions: neighbours then differ by what stands around them, not by chance.
// Light of the sky, the sun, the lamps and the lit windows is followed over two more surfaces.
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { site, solarVector } from '../walk/daylight.ts'
import { fixtures } from '../walk/arcade.ts'
import type { District } from '../walk/district.ts'
import { FULL, HOURS } from '../walk/light.ts'
import { blocker, tracer, tree, type Tree } from './sight.ts'

// What a surface gets, each as the light it would send back if it were white. The sky's two colours, as a share of a
// whole sky of that colour. The lamp that is switched by hand and the street's circuits, at full power. The sun at each
// of HOURS: itself (its cosine, where nothing is in the way), and what other surfaces send on of it.
const K = HOURS.length, LAMP = 2, SUN = 4, SHINE = SUN + K
export const CHANNELS = SHINE + K
/** Without the sun itself: what arrives over other surfaces, by where it is kept. */
const SENT = [0, 1, LAMP, LAMP + 1, ...HOURS.map((_, k) => SHINE + k)]
const DIRECTIONS = 128, FRONT = DIRECTIONS / 2, CHUNK = 1024
const MISS = 0xffffffff
const LIFT = 0.08
/** Of the places of a camera, how many of the nearest a triangle is looked at from. Then every sixteenth. */
const NEAR = 100
/** The rays that look around from each of those places. */
const GLANCES = 120_000
/** walk/daylight.ts: the band along the horizon. */
const FALLOFF = 6.6

const directions = Array.from({ length: DIRECTIONS }, (_, i) => {
  const up = 1 - (2 * i + 1) / DIRECTIONS, flat = Math.sqrt(1 - up * up), turn = i * Math.PI * (3 - Math.sqrt(5))
  return [flat * Math.cos(turn), up, flat * Math.sin(turn)] as const
})

type Lamp = readonly [x: number, y: number, z: number, power: number, range: number, channel: number]
type Work = {
  bake: true; tree: Tree; count: number;
  /** The same without what can be seen through. */
  plain: Tree; lamps: Lamp[]; suns: [number, number, number][]
  /** Place and normal of each sample. */
  at: SharedArrayBuffer
  /** The three samples and the brightness of each triangle, and what it sends of its own when the street is lit. */
  corners: SharedArrayBuffer; pale: SharedArrayBuffer; glow: SharedArrayBuffer; solid: SharedArrayBuffer
  /** For each sample: which side was looked at, what its rays met, and the light so far, found and sent on. */
  side: SharedArrayBuffer; hits: SharedArrayBuffer; light: SharedArrayBuffer; sent: SharedArrayBuffer[]
  /** How open the place before each sample is: 0 in a joint between two stones, 1 with nothing near. */
  open: SharedArrayBuffer
  /** Places of a camera, and for each sample whether a triangle that it is a corner of can be seen from one of them. */
  eyes: SharedArrayBuffer; seen: SharedArrayBuffer
  next: SharedArrayBuffer
}

/** Calls `one` for every sample, together with the other threads. */
function share({ next, count: samples }: Work, stage: number, one: (sample: number) => void, count = samples, step = CHUNK) {
  const counter = new Int32Array(next)
  for (let from = 0; (from = Atomics.add(counter, stage, step)) < count; ) for (let s = from; s < Math.min(count, from + step); s++) one(s)
}

/** What reaches each sample straight from the sky, the sun and the lamps. */
function straight(work: Work) {
  const trace = tracer(work.tree), at = new Float32Array(work.at), side = new Int8Array(work.side), hits = new Uint32Array(work.hits), light = new Float32Array(work.light), clear = new Float32Array(work.open)
  const found = new Uint32Array(FRONT)
  share(work, 0, (s) => {
    const x = at[6 * s]!, y = at[6 * s + 1]!, z = at[6 * s + 2]!, o = s * CHANNELS
    let best = -1
    // Sheets are drawn from both sides, and not every normal of the survey points outwards. Backs all around mean that
    // this side lies in a wall.
    for (const way of [1, -1]) {
      const nx = way * at[6 * s + 3]!, ny = way * at[6 * s + 4]!, nz = way * at[6 * s + 5]!
      let zenith = 0, horizon = 0, sum = 0, backs = 0, n = 0, reach = 0, room = 0
      found.fill(MISS)
      // From a hand's breadth before the wall. The corners of a stone lie in its joints, where it is dark, and would
      // darken all of its face.
      const wall = trace(x + nx * 0.004, y + ny * 0.004, z + nz * 0.004, nx, ny, nz)
      const lift = Math.max(0.004, Math.min(LIFT, wall.part < 0 ? LIFT : wall.distance / 2)), px = x + nx * lift, py = y + ny * lift, pz = z + nz * lift
      for (const [dx, dy, dz] of directions) {
        const cos = nx * dx + ny * dy + nz * dz
        if (cos <= 0 || n === FRONT) continue
        const h = trace(px, py, pz, dx, dy, dz)
        sum += cos
        reach += h.part < 0 ? 5 : Math.min(5, h.distance)
        if (!h.back) room += Math.min(1, h.distance / 0.5)
        if (h.part < 0) {
          // Below the horizon there is more ground, which the survey does not have.
          const band = Math.exp(-FALLOFF * Math.abs(dy)), open = cos * (dy < 0 ? 0.25 : 1)
          zenith += open * (1 - band)
          horizon += open * band
        } else if (h.back) backs++
        else found[n] = h.part
        n++
      }
      // So does a hollow: the survey's walls are sheets, some of which look into the wall they are the face of.
      const good = (1 - backs / Math.max(1, n)) * (zenith + horizon === 0 ? Math.min(1, reach / n / 1.2) : 1)
      if (good <= best) break
      best = good
      side[s] = way
      clear[s] = room / Math.max(1, n)
      hits.set(found, s * FRONT)
      light[o] = zenith / sum
      light[o + 1] = horizon / sum
      light[o + LAMP] = light[o + LAMP + 1] = 0
      work.suns.forEach(([dx, dy, dz], k) => {
        const cos = nx * dx + ny * dy + nz * dz
        light[o + SUN + k] = cos > 0 && trace(px, py, pz, dx, dy, dz).part < 0 ? cos : 0
      })
      for (const [lx, ly, lz, power, range, channel] of work.lamps) {
        const dx = lx - px, dy = ly - py, dz = lz - pz, d = Math.hypot(dx, dy, dz)
        if (d > range) continue
        const cos = (nx * dx + ny * dy + nz * dz) / d
        // The lantern's own frame and glass stand around the light, not in its way.
        if (cos <= 0 || trace(px, py, pz, dx / d, dy / d, dz / d).distance < d - 0.36) continue
        light[o + LAMP + channel]! += ((power * cos) / Math.PI / Math.max(d * d, 0.01)) * Math.max(0, 1 - (d / range) ** 4) ** 2
      }
      if (good > 0.6) break
    }
  })
}

/** What the surfaces around each sample send on, of the light that `turn` turns before brought them. */
function onward(work: Work, turn: number) {
  const at = new Float32Array(work.at), side = new Int8Array(work.side), hits = new Uint32Array(work.hits), light = new Float32Array(work.light)
  const corners = new Uint32Array(work.corners), pale = new Float32Array(work.pale), glow = new Float32Array(work.glow), M = SENT.length
  const before = turn ? new Float32Array(work.sent[turn - 1]!) : undefined, after = new Float32Array(work.sent[turn]!)
  const total = new Float32Array(M)
  share(work, turn + 1, (s) => {
    const way = side[s]!, nx = way * at[6 * s + 3]!, ny = way * at[6 * s + 4]!, nz = way * at[6 * s + 5]!
    let sum = 0, n = 0
    total.fill(0)
    for (const [dx, dy, dz] of directions) {
      const cos = nx * dx + ny * dy + nz * dz
      if (cos <= 0 || n === FRONT) continue
      sum += cos
      const t = hits[s * FRONT + n++]!
      if (t === MISS) continue
      if (!turn) total[LAMP + 1]! += cos * glow[t]!
      const part = (cos * pale[t]!) / 3
      for (let c = 3 * t; c < 3 * t + 3; c++) {
        const from = corners[c]!, o = from * CHANNELS
        if (before) for (let m = 0; m < M; m++) total[m]! += part * before[from * M + m]!
        else {
          for (let m = 0; m < SUN; m++) total[m]! += part * light[o + m]!
          for (let k = 0; k < K; k++) total[SUN + k]! += part * light[o + SUN + k]!
        }
      }
    }
    for (let m = 0; m < M; m++) after[s * M + m] = total[m]! / sum
  })
}

/** Which triangles a camera in the street can see. Of the rest there is a lot: the tops of ledges, the far sides of
 * roofs, the backs of walls. First what rays from each place meet, */
function looked(work: Work) {
  const trace = tracer(work.plain), corners = new Uint32Array(work.corners), eyes = new Float32Array(work.eyes), seen = new Uint8Array(work.seen)
  share(work, 3, (e) => {
    let state = e + 1
    const random = () => (state = (state * 48271) % 2147483647) / 2147483647
    for (let r = 0; r < GLANCES; r++) {
      // Two of three close to the horizon, where a street is long.
      const up = (r % 3 ? 0.4 : 1) * (2 * random() - 1), turn = 2 * Math.PI * ((r * 0.6180339887 + random() * 0.002) % 1), flat = Math.sqrt(1 - up * up)
      const { part } = trace(eyes[3 * e]!, eyes[3 * e + 1]!, eyes[3 * e + 2]!, flat * Math.cos(turn), up, flat * Math.sin(turn))
      if (part >= 0) for (let c = 3 * part; c < 3 * part + 3; c++) seen[corners[c]!] = 1
    }
  }, eyes.length / 3, 1)
}
/** then, for what they missed, whether anything stands between it and the places. */
function visible(work: Work) {
  const blocked = blocker(work.plain), solid = new Float32Array(work.solid), corners = new Uint32Array(work.corners)
  const eyes = new Float32Array(work.eyes), seen = new Uint8Array(work.seen), many = eyes.length / 3, orders = new Map<string, Uint16Array>()
  // The nearest first: what is visible at all mostly is from there.
  const order = (x: number, z: number) => {
    const key = Math.round(x / 8) + ',' + Math.round(z / 8)
    let list = orders.get(key)
    if (!list) {
      const far = Float32Array.from({ length: many }, (_, i) => Math.hypot(eyes[3 * i]! - x, eyes[3 * i + 2]! - z))
      const all = Uint16Array.from({ length: many }, (_, i) => i).sort((a, b) => far[a]! - far[b]!)
      orders.set(key, (list = all.filter((_, i) => i < NEAR || i % 16 === 0)))
    }
    return list
  }
  share(work, 4, (t) => {
    const ids = [corners[3 * t]!, corners[3 * t + 1]!, corners[3 * t + 2]!] as const
    if (ids.some((s) => seen[s])) return
    const p = solid.subarray(9 * t, 9 * t + 9), middle = [0, 1, 2].map((a) => (p[a]! + p[3 + a]! + p[6 + a]!) / 3) as [number, number, number]
    const ux = p[3]! - p[0]!, uy = p[4]! - p[1]!, uz = p[5]! - p[2]!, vx = p[6]! - p[0]!, vy = p[7]! - p[1]!, vz = p[8]! - p[2]!
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, twice = Math.hypot(nx, ny, nz)
    const places = twice < 0.002 ? [middle] : [middle, ...[0, 3, 6].map((o) => middle.map((m, a) => p[o + a]! * 0.85 + m * 0.15) as [number, number, number])]
    for (const e of order(middle[0], middle[2])) {
      const x = eyes[3 * e]!, y = eyes[3 * e + 1]!, z = eyes[3 * e + 2]!
      if (Math.abs(nx * (middle[0] - x) + ny * (middle[1] - y) + nz * (middle[2] - z)) < 0.002 * twice) continue
      for (const [a, b, c] of places) {
        const d = Math.hypot(x - a, y - b, z - c), dx = (x - a) / d, dy = (y - b) / d, dz = (z - c) / d
        if (blocked(a + 0.01 * dx, b + 0.01 * dy, c + 0.01 * dz, dx, dy, dz, d - 0.01)) continue
        for (const s of ids) seen[s] = 1
        return
      }
    }
  }, work.pale.byteLength / 4)
}

const stage = (work: Work, n: number) => (n === 4 ? visible(work) : n === 3 ? looked(work) : n ? onward(work, n - 1) : straight(work))
if (!isMainThread && (workerData as Partial<Work>).bake) {
  const work = workerData as Work
  parentPort!.on('message', (n: number) => { stage(work, n); parentPort!.postMessage(n) })
}


/** `solid`: nine numbers for each triangle, in the scene's coordinates. `corners`: the sample at each of its corners,
 * `pale` how much it sends back, `glow` what it sends of its own: a window with light behind it, `thin` whether one can
 * see through it. `at`: place and normal
 * of each sample. The lamps stand where `origin` puts them. */
export async function bake(solid: Float32Array, corners: Uint32Array, pale: Float32Array, glow: Float32Array, thin: Uint8Array, at: Float32Array, eyes: Float32Array, origin: readonly number[], also: (light: Float32Array, trace: ReturnType<typeof tracer>) => void) {
  const count = at.length / 6, triangles = pale.length, M = SENT.length
  const keep = <A extends Float32Array | Uint32Array>(a: A) => { const b = new (a.constructor as Float32ArrayConstructor)(new SharedArrayBuffer(a.byteLength)); b.set(a); return b.buffer as unknown as SharedArrayBuffer }
  const work: Work = {
    bake: true, count, tree: tree(solid, Uint32Array.from({ length: triangles }, (_, i) => i)),
    plain: tree(solid, Uint32Array.from({ length: triangles }, (_, i) => i).filter((i) => !thin[i])),
    lamps: fixtures.map(({ at: [x, y, z], cd, range, bank }) => [x - origin[0]!, z - origin[2]!, origin[1]! - y, cd, range, bank < 0 ? 0 : 1]),
    suns: HOURS.map((hour) => solarVector(site.latitude, site.declination, hour, undefined, site.heading).toArray() as [number, number, number]),
    at: keep(at), corners: keep(corners), pale: keep(pale), glow: keep(glow),
    side: new SharedArrayBuffer(count), hits: new SharedArrayBuffer(4 * FRONT * count), light: new SharedArrayBuffer(4 * CHANNELS * count), open: new SharedArrayBuffer(4 * count),
    solid: keep(solid), eyes: keep(eyes), seen: new SharedArrayBuffer(count),
    sent: [0, 1].map(() => new SharedArrayBuffer(4 * M * count)), next: new SharedArrayBuffer(20),
  }
  const workers = Array.from({ length: Math.max(1, availableParallelism() - 2) }, () => new Worker(new URL(import.meta.url), { workerData: work }))
  for (let n = 0; n < 5; n++) await Promise.all(workers.map((w) => new Promise<void>((done, failed) => { w.once('message', () => done()); w.once('error', failed); w.postMessage(n) })))
  await Promise.all(workers.map((w) => w.terminate()))
  const light = new Float32Array(work.light)
  for (const one of work.sent) {
    const sent = new Float32Array(one)
    for (let s = 0; s < count; s++) SENT.forEach((c, m) => { light[s * CHANNELS + c]! += sent[s * M + m]! })
  }
  also(light, tracer(work.tree))
  return { light, open: new Float32Array(work.open), seen: new Uint8Array(work.seen) }
}

/** Where a camera may be: two places in each square of three metres that somebody can stand in. */
export function eyes(street: District, origin: readonly number[], [x0, y0, x1, y1]: readonly [number, number, number, number]) {
  const found: number[] = []
  let state = 11
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647
  for (let v = y0; v < y1; v += 3) for (let u = x0; u < x1; u += 3) for (let n = 0, got = 0; n < 16 && got < 2; n++) {
    const x = u + 3 * random(), y = v + 3 * random()
    if (!street.clear(x, y)) continue
    found.push(x - origin[0]!, street.elevation(x, y) + (got++ ? 2 + 1.9 * random() : 0.4 + 1.6 * random()) - origin[2]!, origin[1]! - y)
  }
  return new Float32Array(found)
}

/** The light at breast height on the ground that can be walked on, for whoever comes there: what a surface that faces
 * the sky gets, then one that faces the ground, of all that is sent on and of the sky and the lamps themselves. */
export function air({ square, from: [x0, y0], size: [wide, high] }: { square: number; from: [number, number]; size: [number, number] }, street: District, origin: readonly number[],
  trace: ReturnType<typeof tracer>, light: Float32Array, corners: Uint32Array, pale: Float32Array, glow: Float32Array) {
  const M = SENT.length, out = new Uint8Array(2 * M * wide * high), lamps = fixtures.map(({ at: [x, y, z], cd, range, bank }) => [x - origin[0]!, z - origin[2]!, origin[1]! - y, cd, range, bank < 0 ? 0 : 1] as const)
  for (let j = 0; j < high; j++) for (let i = 0; i < wide; i++) {
    const u = x0 + (i + 0.5) * square, v = y0 + (j + 0.5) * square
    const x = u - origin[0]!, y = street.elevation(u, v) + 1.1 - origin[2]!, z = origin[1]! - v
    if (!Number.isFinite(y)) continue
    const sum = new Float32Array(2 * M), weight = [0, 0]
    for (const [dx, dy, dz] of directions) {
      const half = dy > 0 ? 0 : 1, cos = Math.abs(dy) + 0.25, h = trace(x, y, z, dx, dy, dz)
      weight[half]! += cos
      if (h.part < 0) {
        const band = Math.exp(-FALLOFF * Math.abs(dy)), open = cos * (dy < 0 ? 0.25 : 1)
        sum[half * M]! += open * (1 - band)
        sum[half * M + 1]! += open * band
      } else if (!h.back) for (let c = (sum[half * M + LAMP + 1]! += cos * glow[h.part]!, 3 * h.part); c < 3 * h.part + 3; c++) {
        const o = corners[c]! * CHANNELS, part = (cos * pale[h.part]!) / 3
        for (let m = 0; m < SUN; m++) sum[half * M + m]! += part * light[o + m]!
        for (let k = 0; k < K; k++) sum[half * M + SUN + k]! += part * (light[o + SUN + k]! + light[o + SHINE + k]!)
      }
    }
    for (let m = 0; m < 2 * M; m++) sum[m]! /= weight[m < M ? 0 : 1]!
    for (const [lx, ly, lz, power, range, channel] of lamps) {
      const dx = lx - x, dy = ly - y, dz = lz - z, d = Math.hypot(dx, dy, dz)
      if (d > range || trace(x, y, z, dx / d, dy / d, dz / d).distance < d - 0.36) continue
      const get = (power / Math.PI / Math.max(d * d, 0.25)) * Math.max(0, 1 - (d / range) ** 4) ** 2
      // From the side it lights half of a body.
      sum[LAMP + channel]! += get * (0.45 + (0.4 * dy) / d)
      sum[M + LAMP + channel]! += get * Math.max(0, 0.3 - (0.3 * dy) / d)
    }
    for (let m = 0; m < 2 * M; m++) out[2 * M * (i + j * wide) + m] = Math.round(255 * Math.sqrt(Math.min(1, sum[m]! / FULL[SENT[m % M]!]!)))
  }
  return out
}
