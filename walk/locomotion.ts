// Nominal ground speeds of the walk and run clips in metres per second. The gait
// blend, stride and camera use these, as does the guided walk.
export const walkingSpeed = 1.33
export const runningSpeed = 2.63
// What the keys and full stick deflection ask for. Faster than the clips' nominal speeds:
// the feet stay planted because the cycle follows distance (gait.ts), so the legs
// only step faster. Walking is brisk (about 130 steps a minute) and running at
// about 180 steps a minute reads as a run rather than a slow-motion jog.
export const pace = { walk: 1.62, run: 4.35 }

export interface Movement {
  x: number
  y: number
  yaw: number
  speed: number
  cycle: number
  seconds: number
  facing?: number
  tilt?: number
  turn?: number
  acceleration?: number
  wind?: number
  parasol?: number
  // Continuous play uses world-space footprints. Individual review frames
  // can instead evaluate the same pose independently at any gait phase.
  continuous?: boolean
}
