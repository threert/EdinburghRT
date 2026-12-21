import { duration } from '../walk/forecast.ts'

export type Keyframe = [number, string, number?]
type Recording = { seconds: number; keys: Keyframe[] }

// Use only the same controls exposed to a player. In particular, do not
// override any camera, lighting, animation or history state between shots.
export const recordings: Record<string, Recording> = {
  passage: { seconds: duration, keys: [[0, 'KeyM']] },
  traffic: {
    seconds: 18,
    keys: [
      // Hold the westbound car in front of the cathedral and switch its beams.
      [0, 'Digit7'],
      [0, 'Digit4'],
      [0.25, 'KeyU'],
      [0.61, 'Space'],
      [1.46, 'KeyU'],
      [2.54, 'KeyU'],
      [3.07, 'Space'],
      // Look towards the Tron Kirk. Call it back as the white Model Y arrives.
      [5.16, 'Digit8'],
      [5.28, 'Digit5'],
      [6.32, 'KeyH'],
      [8, 'ArrowLeft', 0.123],
      [13.36, 'Space'],
      [14.46, 'KeyI'],
      [15.56, 'KeyI'],
      [16.54, 'Space'],
    ],
  },
  close: {
    seconds: 16,
    keys: [
      [0, 'Digit9'],
      [0.12, 'Tab'],
      [0.21, 'Digit4'],
      [1.12, 'KeyW', 10.66],
      [7.37, 'Digit5'],
      [10.14, 'Digit6'],
      [12.22, 'ArrowLeft', 1.76],
    ],
  },
  shelter: {
    seconds: 24,
    keys: [
      [0, 'Tab'],
      [0, 'Digit1'],
      [2.25, 'Digit3'],
      [6, 'Digit4'],
      [9, 'Digit5'],
      [11.75, 'Digit6'],
      [15.5, 'Space'],
      [16, 'Digit0'],
      [18, 'Digit0'],
      [20, 'KeyG'],
      [22, 'KeyG'],
    ],
  },
  controls: {
    seconds: 16,
    keys: [
      [0, 'Home'],
      [0, 'KeyW', 4],
      [1.5, 'ShiftLeft', 1.5],
      [4.2, 'ArrowLeft', 1.55],
      [6, 'Digit3'],
      [7.15, 'Digit6'],
      [9, 'KeyL'],
      [10, 'KeyF'],
      [11, 'Tab'],
      [12, 'Digit4'],
      [13, 'KeyG'],
      [14, 'KeyG'],
      [15, 'Home'],
    ],
  },
  mile: {
    seconds: 24,
    keys: [
      [0, 'Digit4'],
      [0.79, 'KeyW', 1.91],
      [3.46, 'Digit7'],
      [6.36, 'Digit8'],
      [7.52, 'Digit3'],
      [11.51, 'Digit5'],
      [13.68, 'Digit6'],
      [16.25, 'Space'],
      [16.73, 'KeyB'],
      [18.1, 'KeyB'],
      [19.28, 'Space'],
      [19.61, 'Digit4'],
      [21.22, 'Digit9'],
    ],
  },
}
