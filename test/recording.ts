// A recorded visit to everything the walk can do, by what is asked for and not by the keys of some device: the guided walk,
// all weathers and lamps, all stops, running, turning, the clock forward and back, a pause and a stall. simulation.test.ts
// plays it, and so can any engine the walk is brought to (console/state/replay.ts of ThreeRT). Its ground is made here: a
// street that climbs, with kerbs and some pillars to walk into.
import { idle, type Action, type Input } from '../walk/actions.ts'
import { duration } from '../walk/forecast.ts'
import { simulate, type Ground } from '../walk/simulation.ts'
import { roadCentre } from '../walk/traffic.ts'

const pillars = [[-10, 304.6], [6, 319.4], [24, 303.9], [-38, 313.2]] as const
export const ground: Ground = {
  elevation: (x, y) => 86.79 + 0.024 * (x + 11.8) + 0.045 * (y - 308) + (Math.abs(y - roadCentre(x)) > 3.9 ? 0.11 : 0),
  inside: (x, y, r) => x - r > -130 && x + r < 140 && y - r > 290 && y + r < 345 && pillars.every(([a, b]) => Math.hypot(x - a, y - b) > 0.6 + r),
}

/** So many frames of so many seconds, with this held, and that asked for at the first of them. */
type Part = { frames: number; dt: number; held: (n: number) => Partial<Input>; asked: [Action, number][] }
const parts: Part[] = []
const add = (frames: number, held: Part['held'] = () => ({}), asked: [Action, number][] = [], dt = 1 / 30) => { parts.push({ frames, dt, held, asked }) }
const single: Action[] = ['weather', 'night', 'lights', 'car', 'recentre', 'distance', 'headlights', 'next', 'pause', 'porch', 'pause', 'dusk', 'previous', 'arcade', 'run', 'earlier', 'streetlights']
add(1)
add(Math.ceil(30 * duration) + 60, undefined, [['tour', 0]])
single.forEach((action, i) => add(50, (n) => ({
  move: { x: Math.sin(i) * 0.6, y: -Math.cos(i) * 0.8 }, look: { x: 0.3 * Math.sin(n / 9), y: 0.1 * Math.cos(n / 7) }, run: i % 2 > 0,
}), [[action, 0]], i % 3 ? 1 / 30 : 1 / 60))
for (let stop = 0; stop < 9; stop++) {
  add(40, () => ({ move: { x: 0, y: -1 }, zoom: (stop % 3) - 1, turn: { x: 0.2, y: 0 } }), [['stop', stop], ['mood', stop % 6]], 1 / 24)
  add(12, () => ({ hour: stop % 2 ? 1 : -1 }), [], 1 / 24)
}
// A pause of the machine, a tour in rain that somebody ends, and the scripted sky.
add(1, undefined, [], 0.6)
add(240, undefined, [['weather', 0], ['tour', 0]])
add(60, () => ({ look: { x: 0.8, y: 0 } }))
add(300, () => ({ move: { x: 0.1, y: -0.9 } }), [['film', 0]])
export const frames = parts.reduce((sum, part) => sum + part.frames, 0)

export type Visit = ReturnType<typeof visit>
export function visit() {
  const walk = simulate(ground)
  let part = 0, n = 0
  /** Plays a frame. False after the last one. */
  function step() {
    const { frames, dt, held, asked } = parts[part]!
    if (n === 0) for (const [action, which] of asked) walk.press(action, which)
    const cut = walk.advance(dt, { ...idle(), ...held(n) })
    if (++n === frames) {
      n = 0
      part++
    }
    return { more: part < parts.length, cut }
  }
  return { state: walk.state, step }
}
const here = visit()
export default here.state
export const step = (_frame: number) => here.step().more
