// What a player can ask of the walk, in the walk's own words. A keyboard, a pad, a finger or a script says which of these
// it means: keyboard.ts and controls.ts here, a device's own table elsewhere.

/** Asked for once. Those with a number say which one. */
export type Action =
  | 'tour' // the guided walk, or the end of it
  | 'film' // the scripted sky from its start
  | 'next' | 'previous' | 'start' | 'restart'
  | 'stop' // 0 to locationCount - 1
  | 'run' // on or off
  | 'distance' | 'recentre'
  | 'pause'
  | 'weather'
  | 'mood' // 0 to 5
  | 'night' | 'dusk' | 'earlier' | 'later'
  | 'lights' | 'streetlights' | 'arcade' | 'porch' | 'headlights'
  | 'car' // the red one
  | 'gi' | 'reflections'

type Stick = { x: number; y: number }
/** What is held now. Right, down, away and later are positive, and a stick is never longer than 1. */
export type Input = {
  move: Stick
  look: Stick
  /** Turning at a steady pace, as keys do. */
  turn: Stick
  zoom: number
  /** Winds the clock. */
  hour: number
  run: boolean
}
export const idle = (): Input => ({
  move: { x: 0, y: 0 }, look: { x: 0, y: 0 }, turn: { x: 0, y: 0 }, zoom: 0, hour: 0, run: false,
})
/** Two hands at once: a keyboard beside a pad. */
export const both = (a: Input, b: Input): Input => ({
  move: { x: a.move.x + b.move.x, y: a.move.y + b.move.y },
  look: { x: a.look.x + b.look.x, y: a.look.y + b.look.y },
  turn: { x: a.turn.x + b.turn.x, y: a.turn.y + b.turn.y },
  zoom: a.zoom + b.zoom, hour: a.hour + b.hour, run: a.run || b.run,
})
