import type { play } from './play.ts'

type Thumb = { x: number; y: number }

/** What a walk shares with a HUD that is its own app (hud.tsx). Whoever runs
 * the walk sets `walk` before the HUD starts and gives both thumbs to each
 * advance. Right and down are positive, and neither thumb exceeds length 1. */
export const session: {
  walk?: Pick<ReturnType<typeof play>, 'press' | 'sky' | 'running' | 'touring' | 'stage'>
  readonly move: Thumb
  readonly look: Thumb
  /** Ends the program, on a device without another way out. */
  leave?: () => void
} = { move: { x: 0, y: 0 }, look: { x: 0, y: 0 } }
