import { smoothStone } from './masonry.ts'
import { cutClose } from './close-cut.ts'
import { installSky, outlets, splitFixtures, type Atmosphere, type Practical } from './arcade.ts'
import { roomRecesses, type Display } from './rooms.ts'
import type { RainField } from './rain.ts'
import type { Moment } from './relight.ts'
import * as T from 'three/webgpu'
import { removeParasols } from './walkers.ts'
import { fitTexture, parseBlocks, read, type RGB } from './assets.ts'
import { lightCells, street, type LightScene } from './light.ts'
import { stillStreet } from './still.ts'

async function environment(name: 'clouds' | 'sky') {
  const texture = new T.DataTexture(
    new Uint16Array(await read(`${name}.bin`)),
    2048,
    1024,
    T.RGBAFormat,
    T.HalfFloatType,
  )
  texture.mapping = T.EquirectangularReflectionMapping
  texture.minFilter = texture.magFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}
const textures = new Map<string, Promise<T.Texture>>()
function map(name: string): Promise<T.Texture> {
  const cached = textures.get(name)
  if (cached) return cached
  const texture = new T.TextureLoader().loadAsync('/scene/' + name + '.jpg').then((t) => {
    t.wrapS = t.wrapT = T.RepeatWrapping
    if (!name.endsWith('-n') && !name.endsWith('-r')) t.colorSpace = T.SRGBColorSpace
    // Of a stone: grey, so that three of its kind fit into one (surfaces.ts).
    t.userData.shade = name in luminance
    t.anisotropy = 4
    fitTexture(t, 'city')
    return t
  })
  textures.set(name, texture)
  return texture
}

// The vertex colours carry the authored linear albedo. These greyscale
// detail maps were stored in sRGB. Divide by the mean *decoded* luminance
// to preserve the base colour instead of darkening it on every bounce.
const luminance: Record<string, number> = {
  blocks: 0.414,
  flags: 0.414,
  kirk: 0.465,
  paving: 0.418,
  plaster: 0.413,
  road: 0.417,
  roof: 0.425,
  rubble: 0.438,
  stone: 0.305,
}

type Pbr = T.MeshStandardMaterial | T.MeshStandardNodeMaterial
type Materials = Map<string, Pbr>
async function surface(surfaces: Materials, field: RainField, tag: string, r: number, m: number, e: number, hue?: RGB) {
  const id = [tag, r, m, e, hue].join('/')
  const cached = surfaces.get(id)
  if (cached) return cached
  const ground = ['road', 'flags', 'paving', 'water'].includes(tag)
  const Material = ground || street.known ? T.MeshStandardNodeMaterial : T.MeshStandardMaterial
  const mat = new Material({
    vertexColors: true,
    roughness: Math.max(0.07, r),
    metalness: m,
    side: T.DoubleSide,
  })
  if (e && hue) {
    mat.emissive.setRGB(...hue)
    mat.emissiveIntensity = 0
  } else if (tag === 'window') {
    mat.transparent = true
    mat.depthWrite = false
    mat.opacity = 0.26
    mat.metalness = 0.09
    mat.envMapIntensity = 1.15
  } else if (tag === 'paint') {
    mat.map = await map('paint')
    mat.normalMap = await map('paving-n')
    mat.normalScale.setScalar(0.16)
  } else if (tag === 'water') {
    mat.normalMap = await map('road-n')
    mat.normalScale.setScalar(0.027)
  } else if (tag !== 'plain' && tag !== 'pane') {
    mat.map = await map(tag)
    mat.color.setScalar(1 / (luminance[tag] ?? 1))
    mat.normalMap = await map(tag + '-n')
    mat.normalScale.setScalar(0.32)
    if (['road', 'flags', 'paving'].includes(tag)) {
      mat.roughnessMap = await map(tag + '-r')
      mat.normalScale.setScalar(0.21)
    }
  }
  if (ground) {
    mat.userData.weatherSurface = true
    if (ground) (mat as T.MeshStandardNodeMaterial).normalNode = field.waves.normal(tag === 'water')
  }
  surfaces.set(id, mat)
  return mat
}

// The original file is Z-up, in metres. Rebase the square before tracing rays.
export const origin = [-14, 320, 87] as const
type Extension = (city: T.Group, signs: Practical[], texture: typeof map, fabric: T.Texture) => Promise<void>
type Retail = (city: T.Group, signs: Practical[]) => Display
export async function buildScene(
  scene: T.Scene,
  field: RainField,
  atmosphere: Atmosphere,
  extend?: Extension,
  retail?: Retail,
) {
  scene.environment = scene.background = await environment('sky')
  const surfaces: Materials = new Map()
  const signs: Practical[] = []

  const city = new T.Group()
  city.rotation.x = -Math.PI / 2
  city.position.set(-origin[0], -origin[2], origin[1])
  scene.add(city)
  const lamps = outlets(city)
  const rooms = roomRecesses(city, signs, retail?.(city, signs))
  // Survey geometry never changes after this. A browser can drop its CPU copy once uploaded.
  const statics: T.BufferGeometry[] = []

  // Each material group stores positions, normals, linear vertex colors and UVs, in that order.
  // A device without room for them gets its lamps and windows as they are and the rest in cells (light.ts).
  const light = street.light ? ((await read('light.json')) as LightScene) : undefined
  const parts = light ? [{ name: 'light-glass.bin' as const, groups: light.glass }] : parseBlocks(await read('city.json'))
  for (const part of parts) {
    const data = await read(part.name)
    let offset = 0
    for (const [count, tag, r, m, e, hue] of part.groups) {
      if (tag.startsWith('walker-')) {
        offset += 4 * count * 11
        continue
      }
      const g = new T.BufferGeometry()
      for (const [key, width] of [
        ['position', 3],
        ['normal', 3],
        ['color', 3],
        ['uv', 2],
      ] as const) {
        g.setAttribute(key, new T.BufferAttribute(new Float32Array(data, offset, count * width), width))
        offset += 4 * count * width
      }

      if (extend && (tag === 'flags' || (tag === 'plain' && r === 0.4 && m === 0))) cutClose(g)
      if (tag === 'plain' && Math.abs(m - 2 / 3) < 1e-4) removeParasols(g)
      if (tag === 'stone')
        smoothStone(g.getAttribute('position').array as Float32Array, g.getAttribute('normal').array as Float32Array)
      const material = await surface(surfaces, field, tag, r, m, e, hue)
      // Lamp glass splits into sections that share these attributes, even when no mesh remains.
      statics.push(g)
      if (retail && tag === 'window') {
        // A clear thin sheet has no diffuse lobe. Use a nearly lossless
        // reflected colour, then blend the two air/glass interfaces.
        material.vertexColors = false
        material.metalness = 1
        material.color.set(0xf4f8ff)
        material.opacity = 0.091
        material.roughness = 0.085
        material.envMapIntensity = 1
      }
      if (tag === 'lamp') {
        const lamp = material as T.MeshStandardMaterial
        if (!splitFixtures(city, g, lamp, lamps)) continue
        if (!signs.some((item) => item.material === lamp))
          signs.push({ material: lamp, intensity: e * 1.4, start: 0.08 + (signs.length % 6) * 0.09 })
      }
      if (tag === 'window') rooms.add(g)
      const mesh = new T.Mesh(g, material)
      mesh.castShadow = true
      mesh.receiveShadow = !mesh.material.transparent
      city.add(mesh)
    }
    if (offset !== data.byteLength) throw Error('bad ' + part.name)
  }
  const still = light && (street.baked || street.known) ? await stillStreet(city, (tag, r, m, e, hue) => surface(surfaces, field, tag, r, m, e, hue)) : undefined
  const cells = light && !still ? await lightCells(city, light, ([tag, r, m, e, hue]) => surface(surfaces, field, tag, r, m, e, hue)) : undefined
  if (lamps.some((l) => !l.glass.length)) throw Error('Missing luminous glass in the survey')
  const fabric = rooms.finish()
  await extend?.(city, signs, map, fabric)
  const paving = await surface(surfaces, field, 'paving', 0.4, 0.02, 0)
  const sky = installSky(scene, lamps, signs, atmosphere)
  const stone = [...surfaces].flatMap(([key, mat]) => {
    const tag = key.split('/')[0]!
    if (!['road', 'paving', 'flags', 'water', 'stone', 'kirk'].includes(tag)) return []
    return [{ tag, mat, color: mat.color.clone(), roughness: mat.roughness, normal: mat.normalScale.x }]
  })
  const ambient = new T.Color()
  function update(state: Moment) {
    sky(state)
    ambient.copy(scene.userData.threeRTEnvironmentTint as T.Color).multiplyScalar(scene.environmentIntensity)
    for (const { tag, mat, color, roughness, normal } of stone) {
      const pool = tag === 'water'
      const wall = tag === 'stone' || tag === 'kirk'
      const film = state.wet
      const mix = T.MathUtils.lerp
      mat.color.copy(color).multiplyScalar(mix(1, wall ? 0.87 : 0.65, film))
      // A water film is dielectric. The mapped roughness and real ripple
      // normals vary the lobe over individual slabs and cobbles.
      mat.roughness = pool
        ? mix(0.49, 0.065, film)
        : wall
          ? roughness * mix(1, 0.83, film)
          : mix(tag === 'flags' ? 0.85 : 0.72, tag === 'road' ? 0.25 : 0.2, film)
      mat.normalScale.setScalar(pool ? mix(0.23, 0.028, film) : normal * mix(1, wall ? 1 : 0.7, film))
      if (pool) mat.metalness = 0
    }
  }
  return { update, city, lamps: lamps.map((l) => l.light), ambient, paving, statics, light: light && { get statics() { return still?.statics ?? cells!.statics }, draws: cells?.draws ?? [], built: still?.built ?? cells!.built, seen: cells?.seen, still, car: light.car, people: light.people, air: light.air } }
}
