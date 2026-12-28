// The arithmetic of the simulation, as in three.js's MathUtils. The simulation imports nothing that draws.
export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))
export const lerp = (a: number, b: number, t: number) => (1 - t) * a + t * b
export function smoothstep(x: number, low: number, high: number) {
  if (x <= low) return 0
  if (x >= high) return 1
  const t = (x - low) / (high - low)
  return t * t * (3 - 2 * t)
}
/** The shorter way round from one heading to another. */
export const deltaAngle = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from))
