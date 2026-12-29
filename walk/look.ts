// What the street looks like to a renderer that has it from the prepared file (tools/prepare.ts), said once for all of them:
// its sky, its lamps, its maps and where water stands. ThreeRT's console/still/app/declare.ts asks for it, and shown.ts says
// what all of that is worth in each picture.
import { readFileSync } from 'node:fs'
import { Color, DataTexture, HalfFloatType, RGBAFormat, type Vector3 } from 'three/webgpu'
import quality from './quality.json' with { type: 'json' }
import { cast, circuits, worth } from './shown.ts'
import { glow, local, metering, parts, sun } from './sky.ts'
import { built, depth, luminance } from './stones.ts'
import { gamepad, moreGamepad, title } from './words.ts'

const full = worth()

export default {
  sky: { zenith: ({ y }: Vector3) => parts.zenith(y), horizon: ({ y }: Vector3) => parts.horizon(y) },
  lamps: Object.fromEntries(circuits.map((name) => [name, new Color(full[name]!.r, full[name]!.g, full[name]!.b)])),
  // As scene.ts has them.
  clouds: () => new DataTexture(Uint16Array.from(new Uint16Array(readFileSync(new URL('scene/sky.bin', import.meta.url)).buffer)), 2048, 1024, RGBAFormat, HalfFloatType),
  sun,
  // As the browser's eye (picture.ts).
  adapts: { ...metering, local },
  glows: glow,
  squared: true,
  rains: true,
  // The curtains are painted by the walk itself (rooms.ts).
  map: (surface: string, { map }: { map?: string }) =>
    map
      ? {
          file: `scene/${map}.${map === 'fabric' ? 'png' : 'jpg'}`,
          ...(map in luminance && { relief: { file: `scene/${map}-n.jpg`, depth: (surface.startsWith('built ') && built[map]) || depth(map) } }),
        }
      : undefined,
  wets: (surface: string) => Number(/^(road|paving|flags|water)\/|setts|flags|road/.test(surface)),
  water: (surface: string) => surface.startsWith('water/'),
  play: 'shown.ts',
  hud: 'hud.tsx',
  cast,
  quality,
  words: { title, under: 'After the rain', controls: gamepad, more: moreGamepad },
}
