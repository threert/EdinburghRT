// What Edinburgh knows about itself, said once for every device: the path of the sun, the parts of its sky, which lamps
// are switched together, what glows, where a camera can be. The tool that prepares scenes (@threert/three/prepare) makes
// one file of that and the street (street.ts); each device's renderer takes from it what it has room for.
//
//   npm run walk:scene && node tools/prepare.ts [folder]     writes prepared.json and prepared.bin, into walk/scene without a folder
//
// It needs a checkout of ThreeRT beside this one, or THREERT_PREPARE with the path of its packages/three/src/prepare/prepare.ts,
// and 24 GB of memory (node --max-old-space-size=24000). PREPARE_CACHE names a folder that keeps finished parts for the next run,
// and PREPARE_GROWTH says how far apart the levels are (docs/PREPARE.md in ThreeRT).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import * as T from 'three/webgpu'
import { parseGrid } from '../walk/assets.ts'
import type { Practical } from '../walk/arcade.ts'
import { moods } from '../walk/forecast.ts'
import { fixtures } from '../walk/lamps.ts'
import { origin, site, solarVector } from '../walk/site.ts'
import { parts } from '../walk/sky.ts'
import { builtKey } from '../walk/still.ts'
import { luminance } from '../walk/stones.ts'
import { bright, movers } from './bodies.ts'
import { folder, street, type Header } from './street.ts'

const { prepare, save, describe } = await import(process.env.THREERT_PREPARE ?? '../../ThreeRT/packages/three/src/prepare/prepare.ts')
/** The hours at which the sun's light is worked out, two of them those of the guided walk (walk/forecast.ts): dry, and after the rain. In between it is blended. */
const HOURS = [9.5, moods[0]!.hour, moods[3]!.hour, 17.3]
const { city, survey, built, extras, lights, signs, paths, fabric } = await street()
/** How bright the picture of a mesh is on average. */
const mean = (mesh: T.Mesh) => { const { map } = mesh.material as T.MeshStandardMaterial; return map ? (map === fabric ? bright(map) : luminance[map.name]) : undefined }

city.static = true
for (const mesh of survey) {
  const header = mesh.userData.header as Header
  // Water stands in hollows only: elsewhere its film is not drawn.
  describe(mesh, { surface: mesh.name, thin: header[0] === 'water', mapped: mean(mesh) })
}
for (const o of built) {
  const mesh = o as T.Mesh, sign = signs.find(({ material }) => material === mesh.material)
  describe(mesh, { surface: builtKey(mesh), mapped: mean(mesh), ...(sign && { glow: lit(sign), group: 'street' }) })
  // As bright as it gets: the walk switches it.
  if (sign) sign.material.emissiveIntensity = sign.intensity
}
// Light goes through glass. That of a lamp is as bright as it, and nobody sees through it.
for (const { mesh, key, glass, circuit } of extras) {
  describe(mesh, { surface: key, thin: !!glass, ...(glass && { group: circuit ?? 'lanterns' }) })
  if (glass) (mesh.material as T.Material).transparent = false
}
for (const lamp of lights) describe(lamp, { changes: 'power', group: 'lanterns' })
for (const { at, cd, range, bank } of fixtures) {
  const lamp = new T.PointLight(0xffffff, cd, range)
  lamp.position.fromArray(at)
  // One is switched by whoever walks past.
  city.add(describe(lamp, { changes: 'power', group: bank < 0 ? 'arcade' : 'street' }))
}
city.add(describe(new T.DirectionalLight(), { moves: { at: HOURS, towards: (hour: number) => solarVector(site.latitude, site.declination, hour, site.heading) } }))
city.add(describe(new T.HemisphereLight(), { sky: { zenith: ({ y }: T.Vector3) => parts.zenith(y), horizon: ({ y }: T.Vector3) => parts.horizon(y) } }))
const { ox, oy, scale, width, height } = parseGrid(JSON.parse(readFileSync(join(folder, 'ground.json'), 'utf8')))
city.add(describe(new T.PerspectiveCamera(), {
  within: {
    area: [ox - origin[0], origin[1] - oy - height / scale, ox + width / scale - origin[0], origin[1] - oy],
    floor: (x: number, z: number) => (paths.clear(x + origin[0], origin[1] - z) ? paths.elevation(x + origin[0], origin[1] - z) - origin[2] : undefined),
    eyes: [0.4, 3.9],
    // What the walk itself asks of the ground: the cars drive farther than anybody walks (walk/traffic.ts).
    ground: { step: 1 / 16, area: [-124 - origin[0], origin[1] - oy - height / scale, 134 - origin[0], origin[1] - oy], height: (x: number, z: number) => { const h = paths.elevation(x + origin[0], origin[1] - z); return h ? h - origin[2] : undefined } },
  },
}))
const { all, pictures } = await movers(describe)
city.add(...all)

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

/** A picture of linear light, its first row at the top, as a display has it. */
function png({ data, width, height }: { data: Uint8Array; width: number; height: number }) {
  const rows = Buffer.alloc((3 * width + 1) * height), shown = (v: number) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) rows[(3 * width + 1) * y + 1 + 3 * x + c] = shown(data[4 * (y * width + x) + c]! / 255)
  const part = (name: string, body: Buffer) => {
    const all = Buffer.concat([Buffer.alloc(4), Buffer.from(name), body, Buffer.alloc(4)])
    all.writeUInt32BE(body.length, 0)
    all.writeUInt32BE(crc32(all.subarray(4, -4)), all.length - 4)
    return all
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(rows)), part('IEND', Buffer.alloc(0))])
}

const { PREPARE_CACHE: cache, PREPARE_GROWTH: growth } = process.env
const began = performance.now(), done = await prepare(city, { log: console.log, ...(cache && { cache }), ...(growth && { growth: +growth }) })
save(done, join(process.argv[2] ?? folder, 'prepared'))
// The pictures that are nowhere else by themselves, for walk/look.ts: what the figures wear, and the painted curtains.
for (const [name, file] of pictures) writeFileSync(join(folder, `${name}.jpg`), file)
writeFileSync(join(folder, 'fabric.png'), png(fabric.image as { data: Uint8Array; width: number; height: number }))
const { plan } = done
console.log(`${plan.surfaces.length} surfaces, ${plan.runs} runs, ${(plan.bytes / 1048576).toFixed(0)} MiB, ${((performance.now() - began) / 1000).toFixed(0)} s, ${plan.source.slice(0, 12)}`)
