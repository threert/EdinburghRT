// What Edinburgh knows about itself, said once for every device: the path of the sun, the parts of its sky, which lamps
// are switched together, what glows, where a camera can be. The tool that prepares scenes (@threert/three/prepare) makes
// one file of that and the street (street.ts); each device's renderer takes from it what it has room for.
//
//   npm run walk:scene && node tools/prepare.ts [folder]     writes prepared.json and prepared.bin, into walk/scene without a folder
//
// It needs a checkout of ThreeRT beside this one, or THREERT_PREPARE with the path of its packages/three/src/prepare/prepare.ts,
// and 24 GB of memory (node --max-old-space-size=24000). PREPARE_CACHE names a folder that keeps finished parts for the next run,
// and PREPARE_GROWTH says how far apart the levels are (docs/PREPARE.md in ThreeRT).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as T from 'three/webgpu'
import { parseGrid } from '../walk/assets.ts'
import type { Practical } from '../walk/arcade.ts'
import { moods } from '../walk/forecast.ts'
import { fixtures } from '../walk/lamps.ts'
import { origin, site, solarVector } from '../walk/site.ts'
import { falloff } from '../walk/sky.ts'
import { builtKey } from '../walk/still.ts'
import { folder, street, type Header } from './street.ts'

const { prepare, save, describe } = await import(process.env.THREERT_PREPARE ?? '../../ThreeRT/packages/three/src/prepare/prepare.ts')
/** The hours at which the sun's light is worked out, two of them those of the guided walk (walk/forecast.ts): dry, and after the rain. In between it is blended. */
const HOURS = [9.5, moods[0]!.hour, moods[3]!.hour, 17.3]
const { city, survey, built, extras, lights, signs, paths } = await street()

city.static = true
for (const mesh of survey) {
  const header = mesh.userData.header as Header
  // Water stands in hollows only: elsewhere its film is not drawn.
  describe(mesh, { surface: mesh.name, thin: header[0] === 'water' })
}
for (const o of built) {
  const mesh = o as T.Mesh, sign = signs.find(({ material }) => material === mesh.material)
  describe(mesh, { surface: builtKey(mesh), ...(sign && { glow: lit(sign), group: 'street' }) })
  // As bright as it gets: the walk switches it.
  if (sign) sign.material.emissiveIntensity = sign.intensity
}
// Light goes through glass.
for (const { mesh, key, glass } of extras) describe(mesh, { surface: key, thin: !!glass })
for (const lamp of lights) describe(lamp, { changes: 'power', group: 'lanterns' })
for (const { at, cd, range, bank } of fixtures) {
  const lamp = new T.PointLight(0xffffff, cd, range)
  lamp.position.fromArray(at)
  // One is switched by whoever walks past.
  city.add(describe(lamp, { changes: 'power', group: bank < 0 ? 'arcade' : 'street' }))
}
city.add(describe(new T.DirectionalLight(), { moves: { at: HOURS, towards: (hour: number) => solarVector(site.latitude, site.declination, hour, site.heading) } }))
// The band along the horizon, as walk/sky.ts has it. Below there is more ground, which the survey does not have.
const band = (y: number) => Math.exp(-falloff * Math.abs(y)), ground = (y: number) => (y < 0 ? 0.25 : 1)
city.add(describe(new T.HemisphereLight(), { sky: { zenith: ({ y }: T.Vector3) => (1 - band(y)) * ground(y), horizon: ({ y }: T.Vector3) => band(y) * ground(y) } }))
const { ox, oy, scale, width, height } = parseGrid(JSON.parse(readFileSync(join(folder, 'ground.json'), 'utf8')))
city.add(describe(new T.PerspectiveCamera(), {
  within: {
    area: [ox - origin[0], origin[1] - oy - height / scale, ox + width / scale - origin[0], origin[1] - oy],
    floor: (x: number, z: number) => (paths.clear(x + origin[0], origin[1] - z) ? paths.elevation(x + origin[0], origin[1] - z) - origin[2] : undefined),
    eyes: [0.4, 3.9],
  },
}))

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

const { PREPARE_CACHE: cache, PREPARE_GROWTH: growth } = process.env
const began = performance.now(), done = await prepare(city, { log: console.log, ...(cache && { cache }), ...(growth && { growth: +growth }) })
save(done, join(process.argv[2] ?? folder, 'prepared'))
const { plan } = done
console.log(`${plan.surfaces.length} surfaces, ${plan.runs} runs, ${(plan.bytes / 1048576).toFixed(0)} MiB, ${((performance.now() - began) / 1000).toFixed(0)} s, ${plan.source.slice(0, 12)}`)
