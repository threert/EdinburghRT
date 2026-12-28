import { smoothstep } from './math.ts'
import type { Citizen } from './citizen.ts'
import type { District } from './district.ts'

type Person = {
  model: Citizen
  start: number
  reverse?: boolean
  opposite?: boolean
  shops?: boolean
  canopy?: number
  delay: number
}
export const cast: Person[] = [
  { model: 'business-woman', start: -22.68, canopy: 0x973045, delay: 0.114 },
  { model: 'teacher', start: -24.16, delay: 0.036 },
  { model: 'man-in-t-shirt', start: -36.51, reverse: true, delay: 0.15 },
  { model: 'business-woman', start: 0.81, reverse: true, canopy: 0x813c2d, delay: 0.129 },
  { model: 'fisherman', start: 31.92, reverse: true, delay: 0 },
  { model: 'man-in-t-shirt', start: 33.15, reverse: true, delay: 0.13 },
  { model: 'teacher', start: -52.35, delay: 0.1 },
  { model: 'man-in-t-shirt', start: 52.26, delay: 0 },
  { model: 'fisherman', start: -24.12, reverse: true, opposite: true, delay: 0.09 },
  { model: 'business-woman', start: -40.47, opposite: true, canopy: 0x816630, delay: 0.01 },
  { model: 'teacher', start: 4.68, reverse: true, opposite: true, delay: 0.07 },
  { model: 'fisherman', start: -53.54, reverse: true, shops: true, delay: 0.08, canopy: 0x1c4850 },
  { model: 'business-woman', start: -52.08, reverse: true, shops: true, delay: 0.21 },
  { model: 'teacher', start: -59.23, shops: true, delay: 0.19, canopy: 0x9f2f27 },
  { model: 'man-in-t-shirt', start: -76.54, shops: true, delay: 0.27 },
  { model: 'business-woman', start: -78.19, shops: true, delay: 0.016, canopy: 0x9b6630 },
]

// Continuous circuits around the forecourt and along the shopfronts.
// Feet and heading use the tangent of the path, including on the return.
const { sqrt, sin, cos, PI, atan2 } = Math
function circuit(person: Person, travel: number) {
  const { opposite, shops, reverse, start } = person
  const left = shops ? -89.4 : opposite ? -44.32 : -70,
    right = shops ? -47.916 : opposite ? 5.35 : 70
  const leg = right - left
  const radius = shops ? 1.003 : opposite ? 0.617 : 0.873
  const bend = radius * PI
  const length = 2 * (leg + bend)
  const from = reverse ? leg + bend + right - start : start - left
  const t = (from + travel) % length
  let x, y
  if (t < leg) {
    x = t + left
    y = -radius
  } else if (t < leg + bend) {
    const a = (t - leg) / radius
    x = right + radius * sin(a)
    y = -radius * cos(a)
  } else if (t < leg * 2 + bend) {
    x = right - (t - leg - bend)
    y = radius
  } else {
    const a = (t - leg * 2 - bend) / radius
    x = left - radius * sin(a)
    y = radius * cos(a)
  }
  const tree = 1 - smoothstep(Math.abs(x + 18.93), 0.84, 4.2)
  const footway = shops
    ? 327.858 + 0.276 * sin((x + 45) * 0.38)
    : opposite
      ? 319.732 - 0.062 * x - tree * (y > 0 ? 0.711 : 0.48)
      : 307.049 + 0.037 * sqrt((x - 6) ** 2 + 85)
  return { x, y: y + footway }
}
type Point = { x: number; y: number }
export type Yield = { side: number }
export function pathOf(
  person: Person,
  seconds: number,
  player?: Point,
  district?: Pick<District, 'inside'>,
  meeting: Yield = { side: 0 },
) {
  const travel = seconds * (person.opposite ? 1.114 : 1.234)
  const base = circuit(person, travel)
  if (player) {
    const dx = Math.abs(base.x - player.x),
      dy = base.y - player.y
    if (dx > 2.75 || Math.abs(dy) > 2.48) meeting.side = 0
    else if (!meeting.side && Math.abs(dy) < 1.16) meeting.side = dy >= 0 ? 1 : -1
  }
  const at = (d: number) => {
    const p = circuit(person, d)
    if (player && district) {
      const dy = p.y - player.y,
        dx = p.x - player.x
      const near = 1 - smoothstep(Math.abs(dx), 0.4, 2.35)
      const r = person.canopy !== undefined ? 1.03 : 0.715
      if (near && meeting.side && dy * meeting.side < r) {
        const side = meeting.side
        const steer = (s: number) => p.y + near * (s * r - dy)
        const open = (y: number) => district.inside(p.x, y, 0.21)
        const y = steer(side),
          other = steer(-side)
        if (open(y)) p.y = y
        else if (open(other)) p.y = other
      }
    }
    return p
  }
  const p = at(travel),
    a = at(travel - 0.19),
    b = at(travel + 0.19)
  return { ...p, yaw: atan2(b.y - a.y, b.x - a.x), travel }
}
export function overlap(positions: readonly Point[], x: number, y: number, r: number) {
  const near = (0.239 + r) ** 2
  for (const p of positions) if ((x - p.x) ** 2 + (y - p.y) ** 2 < near) return true
  return false
}
