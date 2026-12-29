// What the hour and the weather make of the light, in numbers. Every renderer starts from these: daylight.ts gives them
// to three.js, and one without three.js reads them from the state (simulation.ts).
import { clamp, lerp, smoothstep as ramp } from './math.ts'
import { site, solarVector, type Vector } from './site.ts'

/** Linear light. */
export type Colour = { r: number; g: number; b: number }
export type Sky = {
  /** Towards the sun, in the axes of the scene (Y up). */
  sun: Vector
  /** The sun's colour, and its power on a surface that faces it. */
  sunlight: Colour
  power: number
  /** The same over the solid angle of the disc, as one sees it, before `brightness`. */
  disc: number
  /** Factors of the cloud picture: overhead, at the horizon, and around the sun. The sky is these times `brightness`. */
  zenith: Colour
  horizon: Colour
  glare: Colour
  brightness: number
  /** Light from the whole sky on level ground, over pi. */
  ground: Colour
  haze: Colour
  /** Of an exponential squared fog. */
  density: number
}
/** How the eye gets used to the light: ThreeRT's `ExposureOptions`. */
export const metering = { middleGrey: 0.103, minimum: 0.75, maximum: 3.16, brighten: 0.42, dim: 0.16 }
/** And to a part of the picture that is brighter or darker than the whole: `LocalExposureOptions`. */
export const local = { strength: 0.258, shadows: 1.29, highlights: 1.55 }
/** What bright things scatter in the lens: the numbers of three.js's `bloom`. */
export const glow = { strength: 0.021, radius: 0.394, threshold: 3.66 }
type Conditions = { hour: number; rain: number; cover?: number }
export type Place = { latitude: number; declination: number; heading: number }

/** How fast the horizon gives way to the zenith: exp(-falloff * height). */
export const falloff = 6.6
/** How wide the sun looks, in degrees, and how fast the glare around it fades: as this power of the angle's cosine. */
export const sun = { across: 0.5357, glare: 113 }
/** How much of the zenith's colour and of the horizon's there is towards a direction this high. Below the horizon there is
 * more ground, which the survey does not have. */
export const parts = {
  zenith: (y: number) => (1 - Math.exp(-falloff * Math.abs(y))) * (y < 0 ? 0.25 : 1),
  horizon: (y: number) => Math.exp(-falloff * Math.abs(y)) * (y < 0 ? 0.25 : 1),
}
/** The upper half of clouds.bin over a white floor. Its gradient is linear in the zenith's colour and the horizon's,
 * so two integrals hold all of it. */
export const overhead: Colour = { r: 1.5944, g: 1.77263, b: 2.10266 }
export const around: Colour = { r: 0.04818, g: 0.0536, b: 0.06279 }

const colour = (r = 0, g = 0, b = 0): Colour => ({ r, g, b })
const dusk = colour(1, 0.354, 0.135),
  noon = colour(1, 0.929, 0.808)
const lowBlue = colour(0.404, 0.636, 1.163),
  highBlue = colour(0.414, 0.687, 1.133)
const band = colour(2.36, 1.956, 1.643),
  highBand = colour(1.62, 1.864, 2.21)
const cloudy = colour(0.733, 0.792, 0.902)
const evening = colour(0.242, 0.419, 0.932),
  midnight = colour(0.084, 0.17, 0.39)
const gold = colour(2.076, 0.89, 0.354),
  purple = colour(0.932, 0.771, 1.032)
const nightBand = colour(0.458, 0.44, 0.742)

function copy(to: Colour, from: Colour) {
  to.r = from.r
  to.g = from.g
  to.b = from.b
}
function blend(to: Colour, with_: Colour, t: number) {
  to.r += (with_.r - to.r) * t
  to.g += (with_.g - to.g) * t
  to.b += (with_.b - to.b) * t
}
function scale(to: Colour, k: number) {
  to.r *= k
  to.g *= k
  to.b *= k
}

export const clearSky = (): Sky => ({
  sun: { x: 0, y: 1, z: 0 }, sunlight: colour(), power: 0, disc: 0,
  zenith: colour(), horizon: colour(), glare: colour(), brightness: 1, ground: colour(), haze: colour(), density: 0,
})

/** Writes the sky of an hour and a weather into `sky`. */
export function paintSky(sky: Sky, { hour, rain, cover: clouds = rain }: Conditions, place: Place = site) {
  const { zenith, horizon, sunlight, glare, ground, haze } = sky
  const towards = solarVector(place.latitude, place.declination, hour, place.heading)
  sky.sun.x = towards.x
  sky.sun.y = towards.y
  sky.sun.z = towards.z
  const y = towards.y
  const day = ramp(y, 0.044, 0.57),
    rise = ramp(y, -0.004, 0.082)
  const twilight = 1 - ramp(y, -0.079, 0.037),
    dark = 1 - ramp(y, -0.21, -0.043)
  const cover = clamp(clouds, 0, 1)
  const visibility = 1 - 0.995 * ramp(cover, 0, 0.988)
  const transmission = Math.exp(-0.256 * Math.max(0, 1 / Math.max(0.03, y + 0.029) - 1 / 0.612))
  copy(sunlight, dusk)
  blend(sunlight, noon, ramp(y, 0.056, 0.57))
  sky.power = 17.92 * transmission * rise * visibility
  copy(zenith, lowBlue)
  blend(zenith, highBlue, day)
  blend(zenith, evening, twilight)
  blend(zenith, midnight, dark)
  blend(zenith, cloudy, cover * 0.857 * (1 - twilight))
  copy(horizon, band)
  blend(horizon, highBand, day)
  blend(horizon, gold, 1 - ramp(y, 0, 0.209))
  blend(horizon, purple, twilight)
  blend(horizon, nightBand, dark)
  // Under a closed cover the horizon is as grey as the zenith, and brighter.
  copy(haze, zenith)
  scale(haze, 1.455)
  blend(horizon, haze, cover * 0.775)
  copy(glare, sunlight)
  scale(glare, lerp(14.1, 5.56, day) * rise * visibility)
  sky.brightness = lerp(lerp(0.617, 0.824, day), 0.34, twilight) * (1 - 0.49 * dark) * (1 - 0.344 * cover)
  sky.disc = (3816 * transmission * rise * visibility ** 2) / sky.brightness
  sky.density = lerp(0.00248, 0.00184, day) + 0.00143 * twilight + 0.0023 * cover + 0.0047 * rain
  copy(haze, horizon)
  blend(haze, zenith, 0.762)
  scale(haze, sky.brightness * 0.672)
  ground.r = sky.brightness * (zenith.r * overhead.r + horizon.r * around.r)
  ground.g = sky.brightness * (zenith.g * overhead.g + horizon.g * around.g)
  ground.b = sky.brightness * (zenith.b * overhead.b + horizon.b * around.b)
  return sky
}
