// What this walk can do with less of (quality.json), from what it gives up first to what it gives up last. The file
// says it for every device alike, the fastest and the slowest: ThreeRT measures which stage of a frame is
// too slow and chooses the level (docs/STATS.md there). Here is how a level is applied where three.js draws the walk.
import plan from './quality.json' with { type: 'json' }

export type Hands = Record<string, (level: number) => void>
type Axis = { name: string; relieves: string[]; steps: string[]; rank?: number[]; needs?: number[]; watts?: number[]; level?: number }
type Declared = { readonly level: Readonly<Record<string, number>>; readonly target: number }
type Runtime = { quality?: { declare?(plan: { rates?: number[]; rateRank?: number[]; axes: Axis[] }, hands: Hands): Declared } }

const axes: Axis[] = plan.axes
const quality = () => (globalThis as { ThreeRT?: Runtime }).ThreeRT?.quality
let loaded: Readonly<Record<string, number>> = {}

/** Whether a finger is the main pointer here. */
export const touch = () => matchMedia('(pointer: coarse)').matches
/** The bytes a page may plan with where no controller measures them. A browser says little: its main pointer, and some
 * have `deviceMemory` in GB. Systems for the hand end a page at 2 GB whatever the device has, so there it is half of
 * that at most. The rule is that of ThreeRT's `estimate` (packages/three/src/start.ts there). */
export function budget(hand = touch(), memory = (navigator as { deviceMemory?: number }).deviceMemory ?? (hand ? 4 : 8)) {
  return (hand ? Math.min(1, memory / 4) : memory / 2) * 2 ** 30
}

/** Before anything is loaded: what this device has room for. ThreeRT's controller knows; without it `bytes` says, and
 * without that everything is as authored. A package can come without the light street (npm run walk:light): then there
 * is no choice of streets. */
export async function room(light: () => Promise<unknown>, bytes = Infinity) {
  const controller = quality()
  const whole = (controller?.declare || bytes < Infinity) && await light().then(() => true, () => false)
  const choices = axes.filter((axis) => axis.needs && (whole || axis.name !== 'street'))
  loaded = controller?.declare
    ? controller.declare({ axes: choices }, {}).level
    : Object.fromEntries(choices.map(({ name, needs }) => [name, needs!.findIndex((n) => n <= bytes)]))
  return { street: loaded.street ?? 0, textures: loaded.textures ?? 0 }
}

/** Once the walk can be drawn, and again when ray tracing is switched: only axes with a hand can be moved. Whoever switches
 * rays on wants to see what they do. So a device that cannot trace the whole picture sixty times a second does it thirty
 * times, before anything is taken out of the picture; without rays the street is played more smoothly first. */
export function adapt(hands: Hands, level: Readonly<Record<string, number>> = {}, traced = false) {
  const now = { ...level, ...loaded }, ranks: Partial<Record<string, number[]>> = traced ? plan.traced.ranks : {}
  return quality()?.declare?.(
    { rates: plan.rates, rateRank: (traced ? plan.traced : plan).rateRank, axes: axes.map(({ rank, ...axis }) => ({ ...axis, ...(rank && { rank: ranks[axis.name] ?? rank }), ...(now[axis.name] !== undefined && { level: now[axis.name]! }) })) },
    hands,
  )
}
