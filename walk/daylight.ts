import * as T from 'three/webgpu'
import { equirectUV, mix, positionWorldDirection, smoothstep, texture, uniform } from 'three/tsl'
import type { Atmosphere } from './arcade.ts'
import { clearSky, falloff, paintSky, sun as disc, type Colour } from './sky.ts'

const set = (to: T.Color, { r, g, b }: Colour) => to.setRGB(r, g, b)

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
      falloff,
      exponent: disc.glare,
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
    const radius = Number(sun.userData.angularDiameter) * T.MathUtils.DEG2RAD * 0.5
    const offset = dir.sub(uniform(sky.direction)).length()
    const inside = smoothstep(radius * 0.84, radius * 1.16, offset).oneMinus()
    scene.backgroundNode = cloud.mul(gradient).add(uniform(sunColour).mul(inside))
    const now = clearSky()
    return (state) => {
      paintSky(now, state, { latitude, declination, heading })
      sky.direction.copy(now.sun)
      sun.position.copy(now.sun).multiplyScalar(140)
      set(sun.color, now.sunlight)
      sun.intensity = now.power
      set(zenith, now.zenith)
      set(sky.horizon, now.horizon)
      set(sky.forward, now.glare)
      scene.environmentIntensity = scene.backgroundIntensity = now.brightness
      sunColour.copy(sun.color).multiplyScalar(now.disc)
      air.density = now.density
      set(air.color, now.haze)
    }
  }
}
