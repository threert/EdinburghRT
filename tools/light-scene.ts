// The street for devices without room for the survey: 522 MB of loose triangles in blocks the size of the city.
// The same triangles are welded, cut into cells that a camera can leave out, simplified in steps with a known error in
// metres, and packed: one block of vertices and one of indices for each material, in the order a GPU reads them best.
// Lamp glass and windows stay as they are: walk/arcade.ts and walk/rooms.ts read their triangles. The cars get levels
// of detail too, and so does what the walk builds itself while it loads: shops, tenements, setts. Each vertex keeps
// the light that arrives there (bake.ts), for GPUs that cannot work it out for every pixel.
//
//   npm run walk:light             some minutes and 12 GB; writes walk/scene/light.json and light*.bin
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as T from 'three/webgpu'
import { MeshoptEncoder as encoder, MeshoptSimplifier as simplifier } from 'meshoptimizer'
import { parseBlocks, parseGrid, type RGB } from '../viewer/assets.ts'
import { cutClose } from '../walk/close-cut.ts'
import { district } from '../walk/district.ts'
import { roomRecesses } from '../walk/rooms.ts'
import { setts } from '../walk/setts.ts'
import { shopfronts } from '../walk/shops.ts'
import { skyline } from '../walk/skyline.ts'
import { smoothStone } from '../walk/masonry.ts'
import { checkPlate, clearPlate } from '../walk/plaque.ts'
import { actors, removeParasols } from '../walk/walkers.ts'
import { origin } from '../walk/scene.ts'
import type { Practical } from '../walk/arcade.ts'
import { AIR, FULL, HOURS } from '../walk/light.ts'
import { air, bake, CHANNELS, eyes } from './bake.ts'
import { lightCar } from './light-car.ts'
import { lightPeople, PEOPLE } from './light-people.ts'
import { Store, write, type Piece } from './pieces.ts'
import { sight } from './sight.ts'
import { made } from './walk-cache.ts'

const folder = join(import.meta.dirname, '..', 'walk', 'scene')
if (!existsSync(join(folder, 'city.json'))) throw new Error('Run npm run walk:scene first')
// --keep: not again while neither the survey nor this file has changed. It takes some minutes.
const target = join(folder, 'light.json')
const vehicle = 'model-y-performance-v2.bin'
const builders = ['arcade', 'close', 'close-cut', 'close-grade', 'district', 'drapery', 'forecourt', 'landmarks', 'masonry', 'millwork',
  'plaque', 'promenade', 'rooms', 'setts', 'shops', 'skyline', 'street-furniture', 'tenements', 'walkers']
const sources = ['city.json', 'block0.bin', vehicle, ...PEOPLE].map((name) => join(folder, name))
  .concat(import.meta.filename, ...['sight', 'bake', 'pieces', 'light-car', 'light-people'].map((name) => join(import.meta.dirname, name + '.ts')), join(folder, '..', 'daylight.ts'), builders.map((name) => join(folder, '..', name + '.ts')))
const whole = [target, ...made.map((name) => join(folder, name))].every((file) => existsSync(file))
if (process.argv.includes('--keep') && whole && sources.every((file) => statSync(file).mtimeMs < statSync(target).mtimeMs)) {
  console.log('Simplified street ready.')
  process.exit()
}
await Promise.all([simplifier.ready, encoder.ready])

/** What light counts for where triangles are joined, in metres for all of it: the sky's two colours, two circuits of
 * lamps, then the sun and its shine for each hour. */
const LIGHT = [0.05, 0.03, 0.01, 0.01, ...HOURS.map(() => 0.015), ...HOURS.map(() => 0.02)]
/** How far a cell reaches, in metres. A draw has a price too: triangles in a cell at least, and at most. */
const CELL = 14, LEAST = 900, MOST = 14_000
/** What each level of detail may be off by, in metres. */
const ERRORS = [0.04, 0.12, 0.3, 0.8]
/** Stones become one surface: what of the error their corners may move by; how open a place is at which a side of a stone
 * cannot be seen, for its darkest corner and for all three. */
const WELD = 0.4, CLOSED = 0.1, NARROW = 0.3
/** From this level on, corners that two cells share may move: a gap between them is smaller than the error. */
const FREE = 2

type Soup = { header: [string, number, number, number, RGB?]; parts: Float32Array[]; count: number }
const materials = new Map<string, Soup>()
const glass: Uint8Array[] = [], glassGroups: unknown[] = []
let before = 0, letters = 0, panels = 0

for (const part of parseBlocks(JSON.parse(readFileSync(join(folder, 'city.json'), 'utf8')))) {
  const file = readFileSync(join(folder, part.name))
  const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
  let offset = 0
  for (const [count, tag, r, m, e, hue] of part.groups) {
    const from = offset
    offset += 44 * count
    if (tag.startsWith('walker-')) continue
    before += count / 3
    if (tag === 'lamp' || tag === 'window') {
      glass.push(new Uint8Array(data, from, 44 * count))
      glassGroups.push([count, tag, r, m, e, ...(hue ? [hue] : [])])
      continue
    }
    const g = new T.BufferGeometry()
    let at = from
    for (const [key, width] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2]] as const) {
      g.setAttribute(key, new T.BufferAttribute(new Float32Array(data, at, count * width), width))
      at += 4 * count * width
    }
    // As walk/scene.ts does while loading.
    if (tag === 'flags' || (tag === 'plain' && r === 0.4 && m === 0)) cutClose(g)
    if (tag === 'plain' && Math.abs(m - 2 / 3) < 1e-4) removeParasols(g)
    // As walk/plaque.ts would: later nobody finds its triangles.
    if (tag === 'plain' && r === 0.4 && !g.index) {
      const found = clearPlate(g)
      letters += found.removed
      panels += found.panels
    }
    if (tag === 'stone') smoothStone(g.getAttribute('position').array as Float32Array, g.getAttribute('normal').array as Float32Array)
    const [p, n, c, u] = ['position', 'normal', 'color', 'uv'].map((k) => g.getAttribute(k).array as Float32Array)
    const corners = g.index?.count ?? g.getAttribute('position').count
    const soup = new Float32Array(corners * 11)
    for (let i = 0; i < corners; i++) {
      const v = g.index ? g.index.getX(i) : i, o = i * 11
      // On a grid of half a millimetre: only corners at the very same place count as joined.
      for (let k = 0; k < 3; k++) soup[o + k] = Math.round(p![3 * v + k]! * 2000) / 2000
      soup.set(n!.subarray(3 * v, 3 * v + 3), o + 3)
      soup.set(c!.subarray(3 * v, 3 * v + 3), o + 6)
      soup.set(u!.subarray(2 * v, 2 * v + 2), o + 9)
    }
    const id = [tag, r, m, e, hue].join('/')
    let entry = materials.get(id)
    if (!entry) materials.set(id, (entry = { header: hue ? [tag, r, m, e, hue] : [tag, r, m, e], parts: [], count: 0 }))
    entry.parts.push(soup)
    entry.count += corners
  }
}

checkPlate(letters, panels)

/** Triangles of one material by cell: halved along the longest side while they reach too far or are too many. */
function cells(soup: Float32Array) {
  const triangles = soup.length / 33, middle = new Float32Array(3 * triangles)
  for (let t = 0; t < triangles; t++) for (let a = 0; a < 3; a++) middle[3 * t + a] = (soup[33 * t + a]! + soup[33 * t + 11 + a]! + soup[33 * t + 22 + a]!) / 3
  const done: Uint32Array[] = [], open = [Uint32Array.from({ length: triangles }, (_, t) => t)]
  while (open.length) {
    const list = open.pop()!
    const low = [1e9, 1e9, 1e9], high = [-1e9, -1e9, -1e9]
    for (const t of list) for (let a = 0; a < 3; a++) {
      const v = middle[3 * t + a]!
      if (v < low[a]!) low[a] = v
      if (v > high[a]!) high[a] = v
    }
    const wide = [0, 1, 2].map((a) => high[a]! - low[a]!), axis = wide.indexOf(Math.max(...wide))
    if (list.length <= MOST && (wide[axis]! <= CELL || list.length < 2 * LEAST)) { done.push(list); continue }
    list.sort((a, b) => middle[3 * a + axis]! - middle[3 * b + axis]!)
    open.push(list.slice(0, list.length >> 1), list.slice(list.length >> 1))
  }
  return done
}

const store = new Store()
/** Light as bytes: more steps where it is dark. */
const coded = (light: Float32Array, at: number) => FULL.map((full, c) => Math.round(255 * Math.sqrt(T.MathUtils.clamp(light[at + c]! / full, 0, 1))))
/** Levels of detail over one set of vertices. `others` has a normal, a colour and texture coordinates for each, and
 * the light if there is any. */
function pack(index: Uint32Array, position: Float32Array, others: Float32Array, lock: Uint8Array | null, allowed: number[], open?: Float32Array): Piece | undefined {
  const width = others.length / (position.length / 3)
  // The simplifier measures attributes in shares of the piece's size. In metres, then: a normal that turns by a right
  // angle, or a colour from black to white, counts as much as a dent of 3 cm; a texture that slides by a repeat, 4 cm.
  // An edge of light on a flat wall counts too.
  const metre = 1 / simplifier.getScale(position, 3)
  const weights = [0.02, 0.02, 0.02, 0.03, 0.03, 0.03, 0.04, 0.04, ...(width > 8 ? LIGHT : [])].map((x) => x * metre * Math.min(1, allowed[0]! / 0.04))
  let current = index
  const lods: Uint32Array[] = [], errors: number[] = []
  const simpler = (from: Uint32Array, lock: Uint8Array | null, error: number) => new Uint32Array(simplifier.simplifyWithAttributes(from as Uint32Array<ArrayBuffer>, position, 3, others, width, weights, lock, 0, error,
    ['ErrorAbsolute', 'Permissive', 'Prune'])[0])
  for (const [level, error] of allowed.entries()) {
    let next = simpler(current, level < FREE ? lock : null, error)
    if (open) {
      // Stones without the sides that they turn to each other, and from further away as one surface.
      const joined = level ? weld(current, position, others, lock, open, error * WELD) : { index: showing(current, position, open, false), position, others, lock, open }
      const kept = [position, others, lock, open] as const
      ;({ position, others, lock, open } = joined)
      const other = simpler(joined.index, level < FREE ? lock : null, error)
      if (other.length < 0.95 * next.length) next = other
      else [position, others, lock, open] = kept
    }
    // The next level has to be worth its indices.
    if (level && next.length > 0.8 * current.length) continue
    current = next
    if (!current.length) break
    // Triangles that share corners one after the other: the GPU computes most corners once.
    const order = current.slice(), [to] = encoder.reorderMesh(order, true, false)
    const from = new Uint32Array(to.length)
    to.forEach((n, v) => { if (n !== 0xffffffff) from[n] = v })
    lods.push(order.map((n) => from[n]!))
    errors.push(error)
  }
  if (!lods.length) return
  ;({ position, others } = mend(lods, position, others, width, Math.max(0.06, 1.5 * allowed[0]!)))
  // Only the vertices that some level uses, the coarsest level's first: it is the one for weak GPUs, and reads one run.
  const map = new Int32Array(position.length / 3).fill(-1), used: number[] = []
  for (const lod of [...lods].reverse()) for (const v of lod) if (map[v]! < 0) { map[v] = used.length; used.push(v) }
  const p = new Float32Array(used.length * 3), n = new Int8Array(used.length * 4), c = new Uint16Array(used.length * 4), u = new Float32Array(used.length * 2)
  const light = width > 8 ? new Uint8Array(used.length * CHANNELS) : undefined
  const box = new T.Box3(), v3 = new T.Vector3()
  used.forEach((v, i) => {
    p.set(position.subarray(3 * v, 3 * v + 3), 3 * i)
    box.expandByPoint(v3.fromArray(p, 3 * i))
    const o = others.subarray(width * v, width * v + width)
    for (let a = 0; a < 3; a++) {
      n[4 * i + a] = Math.round(T.MathUtils.clamp(o[a]!, -1, 1) * 127)
      c[4 * i + a] = Math.round(T.MathUtils.clamp(o[3 + a]!, 0, 1) * 65535)
    }
    c[4 * i + 3] = 65535
    u.set(o.subarray(6, 8), 2 * i)
    light?.set(coded(o, 8), CHANNELS * i)
  })
  const centre = box.getCenter(new T.Vector3())
  let radius = 0
  for (let i = 0; i < used.length; i++) radius = Math.max(radius, v3.fromArray(p, 3 * i).distanceTo(centre))
  const sphere = [...centre.toArray(), radius].map((x) => Math.round(x * 1000) / 1000) as Piece['sphere']
  return { position: p, normal: n, color: c, uv: u, ...(light && { light }), lods: lods.map((lod) => lod.map((v) => map[v]!)), errors, sphere }
}
/** The triangles that somebody can see, and for a look from further away (`far`) without the sides that stones turn to
 * each other. What closes a joint at its back stays: it faces the way that something open there does. */
function showing(index: Uint32Array, position: Float32Array, open: Float32Array, far: boolean) {
  const kept: number[] = [], faces = new Float64Array(6)
  const facing = (t: number) => {
    const [a, b, c] = [3 * index[t]!, 3 * index[t + 1]!, 3 * index[t + 2]!]
    const ux = position[b]! - position[a]!, uy = position[b + 1]! - position[a + 1]!, uz = position[b + 2]! - position[a + 2]!
    const vx = position[c]! - position[a]!, vy = position[c + 1]! - position[a + 1]!, vz = position[c + 2]! - position[a + 2]!
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
  }
  // How much of what is open lies across each axis. A sheet has no side of its own here.
  if (far) for (let t = 0; t < index.length; t += 3) {
    const least = Math.min(open[index[t]!]!, open[index[t + 1]!]!, open[index[t + 2]!]!)
    if (least > NARROW) facing(t).forEach((n, a) => { faces[a]! += Math.abs(n) })
  }
  const most = Math.max(faces[0]!, faces[1]!, faces[2]!)
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [open[index[t]!]!, open[index[t + 1]!]!, open[index[t + 2]!]!]
    if (Math.max(a, b, c) < 0) continue
    if (far && Math.min(a, b, c) < CLOSED && Math.max(a, 0) + Math.max(b, 0) + Math.max(c, 0) < 3 * NARROW) {
      const n = facing(t).map(Math.abs), axis = n.indexOf(Math.max(...n))
      if (faces[axis]! < 0.35 * most) continue
    }
    kept.push(index[t]!, index[t + 1]!, index[t + 2]!)
  }
  return new Uint32Array(kept)
}
/** A wall of loose stones as one surface, for a look from further away: without the sides that stones turn to each other,
 * which nobody sees, and with corners that lie closer together than `near` in one place. */
function weld(index: Uint32Array, position: Float32Array, others: Float32Array, lock: Uint8Array | null, open: Float32Array, near: number): { index: Uint32Array; position: Float32Array; others: Float32Array; lock: Uint8Array | null; open: Float32Array } {
  const count = position.length / 3, width = others.length / count, grid = new Map<number, number[]>()
  const cell = (x: number, y: number, z: number) => (Math.floor(x / near) * 73856093) ^ (Math.floor(y / near) * 19349663) ^ (Math.floor(z / near) * 83492791)
  const kept = showing(index, position, open, true)
  const used = new Uint8Array(count), to = new Int32Array(count).fill(-1)
  for (const v of kept) used[v] = 1
  // The corners that two cells share stay where they are; others go to them.
  for (const pass of [1, 0]) for (let v = 0; v < count; v++) {
    if (!used[v] || (lock ? Number(lock[v]! > 0) : 0) !== pass) continue
    const x = position[3 * v]!, y = position[3 * v + 1]!, z = position[3 * v + 2]!
    let best = v, least = pass ? 0.0005 : near
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let l = -1; l < 2; l++) for (const n of grid.get(cell(x + i * near, y + j * near, z + l * near)) ?? []) {
      const away = Math.hypot(position[3 * n]! - x, position[3 * n + 1]! - y, position[3 * n + 2]! - z)
      if (away < least) { least = away; best = n }
    }
    to[v] = best
    if (best !== v) continue
    const key = cell(x, y, z), list = grid.get(key)
    if (list) list.push(v)
    else grid.set(key, [v])
  }
  // The same corner with the same looks at a new place: a vertex more.
  const p: number[] = [], o: number[] = [], l: number[] = [], c: number[] = [], known = new Map<string, number>(), out: number[] = [], seen = new Set<string>()
  for (let t = 0; t < kept.length; t += 3) {
    const three = [to[kept[t]!]!, to[kept[t + 1]!]!, to[kept[t + 2]!]!]
    if (three[0] === three[1] || three[1] === three[2] || three[2] === three[0]) continue
    const same = [...three].sort((a, b) => a - b).join()
    if (seen.has(same)) continue
    seen.add(same)
    for (let k = 0; k < 3; k++) {
      const v = kept[t + k]!, at = three[k]!, look = others.subarray(width * v, width * v + width)
      const key = at + ';' + Array.from(look.subarray(0, 3), (x) => Math.round(x * 6)) + ';' + Array.from(look.subarray(3, 6), (x) => Math.round(x * 40)) + ';' + Array.from(look.subarray(6, 8), (x) => Math.round(x * 24))
      let n = known.get(key)
      if (n === undefined) {
        known.set(key, (n = p.length / 3))
        p.push(position[3 * at]!, position[3 * at + 1]!, position[3 * at + 2]!)
        for (const x of look) o.push(x)
        l.push(lock ? lock[at]! : 0)
        c.push(open[v]!)
      }
      out.push(n)
    }
  }
  // Behind the vertices of the levels before.
  const add = (all: Float32Array, more: number[]) => { const sum = new Float32Array(all.length + more.length); sum.set(all); sum.set(more, all.length); return sum }
  const locks = new Uint8Array(count + l.length)
  if (lock) locks.set(lock)
  locks.set(l, count)
  return { index: Uint32Array.from(out, (n) => n + count), position: add(position, p), others: add(others, o), lock: lock && locks, open: add(open, c) }
}
/** Corners of a triangle that lost the edge they were rounded by. When the chamfer around a stone goes, its face is left
 * with corners that look sideways and lie in the dark of a joint, and all of it is shaded like that. They get what the
 * nearest corner has that faced the way the triangle does. */
function mend(lods: Uint32Array[], position: Float32Array, others: Float32Array, width: number, near: number) {
  const count = position.length / 3, grid = new Map<number, number[]>()
  const cell = (x: number, y: number, z: number) => (Math.floor(x / near) * 73856093) ^ (Math.floor(y / near) * 19349663) ^ (Math.floor(z / near) * 83492791)
  let filled = false
  const added: number[] = [], known = new Map<number, number>()
  for (const lod of lods) for (let t = 0; t < lod.length; t += 3) {
    const [a, b, c] = [3 * lod[t]!, 3 * lod[t + 1]!, 3 * lod[t + 2]!]
    const ux = position[b]! - position[a]!, uy = position[b + 1]! - position[a + 1]!, uz = position[b + 2]! - position[a + 2]!
    const vx = position[c]! - position[a]!, vy = position[c + 1]! - position[a + 1]!, vz = position[c + 2]! - position[a + 2]!
    let fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx
    const long = Math.hypot(fx, fy, fz)
    if (long < 1e-7) continue
    const facing = (v: number) => (others[width * v]! * fx + others[width * v + 1]! * fy + others[width * v + 2]! * fz) / long
    const way = facing(a / 3) + facing(b / 3) + facing(c / 3) < 0 ? -1 : 1
    fx *= way; fy *= way; fz *= way
    for (let k = 0; k < 3; k++) {
      const v = lod[t + k]!
      if (facing(v) > 0.88) continue
      if (!filled) {
        filled = true
        for (let i = 0; i < count; i++) {
          const key = cell(position[3 * i]!, position[3 * i + 1]!, position[3 * i + 2]!), list = grid.get(key)
          if (list) list.push(i)
          else grid.set(key, [i])
        }
      }
      const x = position[3 * v]!, y = position[3 * v + 1]!, z = position[3 * v + 2]!
      let best = -1, least = near
      for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let l = -1; l < 2; l++) for (const n of grid.get(cell(x + i * near, y + j * near, z + l * near)) ?? []) {
        const away = Math.hypot(position[3 * n]! - x, position[3 * n + 1]! - y, position[3 * n + 2]! - z)
        if (away < least && facing(n) > 0.95) { least = away; best = n }
      }
      if (best < 0) continue
      const key = v * count + best
      let own = known.get(key)
      if (own === undefined) { known.set(key, (own = count + added.length / 2)); added.push(v, best) }
      lod[t + k] = own
    }
  }
  if (!added.length) return { position, others }
  const more = added.length / 2, p = new Float32Array(position.length + 3 * more), o = new Float32Array(others.length + width * more)
  p.set(position)
  o.set(others)
  for (let i = 0; i < more; i++) {
    const v = added[2 * i]!, n = added[2 * i + 1]!
    p.set(position.subarray(3 * v, 3 * v + 3), 3 * (count + i))
    o.set(others.subarray(width * n, width * n + width), width * (count + i))
  }
  mended += more
  return { position: p, others: o }
}
let mended = 0

const levels = [0, 0, 0, 0]
const table = new Map<string, number[]>()
const count = (name: string, piece: Piece, triangles: number) => {
  const row = table.get(name) ?? table.set(name, [0, 0, 0, 0, 0, 0]).get(name)!
  row[0]! += triangles; row[5]! += piece.normal.length / 4
  // What is drawn where each error is allowed.
  for (let l = 0; l < 4; l++) row[l + 1]! += piece.lods[piece.errors.findLastIndex((e) => e <= ERRORS[l]!)]!.length / 3
}
let vertices = 0, cellCount = 0
/** Triangles of one material, eleven numbers to a corner and the sample of the light there: cut into cells, with levels
 * of detail. */
function reduce({ soup, name, samples }: { soup: Float32Array; name: string; samples: Uint32Array }, light: Float32Array, open: Float32Array) {
  const lists = cells(soup)
  // A place that lies in two cells stays where it is in both, or the seam opens.
  const owner = new Map<string, number>(), seam = new Set<string>()
  const place = (v: number) => `${Math.round(soup[11 * v]! * 2000)},${Math.round(soup[11 * v + 1]! * 2000)},${Math.round(soup[11 * v + 2]! * 2000)}`
  lists.forEach((list, cell) => {
    for (const t of list) for (let k = 0; k < 3; k++) {
      const key = place(3 * t + k), other = owner.get(key)
      if (other === undefined) owner.set(key, cell)
      else if (other !== cell) seam.add(key)
    }
  })
  const done: Piece[] = []
  for (const list of lists) {
    // Weld corners that agree in everything the picture can show.
    const known = new Map<string, number>(), index: number[] = [], pick: number[] = []
    for (const t of list) for (let k = 0; k < 3; k++) {
      const v = 3 * t + k, o = 11 * v
      const key = place(v) + ';' + [3, 4, 5].map((j) => Math.round(soup[o + j]! * 60)) + ';' + [6, 7, 8].map((j) => Math.round(soup[o + j]! * 160)) + ';' + [9, 10].map((j) => Math.round(soup[o + j]! * 512))
      let n = known.get(key)
      if (n === undefined) { known.set(key, (n = pick.length)); pick.push(v) }
      index.push(n)
    }
    const position = new Float32Array(pick.length * 3), others = new Float32Array(pick.length * (8 + CHANNELS)), lock = new Uint8Array(pick.length), clear = new Float32Array(pick.length)
    pick.forEach((v, i) => {
      position.set(soup.subarray(11 * v, 11 * v + 3), 3 * i)
      others.set(soup.subarray(11 * v + 3, 11 * v + 11), (8 + CHANNELS) * i)
      others.set(light.subarray(CHANNELS * samples[v]!, CHANNELS * samples[v]! + CHANNELS), (8 + CHANNELS) * i + 8)
      lock[i] = Number(seam.has(place(v)))
      clear[i] = open[samples[v]!]!
    })
    const piece = pack(new Uint32Array(index), position, others, lock, ERRORS, clear)
    if (!piece) continue
    done.push(piece)
    vertices += piece.normal.length / 4
    count(name, piece, list.length)
    for (let l = 0; l < 4; l++) levels[l]! += piece.lods[piece.errors.findLastIndex((e) => e <= ERRORS[l]!)]!.length / 3
  }
  cellCount += done.length
  return done
}
/** Everything that light meets: a material's triangles, and how bright it is where it has no colours of its own. */
const soups: { soup: Float32Array; name: string; header?: Soup['header']; place?: number; corners?: number; thin?: boolean; glow?: (u: number, v: number) => number }[] = []
for (const { header, parts, count: corners } of materials.values()) {
  const soup = new Float32Array(corners * 11)
  parts.reduce((at, p) => (soup.set(p, at), at + p.length), 0)
  soups.push({ soup: evenly(soup), name: String(header.slice(0, 4)), header })
}
// What walk/scene.ts and walk/world.ts build, in their order.
globalThis.fetch = (async (path: string) => new Response(readFileSync(join(folder, '..', String(path))))) as typeof fetch
const city = new T.Group()
const paths = await district(actors)
const signs: Practical[] = []
const rooms = roomRecesses(city, signs, shopfronts(paths)(city, signs))
for (const [i, [corners, tag]] of (glassGroups as [number, string][]).entries()) {
  if (tag !== 'window') continue
  const g = new T.BufferGeometry(), bytes = glass[i]!
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(bytes.slice(0, 12 * corners).buffer), 3))
  rooms.add(g)
}
await skyline(city, signs, async () => new T.Texture(), rooms.finish())
const continuation = new T.Mesh(setts(paths))
continuation.name = 'Downhill setts'
city.add(continuation)
for (const [place, o] of city.children.entries()) {
  if (!(o instanceof T.Mesh) || o instanceof T.InstancedMesh) continue
  const g = o.geometry as T.BufferGeometry, index = g.index, corners = index?.count ?? g.getAttribute('position').count
  o.updateMatrix()
  if (corners < 900 || !o.matrix.equals(new T.Matrix4())) continue
  const [p, n, c, u] = ['position', 'normal', 'color', 'uv'].map((k) => g.getAttribute(k) as T.BufferAttribute | undefined)
  const soup = new Float32Array(corners * 11)
  for (let i = 0; i < corners; i++) {
    const v = index ? index.getX(i) : i, at = 11 * i
    soup.set([p!.getX(v), p!.getY(v), p!.getZ(v)].map((x) => Math.round(x * 2000) / 2000), at)
    soup.set([n!.getX(v), n!.getY(v), n!.getZ(v)], at + 3)
    soup.set(c ? [c.getX(v), c.getY(v), c.getZ(v)] : [1, 1, 1], at + 6)
    if (u) soup.set([u.getX(v), u.getY(v)], at + 9)
  }
  const sign = signs.find(({ material }) => material === o.material)
  soups.push({ soup: evenly(soup), name: o.name, place, corners, thin: (o.material as T.Material).transparent, ...(sign && { glow: lit(sign) }) })
}

/** What a lit window sends out, in shares of the lamps' colour: it is switched on with them. */
function lit({ material: { emissive, emissiveMap }, intensity }: Practical) {
  const lamp = new T.Color(0xffb576), light = ({ r, g, b }: T.Color) => 0.2126 * r + 0.7152 * g + 0.0722 * b
  const full = (intensity * light(emissive)) / light(lamp), image = emissiveMap?.image as { data?: Uint8Array; width: number; height: number } | undefined
  return (u: number, v: number) => {
    // A small lamp is met by few rays: a very bright one would leave spots.
    if (!image?.data) return Math.min(4, full)
    const x = Math.min(image.width - 1, Math.floor((u - Math.floor(u)) * image.width)), y = Math.min(image.height - 1, Math.floor((v - Math.floor(v)) * image.height))
    return Math.min(4, (full * image.data[4 * (x + y * image.width)]!) / 255)
  }
}

/** Large triangles without sides longer than a few metres, so that a wall has places to keep its light at. Sides that
 * two of them share are halved in both. Slender ones stay: a cornice has corners enough. */
function evenly(soup: Float32Array) {
  const done: number[][] = [], open: number[][] = []
  const long = (a: number[], b: number[]) => {
    const x = (a[0]! + b[0]!) / 2, y = (a[1]! + b[1]!) / 2
    // Grows slowly outside the street: with a jump, a side on one side of it would never be short enough for the other.
    const off = Math.max(0, Math.abs(x) - 85, Math.abs(y - 326) - 58)
    return Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!) > Math.min(9, 1.6 + off / 3)
  }
  const middle = (a: number[], b: number[]) => a.map((x, i) => (i < 3 ? Math.round((x + b[i]!) * 1000) / 2000 : (x + b[i]!) / 2))
  let whole = 0
  for (let t = 0; t < soup.length; t += 33) {
    const [a, b, c] = [0, 11, 22].map((k) => Array.from(soup.subarray(t + k, t + k + 11))) as [number[], number[], number[]]
    const u = [0, 1, 2].map((i) => b[i]! - a[i]!) as [number, number, number], v = [0, 1, 2].map((i) => c[i]! - a[i]!) as [number, number, number]
    const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
    if (area < 0.8 || (!long(a, b) && !long(b, c) && !long(c, a))) { soup.copyWithin(33 * whole++, t, t + 33); continue }
    open.push([...a, ...b, ...c])
  }
  while (open.length) {
    const t = open.pop()!, corner = [t.slice(0, 11), t.slice(11, 22), t.slice(22)] as [number[], number[], number[]]
    const cut = [long(corner[0], corner[1]), long(corner[1], corner[2]), long(corner[2], corner[0])], many = cut.filter(Boolean).length
    if (!many) { done.push(t); continue }
    // Turned so that what is cut comes first.
    const turn = many === 1 ? cut.indexOf(true) : many === 2 ? (cut.indexOf(false) + 1) % 3 : 0
    const [a, b, c] = [0, 1, 2].map((i) => corner[(i + turn) % 3]!) as [number[], number[], number[]], ab = middle(a, b)
    if (many === 1) { open.push([...a, ...ab, ...c], [...ab, ...b, ...c]); continue }
    const bc = middle(b, c)
    if (many === 2) { open.push([...ab, ...b, ...bc], [...a, ...ab, ...bc], [...a, ...bc, ...c]); continue }
    const ca = middle(c, a)
    open.push([...a, ...ab, ...ca], [...ab, ...b, ...bc], [...ca, ...bc, ...c], [...ab, ...bc, ...ca])
  }
  const out = new Float32Array(33 * (whole + done.length))
  out.set(soup.subarray(0, 33 * whole))
  done.forEach((t, i) => out.set(t, 33 * (whole + i)))
  return out
}

/** One sample for all corners that lie together and face the same way. */
function sampled() {
  const corners = soups.reduce((s, { soup }) => s + soup.length / 11, 0)
  const ids = new Uint32Array(corners), solid = new Float32Array(3 * corners), pale = new Float32Array(corners / 3), glows = new Float32Array(corners / 3), thin = new Uint8Array(corners / 3)
  let size = 1 << 22, used = 0
  while (size < corners) size *= 2
  const table = new Int32Array(size).fill(-1), keys = new Int32Array(4 * corners), sums = new Float32Array(8 * corners).fill(0)
  let at = 0
  for (const { soup, glow, header, thin: clear } of soups) for (let t = 0; t < soup.length; t += 33) {
    const middle = [0, 1, 2].map((a) => (soup[t + a]! + soup[t + 11 + a]! + soup[t + 22 + a]!) / 3)
    let bright = 0
    for (let k = 0; k < 3; k++, at++) {
      const o = t + 11 * k, [x, y, z] = soup.subarray(o, o + 3) as unknown as [number, number, number], n = soup.subarray(o + 3, o + 6)
      bright += (0.2126 * soup[o + 6]! + 0.7152 * soup[o + 7]! + 0.0722 * soup[o + 8]!) / 3
      solid.set([x - origin[0], z - origin[2], origin[1] - y], 3 * at)
      const near = Math.abs(x) < 85 && Math.abs(y - 326) < 58, grid = near ? 14 : 2
      const key = [Math.round(x * grid), Math.round(y * grid), Math.round(z * grid), (Math.round(n[0]! * 1.4) + 2) * 25 + (Math.round(n[1]! * 1.4) + 2) * 5 + Math.round(n[2]! * 1.4) + 2] as const
      let slot = (Math.imul(key[0], 73856093) ^ Math.imul(key[1], 19349663) ^ Math.imul(key[2], 83492791) ^ Math.imul(key[3], 2654435)) >>> 0
      for (slot &= size - 1; table[slot]! >= 0; slot = (slot + 1) & (size - 1)) {
        const id = 4 * table[slot]!
        if (keys[id] === key[0] && keys[id + 1] === key[1] && keys[id + 2] === key[2] && keys[id + 3] === key[3]) break
      }
      if (table[slot]! < 0) { keys.set(key, 4 * used); table[slot] = used++ }
      const id = table[slot]!
      ids[at] = id
      // A little into the triangle: right in a corner of the street it is dark, and that is not what a wall gets.
      const away = Math.hypot(middle[0]! - x, middle[1]! - y, middle[2]! - z), step = Math.min(0.12, 0.4 * away) / (away || 1)
      const sum = sums.subarray(8 * id, 8 * id + 8)
      sum[0]! += x + (middle[0]! - x) * step
      sum[1]! += y + (middle[1]! - y) * step
      sum[2]! += z + (middle[2]! - z) * step
      for (let a = 0; a < 3; a++) sum[3 + a]! += n[a]!
      sum[7] = sum[6] ? Math.max(sum[7]!, x * n[0]! + y * n[1]! + z * n[2]!) : x * n[0]! + y * n[1]! + z * n[2]!
      sum[6]!++
    }
    pale[at / 3 - 1] = T.MathUtils.clamp(bright, 0.02, 0.6)
    // Water stands in hollows only: elsewhere its film is not drawn.
    thin[at / 3 - 1] = Number(clear || header?.[0] === 'water')
    if (glow) glows[at / 3 - 1] = glow((soup[t + 9]! + soup[t + 20]! + soup[t + 31]!) / 3, (soup[t + 10]! + soup[t + 21]! + soup[t + 32]!) / 3)
  }
  const places = new Float32Array(6 * used)
  for (let i = 0; i < used; i++) {
    const [x, y, z, nx, ny, nz, many, out] = sums.subarray(8 * i, 8 * i + 8) as unknown as number[], long = Math.hypot(nx!, ny!, nz!) || 1
    const n = [nx! / long, ny! / long, nz! / long] as const, p = [x! / many!, y! / many!, z! / many!] as const
    // As far out as the outermost of them: a joint between two stones gets what the stones get.
    const deep = T.MathUtils.clamp(out! - (p[0] * n[0] + p[1] * n[1] + p[2] * n[2]), 0, 0.1)
    places.set([p[0] + deep * n[0] - origin[0], p[2] + deep * n[2] - origin[2], origin[1] - p[1] - deep * n[1], n[0], n[2], -n[1]], 6 * i)
  }
  return { ids, solid, pale, glows, thin, places }
}
const { ids, solid: walls, pale, glows, thin, places } = sampled()
const dawn = performance.now()
console.log(`${pale.length} triangles, light in ${places.length / 6} places`)
const ground = JSON.parse(readFileSync(join(folder, 'ground.json'), 'utf8')) as Record<string, number>
const { ox, oy, scale, width: across, height: along } = parseGrid(ground)
const breath = { square: AIR, from: [ox, oy] as [number, number], size: [Math.ceil(across / scale / AIR), Math.ceil(along / scale / AIR)] as [number, number] }
let airs = new Uint8Array()
const area = [ox, oy, ox + across / scale, oy + along / scale] as [number, number, number, number]
const { light, open, seen: shown } = await bake(walls, ids, pale, glows, thin, places, eyes(paths, origin, area), origin, (light, trace) => { airs = air(breath, paths, origin, trace, light, ids, pale, glows) })
// What no camera sees.
shown.forEach((seen, s) => { if (!seen) open[s] = -1 })
console.log(`${Math.round((100 * shown.reduce((n, seen) => n + seen, 0)) / shown.length)} % of the places in sight`)
console.log(`light in ${((performance.now() - dawn) / 1000).toFixed(0)} s`)

const street: unknown[] = [], built: unknown[] = []
/** All parts in the order in which walk/light.ts counts them. */
const all: Piece[] = [], through: boolean[] = []
let from = 0
for (const { soup, name, header, place, corners, thin } of soups) {
  const samples = ids.subarray(from, (from += soup.length / 11))
  const done = reduce({ soup, name: header ? name : 'built ' + (name || place), samples }, light, open)
  if (done.length) (header ? street.push([header, ...Object.values(write(store, done))]) : built.push([place, name, corners, ...Object.values(write(store, done))]))
  all.push(...done)
  for (const _ of done) through.push(thin || header?.[0] === 'water')
}

// What a camera can see from each square of the ground, with the finest level of each part.
const total = all.reduce((s, p) => s + p.lods[0]!.length / 3, 0), solid = new Float32Array(9 * total), part = new Uint16Array(total)
let triangle = 0
for (const [id, { position, lods }] of all.entries()) for (let i = 0; i < lods[0]!.length; i += 3, triangle++) {
  part[triangle] = id
  // The file is Z-up. A camera and the sun are given as walk/scene.ts turns it.
  for (let k = 0; k < 3; k++) {
    const [x, y, z] = position.subarray(3 * lods[0]![i + k]!)
    solid.set([x! - origin[0], z! - origin[2], origin[1] - y!], 9 * triangle + 3 * k)
  }
}
const began = performance.now()
const seen = await sight(solid, part, Uint8Array.from(through, Number), paths, origin, area)
const [views, shades] = [0, 4].map((shift) => Math.round(seen.codes.reduce((n, code) => n + Number(((code >> shift) & 15) > 0), 0) / seen.squares))

const { car, bytes: carBytes, triangles: carTriangles } = await lightCar(readFileSync(join(folder, vehicle)))
const crowd = await lightPeople(folder + '/')

if (process.argv.includes('--table')) for (const [k, v] of [...table].sort((a, b) => b[1][0]! - a[1][0]!)) console.log(k.padEnd(34), v.map((n) => String(Math.round(n / 100) / 10).padStart(8)).join(''))
const join8 = (list: Uint8Array[]) => Buffer.concat(list.map((b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength)))
writeFileSync(join(folder, 'light.bin'), store.bytes)
writeFileSync(join(folder, 'light-car.bin'), carBytes)
writeFileSync(join(folder, 'light-people.bin'), crowd.bytes)
writeFileSync(join(folder, 'light-glass.bin'), join8(glass))
writeFileSync(join(folder, 'light-air.bin'), airs)
writeFileSync(join(folder, 'light-sight.bin'), join8([new Uint8Array(seen.table.buffer), seen.codes]))
writeFileSync(join(folder, 'light.json'), JSON.stringify({ glass: glassGroups, street, built, car, people: crowd.people, sight: seen.plan, air: breath }))
const mib = (n: number) => (n / 1048576).toFixed(1) + ' MiB'
console.log(`${before} triangles and ${built.length} built parts to ${levels.map((n) => Math.round(n / 1000) + 'k').join(' / ')}, in ${cellCount} cells, ${vertices} vertices (${mended} mended), ${mib(store.size)}; a car ${carTriangles.map((n) => Math.round(n / 1000) + 'k').join(' / ')}, ${mib(carBytes.length)}; people ${crowd.triangles.map((row) => row.slice(0, 3).join(' / ')).join(', ')}; of ${all.length} parts ${views} in sight from a square and ${shades} that shade them, ${seen.squares} squares in ${((performance.now() - began) / 1000).toFixed(0)} s; glass ${mib(glass.reduce((s, b) => s + b.length, 0))}`)
