import { start } from './start.ts'
import { mountHints } from './hints.ts'

const { renderer, game } = await start()
// Corner hints and the ray tracing state inside the ThreeRT clients. Recordings and
// reference runs (WALK_TEST) keep a clean frame.
if (!globalThis.WALK_TEST) {
  try {
    mountHints(renderer, () => {
      game.key('KeyM')
      game.release('KeyM')
    })
  } catch (error) {
    console.warn('Hints unavailable: ' + String(error))
  }
}
