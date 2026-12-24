import type { Keyframe } from './rehearsal.ts'
import type { WalkHooks } from '../viewer/main.ts'
import type { Moment } from '../walk/relight.ts'
import type { Movement } from '../walk/locomotion.ts'
import type { play } from '../walk/play.ts'

type View = ReturnType<ReturnType<typeof play>['place']>
type Playback = WalkHooks & {
  timestep: number
  config?(): { pose: number[] }
  state(frame: number, state: Moment): void
  stats(frame: number, stats: unknown): void
  inspect(frame: number, body: Movement, view: View, tour: number): void
}

declare const __native: {
  sys: { key(code: string, key: string, down: boolean, repeat: boolean, modifiers: object): void }
}

export function keyboard(keys: Keyframe[], fps: number, lead: number, pan?: { first: number; step: number }): Playback {
  let tick = 0
  const playback: Playback = {
    timestep: 1 / fps,
    before(i) {
      tick = i
      const frame = i - lead
      for (const [t, code, hold = 1 / fps] of keys) {
        if (frame === Math.round(t * fps)) __native.sys.key(code, code.slice(-1), true, false, {})
        if (frame === Math.round((t + hold) * fps)) __native.sys.key(code, code.slice(-1), false, false, {})
      }
    },
    state(i, s) {
      if (i >= lead && (i - lead) % fps === 0) console.log('weather', JSON.stringify({ frame: i - lead, ...s }))
    },
    inspect(i, body, view, tour) {
      if (i >= lead && (i - lead) % fps === 0) console.log('pose', JSON.stringify({ body, view, tour }))
    },
    stats(i, data) {
      if (i < lead) return
      const s = data as Record<string, unknown>
      if (
        !s.active ||
        s.rasterReason ||
        s.reflectionMode !== 'hardware' ||
        !s.tracedSky ||
        s.skippedMeshes ||
        s.pendingMeshes ||
        s.skippedTextures
      )
        throw Error('Incomplete native frame ' + i + ' ' + JSON.stringify(s))
    },
  }
  // Only the paving check offsets the camera after the normal player update.
  if (pan) {
    playback.config = () => ({ pose: [] })
    playback.frameCamera = (camera) => {
      if (tick >= pan.first) camera.rotation.y += (tick - pan.first + 1) * pan.step
    }
  }
  return playback
}
