// What this walk can do with less of (quality.json), from what it gives up first to what it gives up last. The file
// says it for every device alike, a ray traced desktop or a Raspberry Pi: ThreeRT measures which stage of a frame is
// too slow and chooses the level (docs/STATS.md there). Here is how a level is applied where three.js draws the walk.
import plan from './quality.json' with { type: 'json' }

export type Hands = Record<string, (level: number) => void>
type Axis = { name: string; relieves: string[]; steps: string[]; rank?: number[]; needs?: number[]; level?: number }
type Declared = { readonly level: Readonly<Record<string, number>>; readonly target: number }
type Runtime = { quality?: { declare?(plan: { rates?: number[]; rateRank?: number[]; axes: Axis[] }, hands: Hands): Declared } }

const axes: Axis[] = plan.axes
const quality = () => (globalThis as { ThreeRT?: Runtime }).ThreeRT?.quality
let loaded: Readonly<Record<string, number>> = {}

/** Before anything is loaded: what this device has room for. Without ThreeRT's controller, everything as authored. A
 * package can come without the light street (npm run walk:light): then there is no choice of streets. */
export async function room(light: () => Promise<unknown>) {
  const controller = quality()
  loaded = {}
  if (controller?.declare) {
    const whole = await light().then(() => true, () => false)
    loaded = controller.declare({ axes: axes.filter((axis) => axis.needs && (whole || axis.name !== 'street')) }, {}).level
  }
  return { street: loaded.street ?? 0, textures: loaded.textures ?? 0 }
}

/** Once the walk can be drawn, and again when ray tracing is switched: only axes with a hand can be moved. */
export function adapt(hands: Hands, level: Readonly<Record<string, number>> = {}) {
  const now = { ...level, ...loaded }
  return quality()?.declare?.(
    { rates: plan.rates, rateRank: plan.rateRank, axes: axes.map((axis) => (now[axis.name] === undefined ? axis : { ...axis, level: now[axis.name]! })) },
    hands,
  )
}
