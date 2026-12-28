// The walk for a renderer that has the street from the prepared file (tools/prepare.ts) and knows nothing of three.js: what
// its pictures show, and what the buttons of a pad ask for. look.ts says what the street looks like there.
import { BUTTONS, NOWHERE, type Colour, type Picture, type Play } from '@threert/three/play'
import { idle, type Action } from './actions.ts'
import { shortcuts } from './controls.ts'
import { fixtures, lampColour, lanternColour, lanternPower } from './lamps.ts'
import { simulate } from './simulation.ts'
import { origin } from './site.ts'
import { around, falloff, overhead } from './sky.ts'

/** The groups of lamps that tools/prepare.ts has, in the order in which their light is told. */
export const circuits = ['lanterns', 'arcade', 'street'] as const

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
const lanterns = [linear(lanternColour.warm), linear(lanternColour.cool)]
/** What each circuit is worth when all of it is on. */
export const worth = () => ({ lanterns: together(lanterns, () => 1, none()), arcade: first!, street: together(others, () => 1, none()) })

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

const pad = { a: 'south', b: 'east', x: 'west', y: 'north', l1: 'l1', r1: 'r1', l2: 'l2', r3: 'r3', start: 'start', select: 'select' } as const
const asked = (Object.keys(pad) as (keyof typeof pad)[]).map((name) => ({ bit: 1 << BUTTONS[pad[name]], action: shortcuts[name] as Action }))
const white: Colour = { r: 1, g: 1, b: 1 }

const shown: Play = ({ inside, floor }) => {
  const [east, north, high] = origin
  const walk = simulate({
    inside: (x, y, r) => inside(x - east, north - y, r),
    elevation: (x, y) => { const h = floor(x - east, north - y); return h === NOWHERE ? 0 : h + high },
  })
  const { state } = walk, input = idle()
  const light = { exposure: 1.065, towards: { x: 0, y: 1, z: 0 }, sun: none(), sky: [none(), none()], lamps: [none(), none(), none()], haze: none(), reach: 1, wetness: 0, rain: 0 }
  const picture: Picture = { eye: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, fov: 49, at: 0, light, shown: [] }
  function show() {
    const { camera, sky, weather } = state
    picture.eye.x = camera.x - east
    picture.eye.y = camera.eye - high
    picture.eye.z = north - camera.y
    picture.yaw = -camera.yaw
    picture.pitch = camera.pitch
    picture.fov = camera.fov
    picture.at = weather.hour
    light.towards = sky.sun
    tinted(light.sun, sky.sunlight, white, sky.power / Math.PI)
    tinted(light.sky[0]!, sky.zenith, clouds.zenith, sky.brightness)
    tinted(light.sky[1]!, sky.horizon, clouds.horizon, sky.brightness)
    together(lanterns, () => lanternPower(weather.street), light.lamps[0]!)
    tinted(light.lamps[1]!, first!, white, state.lamps[0]!)
    together(others, (i) => state.lamps[i + 1]!, light.lamps[2]!)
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
      input.move = move
      input.look = look
      input.zoom = Number((held & (1 << BUTTONS.down)) !== 0) - Number((held & (1 << BUTTONS.up)) !== 0)
      input.run = (held & (1 << BUTTONS.r2)) !== 0
      walk.advance(seconds, input)
      show()
    },
  }
}
export default shown
