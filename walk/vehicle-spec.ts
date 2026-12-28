// Local +X drives forward, +Y is left, +Z is up. Axle offsets are measured
// from the centre of the body, not the midpoint between the two axles.
export const modelY = {
  model: 'model-y-performance-v2', halfLength: 2.395, halfWidth: 1.064,
  front: { x: 1.48295, track: 1.60856 }, rear: { x: -1.42471, track: 1.60856 },
  lamp: [2.262, 0.778, 0.641], projectorIntensity: 16,
} as const
/** Of the tyre on the road, metres. The hubs of the model lie this high. */
export const wheelRadius = 0.36868

export const ultraRed = {
  ...modelY, direction: -1, cruise: 9.25, registration: 'SL17KBD',
  driver: 'man-in-t-shirt', seat: [0.062, 0.4, 0.813], footDrop: 0.109,
} as const
export const pearlWhite = {
  ...modelY, direction: 1, cruise: 7.12, registration: 'SF24RGT',
  driver: 'teacher', seat: [0.078, 0.4, 0.813], footDrop: 0.09,
} as const
export type Vehicle = typeof ultraRed | typeof pearlWhite
/** Where a car is and what its wheels and lights do. */
export type VehiclePose = {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  roll: number
  /** Metres rolled, and how far the car turned on the way. */
  distance: number
  turn: number
  curvature: number
  /** The same as angles, for wheels without a hub of their own: what they have rolled, and where the front ones point. */
  wheel: number
  steer: number
  braking: boolean
}
