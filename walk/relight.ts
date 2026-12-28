// Lighting and weather shared by interactive play and frozen reference frames.
export type Moment = {
  hour: number
  lamp: boolean
  street: number
  porch: number
  wet: number
  rain: number
  cover: number
  seconds: number
  traffic: number
  headlights: boolean
  gi: boolean
  reflections: boolean
}
export function still(hour = 18.65): Moment {
  const evening = hour >= 18
  return {
    hour,
    porch: 3,
    lamp: evening,
    street: Number(evening),
    rain: 0,
    cover: 0,
    wet: 0.9,
    seconds: 0,
    traffic: -1,
    headlights: true,
    gi: true,
    reflections: true,
  }
}
