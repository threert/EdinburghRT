import * as T from 'three/webgpu'
import { equirectUV, mix, positionWorldDirection, smoothstep, texture, uniform } from 'three/tsl'
import type { Atmosphere } from './arcade.ts'
const rad = Math.PI / 180

/** Apparent solar time, with the local frame optionally rotated from true west. */
export function solarVector(latitude: number, declination: number, hour: number, v = new T.Vector3(), heading = 0) {
  const a = (hour - 12) * 15 * rad,
    p = latitude * rad,
    d = declination * rad
  const meridian = Math.cos(a) * Math.cos(d)
  const west = Math.sin(a) * Math.cos(d)
  const north = Math.cos(p) * Math.sin(d) - Math.sin(p) * meridian
  const c = Math.cos(heading * rad),
    s = Math.sin(heading * rad)
  return v
    .set(c * west - s * north, Math.sin(p) * Math.sin(d) + Math.cos(p) * meridian, s * west + c * north)
    .normalize()
}

const { smoothstep: ramp, lerp, clamp } = T.MathUtils
// The survey frame runs 14.65° south of true west. Early autumn.
export const site = { latitude: 55.95, declination: 2.65, heading: 14.65 }
export function altitude(hour: number) {
  return solarVector(site.latitude, site.declination, hour).y
}
export function streetPower(hour: number) {
  return 1 - ramp(altitude(hour), -0.102, 0.022)
}

// The same directional radiance and horizon feed the sky, miss rays,
// and first and secondary hits. Only the resolved solar disc is drawn
// separately. The area source already supplies its energy to surfaces.
export function seasons(latitude: number, declination: number, heading = 0): Atmosphere {
  return (scene, sun) => {
    const zenith = new T.Color()
    const sky = {
      direction: new T.Vector3(),
      horizon: new T.Color(),
      forward: new T.Color(),
      falloff: 6.6,
      exponent: 113,
    }
    scene.userData.threeRTEnvironmentTint = zenith
    scene.userData.threeRTEnvironmentGradient = sky
    const air = new T.FogExp2(0x93a1ac, 0.002)
    scene.fog = air
    const sunColour = new T.Color()
    const dir = positionWorldDirection.normalize()
    const mu = dir.dot(uniform(sky.direction)).saturate()
    const horizon = dir.y.abs().mul(-sky.falloff).exp()
    const gradient = mix(uniform(zenith), uniform(sky.horizon), horizon).add(
      uniform(sky.forward).mul(mu.pow(sky.exponent)),
    )
    const cloud = texture(scene.environment!, equirectUV()).rgb
    const radius = Number(sun.userData.angularDiameter) * rad * 0.5
    const offset = dir.sub(uniform(sky.direction)).length()
    const disc = smoothstep(radius * 0.84, radius * 1.16, offset).oneMinus()
    scene.backgroundNode = cloud.mul(gradient).add(uniform(sunColour).mul(disc))
    const dusk = new T.Color(1, 0.354, 0.135),
      noon = new T.Color(1, 0.929, 0.808)
    const lowBlue = new T.Color(0.404, 0.636, 1.163),
      highBlue = new T.Color(0.414, 0.687, 1.133)
    const band = new T.Color(2.36, 1.956, 1.643),
      highBand = new T.Color(1.62, 1.864, 2.21)
    const cloudy = new T.Color(0.733, 0.792, 0.902)
    const evening = new T.Color(0.242, 0.419, 0.932),
      midnight = new T.Color(0.084, 0.17, 0.39)
    const gold = new T.Color(2.076, 0.89, 0.354),
      purple = new T.Color(0.932, 0.771, 1.032)
    const nightBand = new T.Color(0.458, 0.44, 0.742)
    const saturation = new T.Color()
    return (state) => {
      const direction = solarVector(latitude, declination, state.hour, sky.direction, heading)
      const y = direction.y
      const day = ramp(y, 0.044, 0.57),
        rise = ramp(y, -0.004, 0.082)
      const twilight = 1 - ramp(y, -0.079, 0.037),
        dark = 1 - ramp(y, -0.21, -0.043)
      const cover = clamp(state.cover ?? state.rain, 0, 1)
      const visibility = 1 - 0.995 * ramp(cover, 0, 0.988)
      sun.position.copy(direction).multiplyScalar(140)
      const transmission = Math.exp(-0.256 * Math.max(0, 1 / Math.max(0.03, y + 0.029) - 1 / 0.612))
      sun.color.copy(dusk).lerp(noon, ramp(y, 0.056, 0.57))
      sun.intensity = 17.92 * transmission * rise * visibility
      zenith
        .copy(lowBlue)
        .lerp(highBlue, day)
        .lerp(evening, twilight)
        .lerp(midnight, dark)
        .lerp(cloudy, cover * 0.857 * (1 - twilight))
      sky.horizon
        .copy(band)
        .lerp(highBand, day)
        .lerp(gold, 1 - ramp(y, 0, 0.209))
        .lerp(purple, twilight)
        .lerp(nightBand, dark)
      saturation.copy(zenith).multiplyScalar(1.455)
      sky.horizon.lerp(saturation, cover * 0.775)
      sky.forward.copy(sun.color).multiplyScalar(lerp(14.1, 5.56, day) * rise * visibility)
      scene.environmentIntensity = scene.backgroundIntensity =
        lerp(lerp(0.617, 0.824, day), 0.34, twilight) * (1 - 0.49 * dark) * (1 - 0.344 * cover)
      sunColour
        .copy(sun.color)
        .multiplyScalar((3816 * transmission * rise * visibility ** 2) / scene.backgroundIntensity)
      air.density = lerp(0.00248, 0.00184, day) + 0.00143 * twilight + 0.0023 * cover + 0.0047 * state.rain
      air.color
        .copy(sky.horizon)
        .lerp(zenith, 0.762)
        .multiplyScalar(scene.environmentIntensity * 0.672)
    }
  }
}
