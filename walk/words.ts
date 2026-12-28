// What the buttons of a pad do, in words: for the corner of a page (hints.ts) and for a renderer without one (look.ts).
type Control = { keys: string[]; label: string }

export const title = 'Royal Mile'
export const gamepad: Control[] = [
  { keys: ['LS'], label: 'walk' },
  { keys: ['RS'], label: 'look' },
  { keys: ['RT'], label: 'run' },
  { keys: ['A'], label: 'guided walk' },
]
export const moreGamepad: Control[] = [
  { keys: ['B'], label: 'recenter' },
  { keys: ['X'], label: 'weather' },
  { keys: ['Y'], label: 'day or night' },
  { keys: ['LT'], label: 'lights' },
  { keys: ['←', '→'], label: 'previous or next stop' },
  { keys: ['↑', '↓'], label: 'zoom' },
  { keys: ['R3'], label: 'camera distance' },
  { keys: ['Start'], label: 'freeze time and traffic' },
  { keys: ['Select'], label: 'back to the start' },
]
