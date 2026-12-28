// What the street looks like to a renderer that has it from the prepared file (tools/prepare.ts), said once for all of them:
// its sky, its lamps, its maps and where water stands. ThreeRT's console/still/app/declare.ts asks for it, and shown.ts says
// what all of that is worth in each picture.
import { Color, type Vector3 } from 'three/webgpu'
import { circuits, worth } from './shown.ts'
import { parts } from './sky.ts'
import { luminance } from './stones.ts'

const full = worth()

export default {
  sky: { zenith: ({ y }: Vector3) => parts.zenith(y), horizon: ({ y }: Vector3) => parts.horizon(y) },
  lamps: Object.fromEntries(circuits.map((name) => [name, new Color(full[name].r, full[name].g, full[name].b)])),
  squared: true,
  rains: true,
  map(surface: string, look: { map?: string }) {
    const name = look.map ?? surface.split('/')[0]!
    return name in luminance || name === 'fronts' ? { file: `scene/${name}.jpg`, scale: look.map ? 1 : 1 / luminance[name]! } : undefined
  },
  wets: (surface: string) => Number(/^(road|paving|flags|water)\/|setts|flags|road/.test(surface)),
  play: 'shown.ts',
}
