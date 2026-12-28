import type { PadButton, TwinStickFrame, TwinStickOptions } from '@threert/demo-kit'
import { idle, type Action, type Input } from './actions.ts'
import type { play } from './play.ts'
import { nextButton, runButton } from './sticks.ts'

/** What the buttons of a standard pad ask for. */
export const shortcuts: Partial<Record<PadButton, Action>> = {
  a: 'tour', b: 'recentre', x: 'weather', y: 'night',
  l1: 'previous', r1: 'next', left: 'previous', right: 'next', l2: 'lights', r3: 'distance',
  start: 'pause', select: 'restart',
}
/** What its sticks and held buttons mean, a thumb's as well as a pad's. */
export function padInput(frame?: TwinStickFrame): Input {
  if (!frame) return idle()
  const { move, look, held } = frame
  return { ...idle(), move, look, zoom: Number(held('down')) - Number(held('up')), run: held('r2') }
}

/** Both players use the same actions. */
export function walkControls(game: Pick<ReturnType<typeof play>, 'press' | 'sky' | 'running' | 'touring'>) {
  const { press, sky } = game
  return {
    onPress(button: PadButton) {
      const action = shortcuts[button]
      if (action) press(action)
    },
    touch: {
      left: runButton(() => press('run'), () => game.running),
      right: {
        label: 'View', icon: 'M3 8h4l2-3h6l2 3h4v11H3z M15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
        run: () => press('distance'),
      },
      top: [
        {
          label: 'Night', icon: 'M21 14A9.2 9.2 0 0 1 10 3a9.2 9.2 0 1 0 11 11Z',
          run: () => press('night'), pressed: () => sky.night,
        },
        {
          label: 'Weather', icon: 'M6 15a4 4 0 0 1 0-8 6 6 0 0 1 11.5 1A3.5 3.5 0 0 1 18 15H6Zm2 3-1 2m6-2-1 2m6-2-1 2',
          run: () => press('weather'),
        },
        {
          label: 'Lights', icon: 'M9 17c0-3-4-4-4-8a7 7 0 0 1 14 0c0 4-4 5-4 8zM10 21h4',
          run: () => press('lights'), pressed: () => sky.state.lamp || sky.state.street > 0.25,
        },
      ],
      bottom: [
        {
          label: 'Tour', icon: 'M7 4v16l13-8z',
          run: () => press('tour'), pressed: () => game.touring,
        },
        nextButton(() => press('next')),
      ],
    },
  } satisfies TwinStickOptions
}
