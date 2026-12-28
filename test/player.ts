import { both } from '../walk/actions.ts'
import { padInput } from '../walk/controls.ts'
import { keyboard } from '../walk/keyboard.ts'
import { play } from '../walk/play.ts'
import type { TwinStickFrame } from '@threert/demo-kit'

/** The player's part of the walk with somebody at the keys, and at the sticks where a test gives a frame of them. */
export function player(...world: Parameters<typeof play>) {
  const game = play(...world), { key, tap, release, sample } = keyboard(game)
  const advance = (dt: number, frame?: TwinStickFrame) => game.advance(dt, both(sample(), padInput(frame)))
  return Object.assign(Object.create(game) as typeof game, { key, tap, release, advance })
}
