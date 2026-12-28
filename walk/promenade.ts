import { clamp, lerp, smoothstep } from './math.ts'
import { duration } from './forecast.ts'

type Waypoint = [time: number, x: number, y: number, east: number, south: number]
const route: Waypoint[] = [
  [0, -43.58, 316.18, 0, 0],
  [1.18, -42.79, 316.173, 1.285, -0.061],
  [3.8, -39.56, 315.365, 1.161, -0.684],
  [6.64, -36.23, 312.61, 0.875, -1.021],
  [9.97, -33.47, 309.125, 0.714, -1.075],
  [12.37, -32.446, 306.258, 0.017, -1.295],
  [14.71, -32.612, 303.344, -0.077, -1.221],
  [16.52, -32.714, 301.941, 0, 0],
  [21.73, -32.714, 301.941, 0, 0],
  [23.16, -32.626, 302.946, 0.095, 1.304],
  [25.75, -32.323, 306.151, 0.302, 1.214],
  [27.88, -30.442, 308.26, 1.389, 0.298],
  [30.89, -26.215, 308.611, 1.377, -0.051],
  [35.5, -19.98, 308.46, 1.322, -0.026],
  [39.53, -14.64, 308.532, 1.247, 0.063],
  [41.89, -12.542, 308.373, 0, 0],
  [45.65, -12.542, 308.373, 0, 0],
  [47.13, -13.487, 308.08, -1.236, -0.264],
  [52.48, -20.23, 307.82, -1.188, -0.009],
  [55.85, -23.488, 307.674, 0, 0],
  [duration, -23.488, 307.674, 0, 0],
]
function interpolate(t: number, a: number, b: number, da: number, db: number, interval: number) {
  return a + (b - a) * t * t * (3 - 2 * t) + interval * t * (1 - t) * ((1 - t) * da - t * db)
}
export function position(t: number) {
  const i = clamp(
    route.findLastIndex((k) => k[0] <= t),
    0,
    route.length - 2,
  )
  const a = route[i]!,
    b = route[i + 1]!,
    span = b[0] - a[0]
  const u = clamp((t - a[0]) / span, 0, 1)
  return { x: interpolate(u, a[1], b[1], a[3], b[3], span), y: interpolate(u, a[2], b[2], a[4], b[4], span) }
}
function tangent(t: number) {
  const u = position(t - 0.045),
    v = position(t + 0.045)
  return Math.atan2(v.y - u.y, v.x - u.x)
}
function rotation(t: number) {
  if (t < 16.5) return tangent(t)
  if (t < 21.74) return lerp(tangent(16.48), tangent(21.75), smoothstep(t, 17.65, 19.77))
  if (t < 41.87) return tangent(t)
  if (t < 45.67) return lerp(tangent(41.84), tangent(45.705), smoothstep(t, 42.32, 44.77))
  return tangent(Math.min(t, 55.82))
}
type Lens = [time: number, angle: number, pitch: number, distance: number, side: number]
const lens: Lens[] = [
  [0, 0.411, 0.213, 4.51, 0.413],
  [1.1, 0.408, 0.196, 4.43, 0.421],
  [3.82, 0.018, -0.107, 3.36, 0.46],
  [6.25, -0.651, -0.107, 3.26, 0.42],
  [9.66, -0.867, -0.124, 3.228, 0.411],
  [12.56, -1.503, -0.096, 2.98, 0.305],
  [15.49, -1.635, -0.094, 2.722, 0.159],
  [17.67, -1.626, -0.024, 2.214, 0.176],
  [19.95, -1.731, -0.014, 1.287, 0.124],
  [21.35, -1.24, -0.019, 1.152, 0.142],
  [23.18, 0.171, -0.064, 1.244, 0.148],
  [24.97, 1.319, -0.061, 2.46, 0.26],
  [26.71, 1.098, -0.104, 2.593, 0.311],
  [29.89, 0.136, -0.112, 3.328, 0.465],
  [32.87, -0.046, -0.097, 3.27, 0.442],
  [36.2, 0.063, -0.093, 3.226, 0.397],
  [39.46, 0.117, -0.087, 3.125, 0.47],
  [41.95, -0.11, -0.042, 2.665, 0.373],
  [44.97, -0.436, -0.02, 1.77, 0.206],
  [46.72, -0.979, -0.024, 1.88, 0.215],
  [49.93, -2.476, -0.076, 2.429, 0.295],
  [52.75, -3.053, -0.109, 3.079, 0.39],
  [55.1, -3.414, -0.101, 3.142, 0.422],
  [duration, -3.613, -0.056, 2.781, 0.301],
]
export function promenade(t: number) {
  const i = clamp(
    lens.findLastIndex((k) => k[0] <= t),
    0,
    lens.length - 2,
  )
  const a = lens[i]!,
    b = lens[i + 1]!
  const s = smoothstep(t, a[0], b[0])
  const k = (col: number) => lerp(a[col]!, b[col]!, s)
  return { ...position(t), yaw: rotation(t), angle: k(1), pitch: k(2), distance: k(3), side: k(4) }
}
