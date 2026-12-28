// What the street looks like to a renderer that has it from the prepared file (tools/prepare.ts), said once for all of them:
// its sky, its lamps, its maps and where water stands. ThreeRT's console/still/app/declare.ts asks for it, and shown.ts says
// what all of that is worth in each picture.
import { Color, type Vector3 } from 'three/webgpu'
import { cast, circuits, worth } from './shown.ts'
import { metering, parts } from './sky.ts'

const full = worth()

export default {
  sky: { zenith: ({ y }: Vector3) => parts.zenith(y), horizon: ({ y }: Vector3) => parts.horizon(y) },
  lamps: Object.fromEntries(circuits.map((name) => [name, new Color(full[name]!.r, full[name]!.g, full[name]!.b)])),
  // As the browser's eye (picture.ts).
  adapts: metering,
  squared: true,
  rains: true,
  // The curtains are painted by the walk itself (rooms.ts).
  map: (_: string, { map }: { map?: string }) => (map ? { file: `scene/${map}.${map === 'fabric' ? 'png' : 'jpg'}` } : undefined),
  wets: (surface: string) => Number(/^(road|paving|flags|water)\/|setts|flags|road/.test(surface)),
  play: 'shown.ts',
  cast,
}
