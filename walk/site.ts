// Where the street is, and the sun over it.
import { smoothstep } from './math.ts'

export type Vector = { x: number; y: number; z: number }

// The survey is Z-up, in metres. The scene is Y-up around this point of the square.
export const origin = [-14, 320, 87] as const
// The survey frame runs 14.65° south of true west. Early autumn.
export const site = { latitude: 55.95, declination: 2.65, heading: 14.65 }

const rad = Math.PI / 180
/** Towards the sun in the axes of the scene, at apparent solar time. `heading` turns the frame from true west. */
export function solarVector(latitude: number, declination: number, hour: number, heading = 0): Vector {
  const a = (hour - 12) * 15 * rad,
    p = latitude * rad,
    d = declination * rad
  const meridian = Math.cos(a) * Math.cos(d)
  const west = Math.sin(a) * Math.cos(d)
  const north = Math.cos(p) * Math.sin(d) - Math.sin(p) * meridian
  const c = Math.cos(heading * rad),
    s = Math.sin(heading * rad)
  const x = c * west - s * north,
    y = Math.sin(p) * Math.sin(d) + Math.cos(p) * meridian,
    z = s * west + c * north
  const k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
  return { x: x * k, y: y * k, z: z * k }
}
export function altitude(hour: number) {
  return solarVector(site.latitude, site.declination, hour).y
}
export function streetPower(hour: number) {
  return 1 - smoothstep(altitude(hour), -0.102, 0.022)
}
