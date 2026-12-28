// Keeps the eye out of the passing crowd. play.ts checks the whole camera arm against buildings and cars. A pedestrian
// can walk right through its end, even behind the player. The eye keeps its place on the ground and rises over the head.
import type { Person } from './crowd.ts'
import { clamp, smoothstep } from './math.ts'

type Eye = { x: number; y: number; eye: number; yaw: number; pitch: number }
type Player = { x: number; y: number; z: number }

export function headroom() {
  let lift = 0, seconds = 0
  let last: { x: number; y: number } | undefined
  return (view: Eye, player: Player, people: readonly Person[], now: number, dt: number, cut: boolean) => {
    const { x, y, eye } = view
    const jump = cut || dt <= 0 || !last || (x - last.x) ** 2 + (y - last.y) ** 2 > 1.5 * 1.5 || seconds > now + 0.1
    last = { x, y }
    seconds = now
    let target = 0,
      required = 0
    for (const p of people) {
      const d2 = (p.x - x) ** 2 + (p.y - y) ** 2
      if (d2 > 25) continue
      // Relative to each walker's own pavement. A head, at the largest scale, fits within a 0.315 m radius and 1.855 m
      // height. Allow over 0.20 m for the camera's whole near rectangle. Open the extra margin before the canopy
      // finishes unfolding.
      const umbrella = smoothstep(p.open, 0.065, 0.365)
      const rise = p.z + 2.09 + 0.29 * umbrella - eye
      if (rise <= 0) continue
      const gap = Math.sqrt(d2) - (0.54 + 0.54 * umbrella)
      // Start sooner when looking up from near the ground. Combine adjacent walkers with max, so passing a pair never
      // doubles the height. The inner limit also covers an abrupt reversal.
      const lead = Math.min(3.78, 1.61 + Math.max(0, rise - 0.5))
      target = Math.max(target, rise * (1 - smoothstep(gap, 0, lead)))
      required = Math.max(required, rise * (1 - smoothstep(gap, 0, 0.27)))
    }
    if (target === 0 && (jump || lift === 0)) {
      lift = 0
      return
    }
    const depth = Math.max(0.9, (player.x - x) * Math.cos(view.yaw) + (player.y - y) * Math.sin(view.yaw))
    if (jump) lift = target
    else {
      const step = (target - lift) * (1 - Math.exp(-dt * (target > lift ? 24 : 6)))
      const limit = dt * 1.18 * clamp(depth, 1, 3)
      lift = Math.max(required, lift + clamp(step, -limit, limit))
    }
    if (lift < 0.00085 && required === 0) {
      lift = 0
      return
    }
    // The player keeps their row of the picture. The depth above has a floor for the tight shot over the helmet.
    const h = player.z + 1.5 - eye
    view.eye += lift
    view.pitch -= Math.atan2(depth * lift, depth * depth + h * (h - lift))
  }
}
