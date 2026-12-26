// The player has 300 000 triangles and everybody else 24 000, each moved by its bones: on a phone more than the street
// that is in sight. Each level of detail has corners of its own: what the model has at that place, and the normal with
// which the level looks most like the model (normals.ts). A visor mirrors, too.
import { readFileSync } from 'node:fs'
import { MeshoptEncoder as encoder, MeshoptSimplifier as simplifier } from 'meshoptimizer'
import { fitted, original, parted } from './normals.ts'
import { Store } from './pieces.ts'

/** What each level may be off by, in metres. */
const ERRORS = [0.002, 0.005, 0.012, 0.03, 0.07]
/** Metres that count as much as a normal off by one, and as the texture's whole width. The texture is a
 * patchwork: who slides by a hundredth of it wears a piece of something else. */
const TURN = 0.06, SLIDE = 2.8

type Accessor = { bufferView: number; byteOffset?: number; componentType: number; count: number; type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4'; normalized?: boolean }
type Gltf = {
  accessors: Accessor[]; bufferViews: { byteOffset?: number; byteStride?: number }[]
  meshes: { primitives: { indices: number; attributes: Record<'POSITION' | 'NORMAL' | 'TEXCOORD_0', number> }[] }[]
}

/** The one mesh of a model, with vertices as wide as three.js reads them. */
function skin(file: Buffer) {
  const size = file.readUInt32LE(12), gltf = JSON.parse(file.toString('utf8', 20, 20 + size)) as Gltf, start = 28 + size
  const numbers = (id: number) => {
    const { bufferView, byteOffset = 0, componentType: type, count, type: kind, normalized } = gltf.accessors[id]!, view = gltf.bufferViews[bufferView]!
    const wide = kind === 'SCALAR' ? 1 : Number(kind[3])
    const [bytes, full, get] = ({
      5120: [1, 127, (at: number) => file.readInt8(at)], 5121: [1, 255, (at: number) => file.readUInt8(at)], 5122: [2, 32767, (at: number) => file.readInt16LE(at)],
      5123: [2, 65535, (at: number) => file.readUInt16LE(at)], 5125: [4, 1, (at: number) => file.readUInt32LE(at)], 5126: [4, 1, (at: number) => file.readFloatLE(at)],
    } as Record<number, [number, number, (at: number) => number]>)[type]!
    const from = start + (view.byteOffset ?? 0) + byteOffset, step = view.byteStride ?? wide * bytes
    return Float64Array.from({ length: wide * count }, (_, i) => get(from + Math.floor(i / wide) * step + (i % wide) * bytes) / (normalized ? full : 1))
  }
  const { indices, attributes } = gltf.meshes[0]!.primitives[0]!
  return { index: Uint32Array.from(numbers(indices)), position: Float32Array.from(numbers(attributes.POSITION)), normal: numbers(attributes.NORMAL), uv: numbers(attributes.TEXCOORD_0) }
}

export const PEOPLE = ['space-marine', 'teacher', 'fisherman', 'man-in-t-shirt', 'business-woman'].map((name) => name + '.bin')
/** By the names of their files. */
export async function lightPeople(folder: string, names = PEOPLE) {
  await Promise.all([simplifier.ready, encoder.ready])
  const store = new Store(), triangles: number[][] = []
  const people = Object.fromEntries(names.map((name) => {
    const { index, position, normal, uv } = skin(readFileSync(folder + name)), n = position.length / 3, looks = new Float32Array(5 * n)
    for (let i = 0; i < n; i++) looks.set([normal[3 * i]!, normal[3 * i + 1]!, normal[3 * i + 2]!, uv[2 * i]!, uv[2 * i + 1]!], 5 * i)
    const low = [0, 1, 2].map((a) => position.reduce((m, v, i) => (i % 3 === a ? Math.min(m, v) : m), Infinity)), high = [0, 1, 2].map((a) => position.reduce((m, v, i) => (i % 3 === a ? Math.max(m, v) : m), -Infinity))
    // Someone is about 1.8 m tall, whatever the model counts in.
    const unit = Math.max(...high.map((h, a) => h - low[a]!)) / 1.8, metre = 1 / simplifier.getScale(position, 3)
    const metres = position.map((v) => v / unit), looking = Float32Array.from(normal), near = original({ position: metres, normal: looking, index })
    const lods: Uint32Array[] = [], errors: number[] = [], corners: number[] = [], normals: number[] = []
    let current = index
    for (const error of ERRORS) {
      const next = new Uint32Array(simplifier.simplifyWithAttributes(current as Uint32Array<ArrayBuffer>, position, 3, looks, 5, [TURN, TURN, TURN, SLIDE, SLIDE].map((x) => x * unit * metre), null, 0, error * unit, ['ErrorAbsolute', 'Prune'])[0])
      // The seams of a texture stay, and with them a number of triangles.
      if (lods.length && next.length > 0.85 * current.length) continue
      const { index: order, from } = parted(near, { position: metres, normal: looking, index: next }), [to] = encoder.reorderMesh(order, true, false), old: number[] = [], first = corners.length
      to.forEach((k, v) => { if (k !== 0xffffffff) old[k] = from[v]! })
      const take = (all: Float32Array) => Float32Array.from({ length: 3 * old.length }, (_, i) => all[3 * old[Math.floor(i / 3)]! + (i % 3)]!)
      for (const v of old) corners.push(v)
      for (const x of fitted(near, { position: take(metres), normal: take(looking), index: order })) normals.push(x)
      lods.push(order.map((k) => k + first))
      errors.push(error)
      current = next
    }
    let total = 0
    const starts = lods.map((lod) => (total += lod.length) - lod.length), wide = corners.length > 65535
    const at = store.put(...lods.map((lod) => (wide ? lod : Uint16Array.from(lod)))), source = store.put(Uint32Array.from(corners))
    const facing = store.put(Int16Array.from({ length: 4 * corners.length }, (_, i) => (i % 4 < 3 ? Math.round(32767 * normals[3 * (i >> 2) + (i % 4)]!) : 0)))
    const centre = low.map((v, a) => (v + high[a]!) / 2) as [number, number, number], radius = Math.hypot(...low.map((v, a) => high[a]! - v)) / 2
    triangles.push([index.length, ...lods.map((lod) => lod.length)].map((x) => x / 3))
    return [name, { bytes: wide ? 4 : 2, index: at, indices: total, corners: source, normals: facing, piece: [0, corners.length, starts, lods.map((lod) => lod.length), errors, [...centre, radius]] }]
  }))
  return { people, bytes: store.bytes, triangles }
}

if (import.meta.main) {
  // Only the people, into the files that light-scene.ts wrote.
  const { writeFileSync } = await import('node:fs'), folder = new URL('../walk/scene/', import.meta.url)
  const { people, bytes, triangles } = await lightPeople(folder.pathname)
  writeFileSync(new URL('light-people.bin', folder), bytes)
  writeFileSync(new URL('light.json', folder), JSON.stringify({ ...JSON.parse(readFileSync(new URL('light.json', folder), 'utf8')), people }))
  PEOPLE.forEach((name, i) => console.log(name.padEnd(24), triangles[i]!.join(' / '), people[name]!.piece[1], 'corners'))
  console.log((bytes.length / 1048576).toFixed(1) + ' MiB')
}
