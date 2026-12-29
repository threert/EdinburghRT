// The people on the pavements: where each of them walks, how they make room for the player and for one another, and
// when they put up an umbrella. Nothing here knows whether anybody is drawn.
import { cast, overlap, pathOf, type Yield } from './footpath.ts'
import type { District } from './district.ts'
import { strideLength } from './locomotion.ts'
import { clamp } from './math.ts'

type Ground = Pick<District, 'inside' | 'elevation'>
type Point = { x: number; y: number }
export type Person = {
  x: number
  y: number
  z: number
  yaw: number
  /** Strides since the start: the phase of the walk. */
  cycle: number
  /** How far the umbrella is up, 0 to 1. */
  open: number
}
/** How tall somebody is, times the model. */
export const statures = cast.map((_, i) => 1 + 0.036 * Math.sin(i * 13.64))
export const pace = (i: number) => (cast[i]!.opposite ? 1.114 : 1.234) / statures[i]!
/** The levels of the crowd in quality.json: how far from the player people are shown, and from where on they move in fewer
 * frames. Whoever can be bumped into is always shown. */
export const crowds = [Infinity, Infinity, 40, 25, 15, 5].map((reach, level) => ({ reach, unhurried: level ? 12 : Infinity }))
/** Someone who is there stays a little longer, so nobody flickers at the edge. */
export const stays = (distance: number, reach: number, there: boolean) => distance < reach * (there ? 1.06 : 1)

const nobody = (): Person => ({ x: 0, y: 0, z: 0, yaw: 0, cycle: 0, open: 0 })
function write(to: Person, from: Person) {
  to.x = from.x
  to.y = from.y
  to.z = from.z
  to.yaw = from.yaw
  to.cycle = from.cycle
  to.open = from.open
}

/** pathOf chooses a side for each walker independently. When the player changes direction, two opposing walkers can be
 * sent to the same place. This resolves those meetings, between the paths and everything that asks where people are. */
export function encounters(street: Ground) {
  const previous = cast.map(nobody)
  const last = { x: 0, y: 0, seconds: 0 }
  const lane = cast.map(() => 0)
  let returning = 0
  let holding = 0

  function spread(now: Person[], moving: number) {
    for (let i = 0; i < now.length; i++) {
      if (!(moving & (1 << i))) continue
      const a = now[i]!
      const shift = a.y - lane[i]!
      for (let j = 0; j < now.length; j++) {
        const b = now[j]!
        const dx = Math.abs(a.x - b.x)
        if (dx >= 3) continue
        const gap = lane[j]! - lane[i]!
        // Same-file neighbours already have longitudinal spacing. Keep the
        // order of the two lanes even if the intended positions have crossed.
        if (gap * shift <= 0 || Math.abs(gap) < 0.65 || Math.abs(gap) > 4) continue
        const side = Math.sign(gap)
        const incoming = side * (lane[j]! - b.y)
        if (incoming > 0 && j < i) continue
        // Give an unfolding umbrella its space before the rim reaches full size.
        const width = 0.81 + 0.49 * (Math.min(1, 3.7 * a.open) + Math.min(1, 3.7 * b.open))
        const short = Math.min(Math.abs(gap), width) - side * (b.y - a.y)
        if (short <= 0) continue
        const mine = Math.abs(shift)
        const theirs = Math.max(0, incoming)
        const t = Math.min(1, (3 - dx) / 2.28)
        const push = (side * short * t * t * (3 - 2 * t)) / (mine + theirs)
        // The person already yielding to the player keeps their clearance.
        // If both turn in, share the change according to each deviation.
        const y = b.y + push * mine
        if (street.inside(b.x, y, 0.21)) b.y = y
        if (theirs > 0) {
          const z = a.y - push * theirs
          if (street.inside(a.x, z, 0.21)) a.y = z
        }
      }
    }
  }

  function step(now: Person[], player: Point, i: number, dt: number, turn: boolean) {
    const p = now[i]!, was = previous[i]!
    const dx = p.x - was.x
    const dy = p.y - was.y
    const limit = dt * 3.82
    const lag = Math.abs(dy) > limit || Math.abs(dx) > dt * 1.4
    const wanted = p.yaw
    let target = wanted
    if (lag) {
      // The preferred side can change at a kerb. Round the player instead
      // of jumping between both sides, then catch up with the circuit.
      // A large step back to the original lane takes several frames. When
      // closing on the opposite lane, finish moving sideways first. Slowing
      // the leader of a single file would bunch up the walkers behind them.
      let speed = 1.98
      if (Math.abs(dy) > 0.06) {
        for (let j = 0; j < now.length; j++) {
          const other = previous[j]!
          const across = Math.abs(lane[j]! - lane[i]!)
          if (across < 0.65 || across > 4) continue
          if (now[j]!.open < 0.15 && p.open < 0.15) continue
          const ahead = other.x - was.x
          if (ahead * dx <= 0 || Math.abs(ahead) > 2.2 || Math.abs(other.y - was.y) > 1.26) continue
          speed *= Math.max(0, (0.44 - Math.abs(dy)) / 0.38)
          break
        }
      }
      let x = was.x + clamp(dx, -dt * speed, dt * speed)
      let y = was.y + clamp(dy, -limit, limit)
      const radius = p.open > 0.05 ? 0.86 : 0.655
      const u = x - player.x
      const v = y - player.y
      if (u * u + v * v < radius * radius) {
        if (Math.abs(dx) < dt * 1.42 && Math.abs(u) < 0.29 && (was.y - player.y) * dy < 0) {
          y = player.y + Math.sign(was.y - player.y) * Math.sqrt(radius * radius - u * u)
        } else {
          const out = radius / (Math.hypot(u, v) || 0.0001)
          x = player.x + u * out
          y = player.y + v * out
        }
      }
      const far = Math.hypot(x - was.x, y - was.y)
      if (far > dt * 4.36) {
        const fraction = (dt * 4.36) / far
        x = was.x + (x - was.x) * fraction
        y = was.y + (y - was.y) * fraction
      }
      if (!street.inside(x, y, 0.21)) {
        if (street.inside(x, was.y, 0.21)) y = was.y
        else if (street.inside(was.x, y, 0.21)) x = was.x
        else {
          x = was.x
          y = was.y
        }
      }
      p.x = x
      p.y = y
    }
    if (turn || lag) {
      const x = p.x - was.x
      const y = p.y - was.y
      if (Math.abs(x) + Math.abs(y) > 0.00001) target = Math.atan2(y, x)
    }
    let angle = target - was.yaw
    if (angle > Math.PI) angle -= 2 * Math.PI
    if (angle < -Math.PI) angle += 2 * Math.PI
    if (target !== wanted || Math.abs(angle) > 3.65 * dt) {
      let next = was.yaw + clamp(angle * Math.min(1, 13 * dt), -3.65 * dt, 3.65 * dt)
      if (next > Math.PI) next -= 2 * Math.PI
      if (next < -Math.PI) next += 2 * Math.PI
      p.yaw = next
    }
    return lag
  }

  // An umbrella swings through head height as it leaves the walker's side.
  // Wait before raising (or lowering) the handle, then finish at a bounded pace.
  function makeRoom(now: Person[], nearby: number, seconds: number, dt: number, cut: boolean) {
    if (cut) {
      holding = 0
      return
    }
    const check = nearby | holding
    if (!check) return
    for (let i = 0; i < now.length; i++) {
      const bit = 1 << i
      if (!(check & bit)) continue
      const p = now[i]!
      const old = previous[i]!.open
      const want = p.open
      if (old === want) {
        holding &= ~bit
        continue
      }
      if (seconds === last.seconds && holding & bit) {
        p.open = old
        continue
      }
      const up = want > old
      let wait = false
      // At these endpoints the canopy is still furled or already open.
      // Never stop halfway through the arc. Only check across the path,
      // since neighbours in the same file can walk together indefinitely.
      if ((up && old < 0.285) || (!up && old > 0.81)) {
        for (let j = 0; j < now.length; j++) {
          if (i === j) continue
          const other = now[j]!
          const dx = other.x - p.x
          if (Math.abs(dx) >= 1.52) continue
          const dy = other.y - p.y
          if (dx * dx + dy * dy >= 1.52 * 1.52) continue
          const gap = Math.abs(lane[i]! - lane[j]!)
          if (gap < 0.65 || gap > 3.3) continue
          if (Math.cos(p.yaw) * dx + Math.sin(p.yaw) * dy <= 0) continue
          wait = true
          break
        }
      }
      if (wait) {
        p.open = old
        holding |= bit
      } else if (holding & bit) {
        // Catch up without jumping straight from the hip to a fully open canopy.
        p.open = up ? Math.min(want, old + dt * 1.85) : Math.max(want, old - dt * 1.85)
        if (p.open === want) holding &= ~bit
      }
    }
  }

  return function settle(now: Person[], player: Point, seconds: number, meetings: Yield[], dt: number, reset: boolean) {
    const cut = reset || dt <= 0 || Math.abs(player.x - last.x) > 4 || Math.abs(player.y - last.y) > 4
    let near = cut ? 0 : returning
    let moving = 0
    for (let i = 0; i < now.length; i++) {
      const p = now[i]!
      const dx = Math.abs(p.x - player.x)
      lane[i] = p.y
      if (dx < 5.4 && Math.abs(p.y - player.y) < 6) near |= 1 << i
      if (dx < 2.35 && meetings[i]!.side) {
        lane[i] = pathOf(cast[i]!, seconds).y
        if (Math.abs(p.y - lane[i]!) > 0.0001) moving |= 1 << i
      }
    }
    if (moving) spread(now, moving)
    returning = 0
    if (near) {
      const frozen = !cut && seconds === last.seconds && player.x === last.x && player.y === last.y
      for (let i = 0; i < now.length; i++) {
        if (!(near & (1 << i))) continue
        const p = now[i]!, was = previous[i]!
        if (frozen) {
          p.x = was.x
          p.y = was.y
          p.z = was.z
          p.yaw = was.yaw
          continue
        }
        const turn = Math.abs(p.y - lane[i]!) > 0.004
        if (!cut && step(now, player, i, dt, turn)) returning |= 1 << i
        if (turn || moving || returning) p.z = street.elevation(p.x, p.y)
      }
    }
    makeRoom(now, near, seconds, dt, cut)
    for (let i = 0; i < now.length; i++) write(previous[i]!, now[i]!)
    last.x = player.x
    last.y = player.y
    last.seconds = seconds
  }
}

export function crowd(street: Ground) {
  const people = cast.map(nobody)
  const meetings = cast.map(() => ({ side: 0 }))
  const settle = encounters(street)
  /** `jump` says that the clock did not just run on. `cut` is a new place for the player. */
  function advance(seconds: number, rain: number, player: Point, dt: number, jump: boolean, cut = false) {
    for (let i = 0; i < cast.length; i++) {
      const person = cast[i]!,
        p = people[i]!,
        meeting = meetings[i]!
      if (jump) meeting.side = 0
      const { x, y, yaw, travel } = pathOf(person, seconds, player, street, meeting)
      p.x = x
      p.y = y
      p.z = street.elevation(x, y)
      p.yaw = yaw
      p.cycle = travel / (strideLength(pace(i)) * statures[i]!) + 0.274 * i
      p.open = person.canopy === undefined ? 0 : clamp((rain - person.delay - 0.052) / 0.563, 0, 1)
    }
    settle(people, player, seconds, meetings, dt, jump || cut)
  }
  return { people, advance, obstructed: (x: number, y: number, r: number) => overlap(people, x, y, r) }
}
