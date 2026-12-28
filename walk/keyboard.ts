// A keyboard and a pointer on a page, as what they mean in the walk (actions.ts).
import { idle, type Action, type Input } from './actions.ts'
import { clamp } from './math.ts'
import type { play } from './play.ts'

type Canvas = EventTarget & Partial<Pick<HTMLCanvasElement, 'requestPointerLock'>>

const presses: Record<string, Action> = {
  KeyM: 'tour', Enter: 'film',
  Tab: 'next', PageUp: 'previous', Home: 'start', KeyR: 'restart',
  KeyF: 'distance', KeyC: 'recentre', KeyP: 'pause', Space: 'pause',
  KeyX: 'weather', KeyN: 'night', KeyT: 'dusk', BracketLeft: 'earlier', BracketRight: 'later',
  KeyL: 'lights', KeyB: 'streetlights', Digit0: 'arcade', KeyY: 'porch', KeyU: 'headlights', KeyH: 'car',
  KeyG: 'gi', KeyI: 'reflections',
}
const holds: Record<string, (input: Input) => void> = {
  KeyW: (i) => { i.move.y-- }, KeyS: (i) => { i.move.y++ },
  KeyA: (i) => { i.move.x-- }, KeyD: (i) => { i.move.x++ },
  ArrowLeft: (i) => { i.turn.x-- }, ArrowRight: (i) => { i.turn.x++ },
  ArrowUp: (i) => { i.turn.y-- }, ArrowDown: (i) => { i.turn.y++ },
  KeyQ: (i) => { i.zoom++ }, KeyE: (i) => { i.zoom-- },
  KeyJ: (i) => { i.hour-- }, KeyK: (i) => { i.hour++ },
  ShiftLeft: (i) => { i.run = true }, ShiftRight: (i) => { i.run = true },
}

export function keyboard(game: Pick<ReturnType<typeof play>, 'press' | 'look' | 'zoom' | 'take' | 'touring' | 'running'>) {
  const held = new Set<string>()
  function key(code: string) {
    if (holds[code]) held.add(code)
    // Digits: six moods of the day, and three stops with a view.
    const digit = /^Digit([1-9])$/.exec(code)
    if (digit) {
      const n = Number(digit[1])
      if (n < 7) game.press('mood', n - 1)
      else game.press('stop', n - 2)
      return
    }
    const action = presses[code]
    if (!action) return
    // The guided walk starts with nothing held. A key that is still down would end it.
    if (action === 'tour' && !game.touring) held.clear()
    game.press(action)
  }
  const release = (code: string) => { held.delete(code) }
  function bind(canvas: Canvas) {
    let cursor: [number, number] | undefined
    const look = (dx: number, dy: number) => game.look(dx * 0.00237, dy * 0.00227)
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.code === 'Tab' || e.code === 'Space') e.preventDefault()
      key(e.code)
    })
    window.addEventListener('keyup', (e) => release(e.code))
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return
      if (e.button !== 0 && e.button !== 2) return
      game.take()
      cursor = [e.clientX, e.clientY]
      if (e.button === 0 && !document.pointerLockElement) {
        try {
          canvas.requestPointerLock?.()?.catch(() => {})
        } catch {}
      }
    })
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return
      if (!cursor || document.pointerLockElement) return
      look(e.clientX - cursor[0], e.clientY - cursor[1])
      cursor = [e.clientX, e.clientY]
    })
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement) look(e.movementX || 0, e.movementY || 0)
    })
    window.addEventListener('wheel', (e) => game.zoom(clamp(e.deltaY * 0.0026, -0.72, 0.72)))
    function lift(e: PointerEvent) {
      if (e.pointerType !== 'touch') cursor = undefined
    }
    window.addEventListener('pointerup', lift)
    window.addEventListener('pointercancel', lift)
    document.addEventListener('pointerlockchange', () => {
      cursor = undefined
    })
    window.addEventListener('blur', () => {
      held.clear()
      if (game.running) game.press('run')
      cursor = undefined
    })
  }
  return {
    key, release, bind,
    tap(code: string) {
      key(code)
      release(code)
    },
    /** What is held now. */
    sample() {
      const input = idle()
      for (const code of held) holds[code]!(input)
      return input
    },
  }
}
