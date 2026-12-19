import { MathUtils, type PerspectiveCamera } from 'three/webgpu'
import { origin } from './scene.ts'
import type { TwinStickFrame, TwinStickOptions } from '@threert/demo-kit'
import { nextButton, runButton, turnStick } from '../walk/sticks.ts'
import { parseGrid, read } from './assets.ts'

export interface Pose {
  x: number
  y: number
  eye: number
  yaw: number
  pitch: number
  flying: boolean
  collision: boolean
  locked: boolean
}

type LookSurface = EventTarget & Partial<Pick<HTMLCanvasElement, 'requestPointerLock'>>

export async function installNavigation(camera: PerspectiveCamera, canvas: LookSurface) {
  const grid = parseGrid(await read('ground.json'))
  const heightmap = new Float32Array(await read('ground.bin'))

  function surfaceHeight(x: number, y: number): number {
    const i = Math.round((x - grid.ox) * grid.scale),
      j = Math.round((y - grid.oy) * grid.scale)
    return i < 0 || j < 0 || i >= grid.width || j >= grid.height
      ? 0
      : (heightmap[i + j * grid.width] ?? 0)
  }
  // Paving elevation is independent of obstacle masks. Missing geometry is never a barrier.
  const paving = parseGrid(await read('paving-height.json'))
  const levels = new Uint16Array(await read('paving-height.bin'))
  function pavingHeight(x: number, y: number): number {
    const i = Math.round((x - paving.ox) * paving.scale),
      j = Math.round((y - paving.oy) * paving.scale)
    if (i < 0 || j < 0 || i >= paving.width || j >= paving.height) return 0
    const code = levels[i + j * paving.width]
    return code ? 70 + code * 0.001 : 0
  }
  let collision = false
  let groundZ: number
  const spawns = [
    [-46.58, 317.61, 0.338, 0.228],
    [-28, 318, 0.82, 0.39],
    [0, 315, 1.43, 0.26],
    [30, 312, 2.68, 0.18],
    [49, 331, 2.98, 0.27],
    [-28, 331, 0.16, 0.36],
    [-44, 315, -0.99, 0.12],
  ] as const
  let x: number, y: number, eye: number, yaw: number, pitch: number
  let flying = false
  let running = false
  let viewpoint = 0
  const keys = new Set<string>()
  const clamp = MathUtils.clamp
  function reset(index = 0) {
    viewpoint = spawns[index] ? index : 0
    const spawn = spawns[index] ?? spawns[0]
    ;[x, y, yaw, pitch] = spawn
    flying = running = false
    keys.clear()
    const h = surfaceHeight(x, y)
    if (!h) throw Error('Bad starting position')
    groundZ = h
    eye = h + 1.68
    locate()
    console.log('WALK spawn', index + 1, x, y, eye)
  }
  function locate() {
    camera.position.set(x - origin[0], eye - origin[2], origin[1] - y)
    camera.rotation.set(pitch, yaw - Math.PI / 2, 0, 'YXZ')
  }
  function look(dx: number, dy: number) {
    yaw -= dx * 0.0023
    pitch = clamp(pitch - dy * 0.0023, -1.54, 1.54)
  }

  function jump(by: number) {
    reset((viewpoint + by + spawns.length) % spawns.length)
  }
  const controls: TwinStickOptions = {
    onPress(button) {
      if (button === 'a' || button === 'r1') jump(1)
      if (button === 'l1') jump(-1)
      if (button === 'b' || button === 'select') reset()
    },
    touch: {
      left: runButton(() => { running = !running }, () => running),
      right: { label: 'Reset', icon: 'M3 4v6h6M3 10a9 9 0 1 1 1 7', run: () => reset() },
      bottom: [
        { label: 'Prev', icon: 'M19 4v16L7 12zM4 4v16', run: () => jump(-1) },
        nextButton(() => jump(1)),
      ],
    },
  }

  let drag: [number, number] | null = null
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  window.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'touch') return
    if (ev.button !== 0 && ev.button !== 2) return
    drag = [ev.clientX, ev.clientY]
    if (ev.button === 0 && !document.pointerLockElement) {
      try {
        canvas.requestPointerLock?.()?.catch(() => {})
      } catch {}
    }
  })
  window.addEventListener('pointermove', (ev) => {
    if (ev.pointerType === 'touch' || document.pointerLockElement || !drag) return
    look(ev.clientX - drag[0], ev.clientY - drag[1])
    drag = [ev.clientX, ev.clientY]
  })
  window.addEventListener('mousemove', (ev) => {
    if (document.pointerLockElement) look(ev.movementX || 0, ev.movementY || 0)
  })
  window.addEventListener('pointerup', () => (drag = null))
  document.addEventListener('pointerlockchange', () => {
    drag = null
    keys.clear()
  })
  window.addEventListener('blur', () => {
    keys.clear()
    drag = null
    running = false
  })
  window.addEventListener('keydown', (ev) => {
    keys.add(ev.code)
    if (ev.repeat) return
    if (ev.code === 'KeyR' || ev.code === 'Home') reset()
    if (/^Digit[1-7]$/.test(ev.code)) reset(Number(ev.code.slice(-1)) - 1)
    if (ev.code === 'KeyC') {
      collision = !collision
      if (collision && !surfaceHeight(x, y)) reset()
      console.log('WALK collision', collision)
    }
    if (ev.code === 'KeyF') {
      if (!flying && !ev.ctrlKey) flying = true
      else if (!collision || surfaceHeight(x, y)) flying = false
      else reset()
    }
  })
  window.addEventListener('keyup', (ev) => keys.delete(ev.code))
  function down(k: string) {
    return keys.has(k) ? 1 : 0
  }
  function advanceWalker(dt: number, frame?: TwinStickFrame) {
    const turn = turnStick(dt, frame?.look)
    yaw += (down('ArrowLeft') - down('ArrowRight')) * dt * 1.65 + turn.yaw
    pitch = clamp(pitch + (down('ArrowUp') - down('ArrowDown')) * dt * 1.18 + turn.pitch, -1.54, 1.54)
    const f = down('KeyW') - down('KeyS') - (frame?.move.y ?? 0),
      r = down('KeyD') - down('KeyA') + (frame?.move.x ?? 0)
    const run = down('ShiftLeft') || down('ShiftRight') || running || frame?.held('r2')
    const speed =
      ((flying ? (run ? 15 : 6) : run ? 6.2 : 2.65) * dt) / Math.max(1, Math.hypot(f, r))
    const dx = (Math.cos(yaw) * f + Math.sin(yaw) * r) * speed
    const dy = (Math.sin(yaw) * f - Math.cos(yaw) * r) * speed
    if (!collision) {
      x += dx
      y += dy
      const h = pavingHeight(x, y)
      if (h) groundZ = h
      if (flying) {
        eye = Math.max(
          groundZ + 0.4,
          eye + speed * ((down('KeyE') || down('Space')) - (down('KeyQ') || down('ControlLeft'))),
        )
      } else {
        eye += (groundZ + 1.68 - eye) * (1 - Math.exp(-dt * 19))
      }
    } else if (flying) {
      x += dx
      y += dy
      eye = Math.max(
        84,
        surfaceHeight(x, y) + 0.4,
        eye + speed * ((down('KeyE') || down('Space')) - (down('KeyQ') || down('ControlLeft'))),
      )
    } else {
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.045))
      for (let k = 0; k < n; k++) {
        let h = surfaceHeight(x, y),
          next = surfaceHeight(x + dx / n, y)
        if (next && Math.abs(h - next) < 0.36) {
          x += dx / n
          h = next
        }
        next = surfaceHeight(x, y + dy / n)
        if (next && Math.abs(h - next) < 0.36) y += dy / n
      }
      eye += (surfaceHeight(x, y) + 1.68 - eye) * (1 - Math.exp(-dt * 19))
    }
    locate()
  }

  reset()
  return {
    controls,
    advanceWalker,
    pose(): Pose {
      return { x, y, eye, yaw, pitch, flying, collision, locked: !!document.pointerLockElement }
    },
  }
}
