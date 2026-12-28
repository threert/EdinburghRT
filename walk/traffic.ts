import type { District } from './district.ts'
import { clamp, lerp } from './math.ts'
import { ultraRed, pearlWhite, wheelRadius, type Vehicle, type VehiclePose } from './vehicle-spec.ts'
import type { Moment } from './relight.ts'
import type { Movement } from './locomotion.ts'

// Centre of the two lanes, interpolated between pairs of surveyed kerbs.
const centre: [[number, number], ...[number, number][]] = [
  [-150, 319.19],
  [-100, 317.68],
  [-58, 316.43],
  [-43, 315.94],
  [-25, 314.81],
  [-15, 314.06],
  [0, 313.13],
  [13, 312.88],
  [30, 313.94],
  [55, 315.81],
  [105, 318.51],
  [150, 320.41],
]
export function roadCentre(x: number) {
  const i = clamp(
    centre.findLastIndex(([at]) => at <= x),
    0,
    centre.length - 2,
  )
  const [l, a] = centre[i]!,
    [r, b] = centre[i + 1]!
  return lerp(a, b, (x - l) / (r - l))
}

type Point = Pick<Movement, 'x' | 'y'>
export function motor(street: Pick<District, 'elevation'>, vehicle: Vehicle, start: number) {
  const { direction: sign, cruise, halfLength, halfWidth, front, rear } = vehicle
  const wheelbase = front.x - rear.x
  const lane = (x: number) => roadCentre(x) + sign * 1.94
  let x = start,
    speed: number = cruise,
    distance = 0,
    turn = 0
  // A wheelbase to either side spreads steering across the measured
  // kerb segments. Signed curvature reverses in the opposite lane.
  function curvature(at: number) {
    const ahead = lane(at + wheelbase) - lane(at)
    const behind = lane(at) - lane(at - wheelbase)
    return sign * (Math.atan(ahead / wheelbase) - Math.atan(behind / wheelbase)) / wheelbase
  }
  // The ends of the survey have holes down to the base slab. Continue the
  // last good cross-section along the grade of the adjacent straight.
  function paving(at: number, y: number) {
    if (at >= -120 && at <= 130) return street.elevation(at, y)
    const offset = y - lane(at)
    const level = (u: number) => street.elevation(u, lane(u) + offset)
    const edge = at < 0 ? -120 : 130
    const start = at < 0 ? -120 : 121
    return level(edge) + (at - edge) * (level(start + 5) - level(start)) / 5
  }
  function wheels(axle: Vehicle['front'] | Vehicle['rear'], cos: number, sin: number) {
    const u = x + axle.x * cos, v = lane(x) + axle.x * sin
    const dx = axle.track * sin / 2, dy = axle.track * cos / 2
    const right = paving(u + dx, v - dy)
    const left = paving(u - dx, v + dy)
    return [right, left] as const
  }
  function advance(dt: number, player: Point) {
    // Give way before the player reaches the centre line. Integrate in
    // small steps so that pausing or changing frame rate cannot tunnel.
    const n = Math.max(1, Math.ceil(dt / 0.022))
    const step = dt / n
    let braking = false
    let travel = 0
    for (let j = 0; j < n; j++) {
      const d = sign * (player.x - x)
      const inLane = Math.abs(player.y - lane(player.x)) < halfWidth + 0.48 && d > 0
      const gap = Math.max(0, d - halfLength - 0.98)
      const limit = inLane ? Math.min(cruise, Math.sqrt(2 * 4.63 * gap)) : cruise
      braking = limit < speed - 0.018 || speed < 0.03
      speed = Math.min(speed + 2.96 * step, Math.max(speed - 6.93 * step, limit))
      const delta = Math.min(speed * step, inLane ? gap : Infinity)
      if (delta < speed * step) speed = 0
      travel += delta
      x += sign * delta
      if (sign * x > 139) x -= sign * 278
    }
    const xf = x + sign * front.x,
      xr = x + sign * rear.x
    const yaw = Math.atan2(lane(xf) - lane(xr), sign * wheelbase)
    const cos = Math.cos(yaw), sin = Math.sin(yaw)
    const [fr, fl] = wheels(front, cos, sin), [rr, rl] = wheels(rear, cos, sin)
    const pitch = Math.atan((rr + rl - fr - fl) / (wheelbase * 2))
    // Convert the X increment to rolling distance along the sloping lane.
    const arc = travel / (Math.abs(cos) * Math.cos(pitch))
    distance += arc
    turn += arc * curvature(x - sign * travel / 2)
    const bend = curvature(x)
    return {
      x,
      y: lane(x),
      z: lerp((rr + rl) / 2, (fr + fl) / 2, -rear.x / wheelbase),
      distance,
      turn,
      curvature: bend,
      wheel: (distance / wheelRadius) % (2 * Math.PI),
      steer: Math.atan(wheelbase * bend),
      braking,
      yaw,
      pitch,
      roll: Math.atan(((fl - fr) / front.track + (rl - rr) / rear.track) / 2),
    } satisfies VehiclePose
  }
  function obstructed(px: number, py: number, r: number) {
    const u = px - x
    // Most of what is asked is nowhere near.
    if (Math.abs(u) > halfLength + halfWidth + 2 * r) return false
    const v = py - lane(x)
    const theta = Math.atan2(lane(x + 1.5) - lane(x - 1.5), 3)
    const c = Math.cos(theta),
      s = Math.sin(theta)
    return Math.abs(c * u + s * v) < halfLength + r && Math.abs(c * v - s * u) < halfWidth + r
  }
  // Estimate when the front bumper will reach a sample on the camera arm.
  // Follow the lane through bends. Physical collisions still use the current
  // oriented box, including while a vehicle waits for a pedestrian.
  function approach(px: number, py: number, r: number) {
    const ahead = sign * (px - x)
    if (speed < 0.01 || ahead < -halfLength - r || ahead > halfLength + r + speed * 1.2) return Infinity
    if (Math.abs(py - lane(px)) > halfWidth + r + 0.04) return Infinity
    return Math.max(0, ahead - halfLength - r) / speed
  }
  function reset(at: number) {
    x = at
    speed = cruise
    distance = 0
    turn = 0
  }
  return { advance, obstructed, approach, reset }
}

/** The two cars. The red one comes by with the clock of the weather, every 18 seconds. */
export function traffic(street: Pick<District, 'elevation'>) {
  const west = motor(street, ultraRed, -22.12)
  const east = motor(street, pearlWhite, -124)
  const away = { x: 1e6, y: 1e6 }
  const cars: [VehiclePose, VehiclePose] = [west.advance(0, away), east.advance(0, away)]
  let previous = -1,
    signal = -1
  function advance(s: Pick<Moment, 'seconds' | 'traffic'>, player: Point) {
    const dt = s.seconds - previous
    // The clock went back, or stood still for so long that the cars start over.
    const jump = dt < 0 || dt > 0.25 || previous < 0
    if (jump || Math.abs(s.traffic - ((signal + dt) % 18)) > 0.0001) west.reset(80 - s.traffic * ultraRed.cruise)
    if (jump) east.reset(-124)
    signal = s.traffic
    previous = s.seconds
    const elapsed = jump ? 0 : dt
    Object.assign(cars[0], west.advance(elapsed, player))
    Object.assign(cars[1], east.advance(elapsed, player))
    return jump
  }
  function approach(x: number, y: number, r: number) {
    return Math.min(west.approach(x, y, r), east.approach(x, y, r))
  }
  function obstructed(x: number, y: number, r: number) {
    return west.obstructed(x, y, r) || east.obstructed(x, y, r)
  }
  return { cars, advance, approach, obstructed }
}
