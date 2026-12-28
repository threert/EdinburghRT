// The still street of the walk as three.js objects, without a renderer: the survey's blocks as walk/scene.ts loads them
// and what the walk builds itself while it starts (shops, tenements, setts). Everything lies in the survey's metres,
// Z up, below one group that turns it as the walk does.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as T from 'three/webgpu'
import { parseBlocks, type RGB } from '../viewer/assets.ts'
import { cutClose } from '../walk/close-cut.ts'
import { district } from '../walk/district.ts'
import { clockwork } from '../walk/landmarks.ts'
import { roomRecesses } from '../walk/rooms.ts'
import { setts } from '../walk/setts.ts'
import { shopfronts } from '../walk/shops.ts'
import { skyline } from '../walk/skyline.ts'
import { smoothStone } from '../walk/masonry.ts'
import { checkPlate, clearPlate } from '../walk/plaque.ts'
import { lanterns } from '../walk/street-furniture.ts'
import { actors, removeParasols } from '../walk/walkers.ts'
import { origin } from '../walk/site.ts'
import { partition, type Practical } from '../walk/arcade.ts'
import { fixtures, lampColour } from '../walk/lamps.ts'
import { luminance } from '../walk/stones.ts'

export const folder = join(import.meta.dirname, '..', 'walk', 'scene')
export type Header = [tag: string, roughness: number, metalness: number, emission: number, hue?: RGB]
/** What the walk's own renderers draw apart from the street, because it changes: the glass of the lamps, the lanterns and the
 *  hands of the clock. Others take them with the street. */
export type Extra = { mesh: T.Mesh; key: string; glass?: boolean; circuit?: string }
/** Lamp glass and windows as they are in the survey: walk/arcade.ts and walk/rooms.ts read their triangles. */
export type Panes = { groups: [count: number, tag: string, roughness: number, metalness: number, emission: number, hue?: RGB][]; bytes: Uint8Array[] }
const keys = [['position', 3], ['normal', 3], ['color', 3], ['uv', 2]] as const

export async function street() {
  const city = new T.Group(), panes: Panes = { groups: [], bytes: [] }, parts = new Map<string, { header: Header; geometries: T.BufferGeometry[] }>()
  city.name = 'City'
  city.position.set(-origin[0], -origin[2], origin[1])
  city.rotation.x = -Math.PI / 2
  let letters = 0, panels = 0
  for (const part of parseBlocks(JSON.parse(readFileSync(join(folder, 'city.json'), 'utf8')))) {
    const file = readFileSync(join(folder, part.name)), data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
    let offset = 0
    for (const [count, tag, r, m, e, hue] of part.groups) {
      const from = offset
      offset += 44 * count
      if (tag.startsWith('walker-')) continue
      if (tag === 'lamp' || tag === 'window') {
        panes.bytes.push(new Uint8Array(data, from, 44 * count))
        panes.groups.push([count, tag, r, m, e, ...(hue ? [hue] : [])] as Panes['groups'][number])
        continue
      }
      const g = new T.BufferGeometry()
      let at = from
      for (const [key, width] of keys) {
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
      const header = (hue ? [tag, r, m, e, hue] : [tag, r, m, e]) as Header, id = header.join('/')
      const entry = parts.get(id) ?? parts.set(id, { header, geometries: [] }).get(id)!
      entry.geometries.push(g)
    }
  }
  checkPlate(letters, panels)
  const survey: T.Mesh[] = [], maps = new Map<string, T.Texture>(), named = (name: string) => maps.get(name) ?? maps.set(name, Object.assign(new T.Texture(), { name })).get(name)!
  for (const [id, { header, geometries }] of parts) for (const g of geometries) {
    const [tag, roughness, metalness] = header, mean = luminance[tag]
    const mesh = new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness, metalness, ...(mean && { map: named(tag), color: new T.Color().setScalar(1 / mean) }) }))
    mesh.name = id
    mesh.userData.header = header
    survey.push(mesh)
  }

  // What walk/scene.ts and walk/world.ts build, in their order.
  globalThis.fetch = (async (path: string) => new Response(readFileSync(join(folder, '..', String(path))))) as typeof fetch
  const paths = await district(actors), signs: Practical[] = []
  const rooms = roomRecesses(city, signs, shopfronts(paths)(city, signs))
  for (const [i, [corners, tag]] of panes.groups.entries()) {
    if (tag !== 'window') continue
    const g = new T.BufferGeometry(), bytes = panes.bytes[i]!
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(bytes.slice(0, 12 * corners).buffer), 3))
    rooms.add(g)
  }
  const map = async (name: string) => named(name)
  const fabric = Object.assign(rooms.finish(), { name: 'fabric' })
  await skyline(city, signs, map, fabric)
  const continuation = new T.Mesh(setts(paths), new T.MeshStandardMaterial({ vertexColors: true, map: await map('paving') }))
  continuation.name = 'Downhill setts'
  city.add(continuation)
  const built = [...city.children], extras: Extra[] = []
  // The time of the day that a device without a moving clock shows.
  clockwork(city)(16.44)
  lanterns(city)(1)
  for (const o of city.children.slice(built.length)) o.traverse((part) => {
    const mesh = part as T.Mesh
    if (mesh.isMesh) extras.push({ mesh, key: `extra ${mesh.name || 'Hands'}#${extras.length}`, glass: (mesh.material as T.Material).transparent })
  })
  for (const [i, [corners, tag, ...rest]] of panes.groups.entries()) if (tag === 'lamp') {
    const g = new T.BufferGeometry(), bytes = panes.bytes[i]!
    let at = 0
    for (const [key, width] of keys) {
      g.setAttribute(key, new T.BufferAttribute(new Float32Array(bytes.slice(at, at + 4 * corners * width).buffer), width))
      at += 4 * corners * width
    }
    // Each circuit's by itself, shining as walk/arcade.ts has it. What is near none of them is switched with the street's.
    const [, , power, hue] = rest, own = new T.Color(...(hue ?? [1, 1, 1])), parts = new Map<string, { lamp?: T.Color; index: number[] }>()
    partition(g).forEach((index, n) => {
      const fixture = fixtures[n - 1], circuit = fixture && fixture.bank < 0 ? 'arcade' : 'street', name = fixture ? `${circuit} ${fixture.bank}` : circuit
      if (!index.length) return
      const part = parts.get(name) ?? parts.set(name, { index: [], ...(fixture && { lamp: new T.Color(lampColour(fixture.bank)) }) }).get(name)!
      for (const v of index) part.index.push(v)
    })
    for (const [name, { lamp, index }] of parts) {
      const some = g.clone().setIndex(index)
      const mesh = new T.Mesh(some, new T.MeshStandardMaterial({ vertexColors: true, roughness: rest[0], emissive: lamp ?? own, emissiveIntensity: lamp ? 5.5 : 1.4 * power }))
      city.add(mesh)
      extras.push({ mesh, key: [tag, ...rest, name].join('/'), glass: true, circuit: name.split(' ')[0]! })
    }
  }
  const lights = city.children.filter((o): o is T.PointLight => (o as T.PointLight).isPointLight)
  city.add(...survey)
  city.updateMatrixWorld(true)
  return { city, survey, built, extras, lights, signs, paths, panes, fabric }
}
