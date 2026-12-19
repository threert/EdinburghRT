import type { PadButton, TwinStickOptions } from '@threert/demo-kit'
import type { play } from './play.ts'
import { nextButton, runButton } from './sticks.ts'

const shortcuts: Partial<Record<PadButton, string>> = {
  a: 'KeyM', b: 'KeyC', x: 'KeyX', y: 'KeyN',
  l1: 'PageUp', r1: 'Tab', l2: 'KeyL', r3: 'KeyF',
  start: 'Space', select: 'KeyR',
}

/** Both players use the same actions. Continuous axes, zoom and sprint are
 * sampled by play.advance alongside the keyboard, in the existing render loop. */
export function walkControls(game: ReturnType<typeof play>) {
  const { tap, sky } = game
  return {
    onPress(button: PadButton) {
      const code = shortcuts[button]
      if (code) tap(code)
    },
    touch: {
      left: runButton(() => tap('ToggleRun'), () => game.running),
      right: {
        label: 'View', icon: 'M3 8h4l2-3h6l2 3h4v11H3z M15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
        run: () => tap('KeyF'),
      },
      top: [
        {
          label: 'Night', icon: 'M21 14A9.2 9.2 0 0 1 10 3a9.2 9.2 0 1 0 11 11Z',
          run: () => tap('KeyN'), pressed: () => sky.night,
        },
        {
          label: 'Weather', icon: 'M6 15a4 4 0 0 1 0-8 6 6 0 0 1 11.5 1A3.5 3.5 0 0 1 18 15H6Zm2 3-1 2m6-2-1 2m6-2-1 2',
          run: () => tap('KeyX'),
        },
        {
          label: 'Lights', icon: 'M9 17c0-3-4-4-4-8a7 7 0 0 1 14 0c0 4-4 5-4 8zM10 21h4',
          run: () => tap('KeyL'), pressed: () => sky.state.lamp || sky.state.street > 0.25,
        },
      ],
      bottom: [
        {
          label: 'Tour', icon: 'M7 4v16l13-8z',
          run: () => tap('KeyM'), pressed: () => game.touring,
        },
        nextButton(() => tap('Tab')),
      ],
    },
  } satisfies TwinStickOptions
}
