// The walk for a renderer that has the street from the prepared file (tools/prepare.ts) and knows nothing of three.js: what
// its pictures show, and what the buttons of a pad ask for. look.ts says what the street looks like there.
import { BUTTONS, NOWHERE, still, type Colour, type Picture, type Play, type Shown } from '@threert/three/play'
import { idle, type Action } from './actions.ts'
import { shortcuts } from './controls.ts'
import { crowds, stays, type Person } from './crowd.ts'
import { cast as people } from './footpath.ts'
import { fixtures, lampColour, lanternColour, lanternPower } from './lamps.ts'
import { stops } from './play.ts'
import { runWeight, walkingSpeed, type Player } from './locomotion.ts'
import { lerp, smoothstep } from './math.ts'
import { session } from './session.ts'
import { simulate, type State } from './simulation.ts'
import { origin } from './site.ts'
import { around, falloff, overhead } from './sky.ts'
import { pearlWhite, ultraRed, wheelRadius, type Vehicle, type VehiclePose } from './vehicle-spec.ts'

/** What moves, as tools/bodies.ts calls it. */
export const bodies = {
  player: 'player',
  car: ({ registration }: Pick<Vehicle, 'registration'>) => `car ${registration}`,
  /** The lamps in the rear of one, which are brighter when it brakes. */
  rear: ({ registration }: Pick<Vehicle, 'registration'>) => `rear ${registration}`,
  wheels: ['wheel left', 'wheel right'],
  umbrella: (shade: number) => `umbrella ${shade.toString(16).padStart(6, '0')}`,
} as const
/** How the figures move, and in how many poses. */
export const clips = {
  player: { idle: 8, walk: 24, run: 20 },
  walker: { walk: 16 },
  /** With an umbrella over them, or on the arm. */
  covered: { walk: 16, under: 16 },
}
/** Seconds in which somebody who stands breathes and sways once (humanoid.ts): a little more than one and a little less than
 * the other. */
export const breath = (2 * Math.PI) / 1.13
const cars = [ultraRed, pearlWhite]
/** Every body there is. The pictures count them in this order. */
export const cast: string[] = [
  bodies.player, ...new Set(people.map(({ model }) => model)), ...new Set(people.flatMap(({ canopy }) => (canopy === undefined ? [] : [bodies.umbrella(canopy)]))),
  ...cars.map(bodies.car), ...bodies.wheels,
]
/** The groups of lamps that tools/prepare.ts and tools/bodies.ts have, in the order in which their light is told. */
export const circuits = ['lanterns', 'arcade', 'street', 'beams', ...cars.map(bodies.rear)]

/** A colour of the display as linear light. */
export function linear(hex: number): Colour {
  const one = (byte: number) => { const v = (byte & 255) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  return { r: one(hex >> 16), g: one(hex >> 8), b: one(hex) }
}
/** What the lamps of a circuit are like together, each with so much of its power. */
function together(colours: Colour[], power: (i: number) => number, to: Colour) {
  to.r = to.g = to.b = 0
  for (let i = 0; i < colours.length; i++) {
    const c = colours[i]!, p = power(i) / colours.length
    to.r += c.r * p
    to.g += c.g * p
    to.b += c.b * p
  }
  return to
}
const none = (): Colour => ({ r: 0, g: 0, b: 0 })
const [first, ...others] = fixtures.map(({ bank }) => linear(lampColour(bank)))
const lanterns = [linear(lanternColour.warm), linear(lanternColour.cool)], beams = linear(0xe1efff), rear = linear(0xff0701)
/** What each circuit is worth when all of it is on: the lamps of cars light nothing but themselves. */
export const worth = (): Record<string, Colour> => ({
  lanterns: together(lanterns, () => 1, none()), arcade: first!, street: together(others, () => 1, none()),
  beams, ...Object.fromEntries(cars.map((car) => [bodies.rear(car), rear])),
})

// The clouds on average, from what they give the ground: of an even sky the band along the horizon gives this much.
const low = (2 / falloff ** 2) * (1 - Math.exp(-falloff) * (1 + falloff))
const clouds = {
  zenith: { r: overhead.r / (1 - low), g: overhead.g / (1 - low), b: overhead.b / (1 - low) },
  horizon: { r: around.r / low, g: around.g / low, b: around.b / low },
}
function tinted(to: Colour, colour: Colour, by: Colour, k: number) {
  to.r = colour.r * by.r * k
  to.g = colour.g * by.g * k
  to.b = colour.b * by.b * k
}

/** The player: standing, on the way from that to a walk, or from a walk to a run. */
function stroll(it: Shown, { speed, cycle, seconds }: Player) {
  const walks = smoothstep(speed, 0, walkingSpeed * 0.7)
  it.clip = walks < 1 ? 0 : 1
  it.phase = walks < 1 ? seconds / breath : cycle
  it.into = walks < 1 ? 1 : 2
  it.then = cycle
  it.share = walks < 1 ? walks : runWeight(speed)
}
/** Somebody with an umbrella in the hand, as walkers.ts has them: `up` is how far. */
function shelter(it: Shown, cover: Shown, open: number) {
  const up = smoothstep(open, 0, 1), arm = smoothstep(up, 0, 0.515)
  it.share = lerp(0.22, 1, smoothstep(up, 0, 0.52))
  cover.phase = smoothstep(up, 0.49, 1)
  // Where its shaft points: to the left, up and ahead.
  const x = lerp(-0.23, 0.24, arm), y = lerp(2.537, -0.31, arm), left = -Math.sin(x), over = Math.cos(y) * Math.cos(x), ahead = Math.sin(y) * Math.cos(x)
  cover.yaw = Math.atan2(-ahead, -left)
  cover.pitch = Math.acos(over)
}
const two = (n: number) => (n < 10 ? '0' : '') + n
/** What there is to say of the street now, in plain letters. */
function says({ weather, tour, stop, paused }: State) {
  const minutes = Math.floor(weather.hour * 60 + 0.5), sky = weather.rain > 0.08 ? 'a shower' : weather.wet > 0.2 ? 'after the rain' : weather.cover > 0.6 ? 'overcast' : 'clear'
  return `${two(Math.floor(minutes / 60) % 24)}:${two(minutes % 60)}, ${sky}${paused ? ', time stands still' : ''}   ${tour >= 0 ? 'Guided walk' : stops[stop]!.name.replace('\u2019', "'")}`
}
/** The wheels of a car stand on it: they turn about one centre, and one further out rolls further. */
const corners = [ultraRed.front, ultraRed.rear].flatMap(({ x, track }) => [1, -1].map((left) => ({ ahead: x, left: (left * track) / 2, arm: x > 0 ? x - ultraRed.rear.x : 0 })))
function roll(wheel: Shown, { ahead, left, arm }: { ahead: number; left: number; arm: number }, { distance, turn, curvature }: VehiclePose) {
  wheel.x = left
  wheel.y = wheelRadius
  wheel.z = ahead
  wheel.yaw = Math.PI / 2 - (arm > 0 ? Math.atan2(arm * curvature, 1 - left * curvature) : 0)
  wheel.pitch = -((distance - left * turn) / wheelRadius) % (2 * Math.PI)
}

const pad = { a: 'south', b: 'east', x: 'west', y: 'north', l1: 'l1', r1: 'r1', l2: 'l2', r3: 'r3', left: 'left', right: 'right', start: 'start', select: 'select' } as const
const asked = (Object.keys(pad) as (keyof typeof pad)[]).map((name) => ({ bit: 1 << BUTTONS[pad[name]], action: shortcuts[name] as Action }))
const white: Colour = { r: 1, g: 1, b: 1 }

const shown: Play = ({ inside, floor, leave }) => {
  const [east, north, high] = origin
  const walk = simulate({
    inside: (x, y, r) => inside(x - east, north - y, r),
    elevation: (x, y) => { const h = floor(x - east, north - y); return h === NOWHERE ? 0 : h + high },
  })
  const { state } = walk, input = idle()
  // For a device whose HUD is hud.tsx.
  session.walk = walk.game
  if (leave) session.leave = leave
  const light = { exposure: 1.065, towards: { x: 0, y: 1, z: 0 }, sun: none(), glare: none(), disc: none(), sky: [none(), none()], lamps: circuits.map(none), haze: none(), reach: 1, wetness: 0, rain: 0 }
  // The player, everybody else and what they carry, then the cars with their wheels.
  const list: Shown[] = [still(0)], player = list[0]!
  /** Of each of the people: where they are in the list. */
  const walkers = people.map(({ model, canopy }) => {
    const at = list.push(still(cast.indexOf(model))) - 1
    if (canopy !== undefined) {
      const cover = still(cast.indexOf(bodies.umbrella(canopy)))
      cover.on = at
      cover.joint = 0
      cover.y = -0.055
      list.push(cover)
      list[at]!.into = 1
    }
    return at
  })
  const vehicles = cars.map((car) => {
    const at = list.push(still(cast.indexOf(bodies.car(car)))) - 1
    for (const { left } of corners) {
      const wheel = still(cast.indexOf(bodies.wheels[left > 0 ? 0 : 1]))
      wheel.on = at
      list.push(wheel)
    }
    return at
  })
  /** From a place of the survey, and the way that something faces there. */
  function put(it: Shown, x: number, y: number, z: number, yaw: number) {
    it.x = x - east
    it.y = z - high
    it.z = north - y
    it.yaw = -yaw
  }
  const picture: Picture = { eye: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, fov: 49, at: 0, light, shown: list, says: '' }
  let reach = Infinity
  function walking(who: Person, i: number) {
    const at = walkers[i]!, it = list[at]!, covered = people[i]!.canopy !== undefined
    put(it, who.x, who.y, who.z, who.yaw)
    it.phase = who.cycle
    it.then = who.cycle
    it.hidden = !stays(Math.hypot(who.x - state.player.x, who.y - state.player.y), reach, !it.hidden)
    if (covered) {
      list[at + 1]!.hidden = it.hidden
      shelter(it, list[at + 1]!, who.open)
    }
  }
  function driving(car: VehiclePose, i: number) {
    const at = vehicles[i]!, it = list[at]!
    put(it, car.x, car.y, car.z, car.yaw)
    it.pitch = -car.pitch
    it.roll = car.roll
    for (let k = 0; k < corners.length; k++) roll(list[at + 1 + k]!, corners[k]!, car)
  }
  function show() {
    const { camera, sky, weather } = state
    put(player, state.player.x, state.player.y, state.player.z, state.player.yaw)
    stroll(player, state.player)
    for (let i = 0; i < walkers.length; i++) walking(state.people[i]!, i)
    for (let i = 0; i < vehicles.length; i++) driving(state.cars[i]!, i)
    picture.eye.x = camera.x - east
    picture.eye.y = camera.eye - high
    picture.eye.z = north - camera.y
    picture.yaw = -camera.yaw
    picture.pitch = camera.pitch
    picture.fov = camera.fov
    picture.at = weather.hour
    picture.says = says(state)
    light.towards = sky.sun
    tinted(light.sun, sky.sunlight, white, sky.power / Math.PI)
    tinted(light.sky[0]!, sky.zenith, clouds.zenith, sky.brightness)
    tinted(light.sky[1]!, sky.horizon, clouds.horizon, sky.brightness)
    together(lanterns, () => lanternPower(weather.street), light.lamps[0]!)
    tinted(light.lamps[1]!, first!, white, state.lamps[0]!)
    together(others, (i) => state.lamps[i + 1]!, light.lamps[2]!)
    const lit = weather.headlights ? 1 : 0
    tinted(light.lamps[3]!, beams, white, lit)
    // As vehicle.ts has the lamps in the rear, on average.
    for (let i = 0; i < cars.length; i++) tinted(light.lamps[4 + i]!, rear, white, state.cars[i]!.braking ? 1 : 0.4 * lit)
    tinted(light.glare, sky.glare, clouds.zenith, sky.brightness)
    tinted(light.disc, sky.sunlight, white, sky.disc * sky.brightness)
    light.haze = sky.haze
    light.reach = 1 / sky.density
    light.wetness = weather.wet
    light.rain = weather.rain
  }
  show()
  return {
    picture,
    advance(seconds, { move, look, held, pressed }) {
      for (const { bit, action } of asked) if (pressed & bit) walk.press(action)
      // The thumbs on that HUD are as good as a pad's sticks.
      input.move = move.x || move.y ? move : session.move
      input.look = look.x || look.y ? look : session.look
      input.zoom = Number((held & (1 << BUTTONS.down)) !== 0) - Number((held & (1 << BUTTONS.up)) !== 0)
      input.run = (held & (1 << BUTTONS.r2)) !== 0
      walk.advance(seconds, input)
      show()
    },
    hands: { crowd(level) { reach = crowds[level]!.reach } },
  }
}
export default shown
