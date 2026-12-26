import { MathUtils, type PerspectiveCamera } from 'three/webgpu'
import { origin } from './scene.ts'
import { pace, walkingSpeed, runningSpeed, type Movement } from './locomotion.ts'
import { strideLength } from './gait.ts'
import type { District } from './district.ts'
import { forecast, duration } from './forecast.ts'
import type { TwinStickFrame } from '@threert/demo-kit'
import { turnStick } from './sticks.ts'
import { deltaAngle, promenade } from './promenade.ts'

const { sin, cos, atan2, min, max, hypot, abs, exp } = Math
const { smoothstep, clamp, lerp } = MathUtils
const movementKey = /^(Key[WASDQE]|Arrow)/
const initial = promenade(0)
const level = { pitch: -0.099, distance: 3.278, side: 0.413 }
type Stop = { x: number; y: number; yaw: number; angle: number; pitch?: number; distance?: number; side?: number }
const cathedral = { x: -42.4, y: 315.97, yaw: 3.427, angle: 0.431, pitch: 0.218, distance: 4.51 }
const stops: Stop[] = [
  initial,
  { x: -32.64, y: 302.67, yaw: 1.41, angle: 1.383 },
  { x: -21.17, y: 308.19, yaw: 0.057, angle: 0.063 },
  { x: -30.52, y: 323.37, yaw: 0.23, angle: 0.325 },
  { x: 51.88, y: 333.01, yaw: 3.09, angle: 3.13 },
  cathedral,
  { x: -39.82, y: 315.92, yaw: 0.036, angle: 2.816, pitch: 0.083, distance: 4.21 },
  { x: 44.91, y: 311.2, yaw: -0.213, angle: 2.77, pitch: 0.108, distance: 4.268 },
  { x: -45.26, y: 326.58, yaw: Math.PI / 2, angle: Math.PI / 2, pitch: -0.124, distance: 3.54, side: 0.297 },
]
export const locationCount = stops.length
type Obstructed = (x: number, y: number, clearance: number) => boolean
type Canvas = EventTarget & Partial<Pick<HTMLCanvasElement, 'requestPointerLock'>>
export function play(
  street: District,
  camera: PerspectiveCamera,
  obstructed: Obstructed = () => false,
  approach?: (x: number, y: number, clearance: number) => number,
) {
  const sky = forecast()
  const keys = new Set<string>()
  const body: Movement = {
    x: initial.x,
    y: initial.y,
    yaw: initial.yaw,
    speed: 0,
    cycle: 0,
    seconds: 0,
    continuous: true,
  }
  const lens = { angle: initial.angle, pitch: initial.pitch, distance: initial.distance, side: initial.side }
  const down = (code: string) => Number(keys.has(code))
  let tour = -1
  let keepConditions = false
  let running = false
  let speed = 0,
    stage = 0
  let boom = initial.distance
  let eyeLevel = street.elevation(body.x, body.y)
  let lift = 0
  let targetRange = initial.distance
  let lastSpeed = 0
  let recentre = 0
  let cut = true
  let holdView = false
  let atLandmark = true
  let cursor: [number, number] | undefined

  function reset(index = 0, levelStart = false) {
    stage = index
    running = false
    const mark = stops[stage]!
    Object.assign(body, {
      x: mark.x,
      y: mark.y,
      yaw: mark.yaw,
      speed: 0,
      cycle: 0,
      seconds: 0,
      turn: 0,
      acceleration: 0,
    })
    Object.assign(lens, {
      angle: mark.angle,
      pitch: mark.pitch ?? level.pitch,
      distance: mark.distance ?? level.distance,
      side: mark.side ?? level.side,
    })
    if (levelStart) Object.assign(lens, level, { angle: 0.071 })
    atLandmark = lens.pitch > 0
    targetRange = lens.distance
    eyeLevel = street.elevation(body.x, body.y)
    speed = lastSpeed = recentre = 0
    body.continuous = false
    boom = lens.distance
    cut = true
  }
  function takeControl() {
    holdView = false
    if (tour < 0) return
    atLandmark = false
    tour = -1
    sky.stop()
    speed = body.speed
    targetRange = lens.distance
  }
  function key(code: string) {
    keys.add(code)
    if (code === 'ToggleRun') {
      running = !running
      return
    }
    if (code === 'KeyM') {
      if (tour >= 0) {
        takeControl()
      } else {
        keys.clear()
        reset()
        sky.start({ keepConditions })
        tour = 0
      }
      return
    }
    if (code === 'PageUp') {
      takeControl()
      reset((stage + stops.length - 1) % stops.length)
      return
    }
    if (code === 'Home' || code === 'KeyR' || code === 'Tab' || /^Digit[789]$/.test(code)) {
      takeControl()
      const next =
        code === 'Tab' ? (stage + 1) % stops.length : code.startsWith('Digit') ? Number(code.slice(-1)) - 2 : 0
      reset(next, code === 'Home')
      return
    }
    if (code === 'KeyF') {
      takeControl()
      atLandmark = false
      targetRange =
        targetRange > 3.8 ? level.distance : targetRange > 2.8 ? 1.68 : targetRange > 1.2 ? 0.84 : level.distance
      return
    }
    if (code === 'KeyC') {
      takeControl()
      atLandmark = false
      recentre = 0.75
      return
    }
    if (code === 'Enter') takeControl()
    // The westbound lane falls outside the cathedral shot in portrait.
    // Reframe only when calling a car from the untouched landmark view.
    if (code === 'KeyH' && atLandmark && stops[stage] === cathedral && camera.aspect < 16 / 9) {
      lens.angle = lerp(-0.09, cathedral.angle, smoothstep(camera.aspect, 0.4, 16 / 9))
      cut = true
    }
    // HUD and companion buttons also work during the guided walk. Picking
    // a camera, a film preset or precise clock controls still exits it.
    if (code === 'KeyX' || code === 'KeyN' || code === 'KeyL') keepConditions = true
    if (code === 'Enter' || /^Digit[1-6]$/.test(code)) keepConditions = false
    if (sky.key(code)) {
      // Freeze the camera with a stationary player. Otherwise the camera
      // arm springs back as soon as a passing car stops approaching.
      if (code === 'Space' || code === 'KeyP') {
        holdView = sky.paused && !cut && speed === 0 && recentre <= 0 &&
          abs(lens.distance - targetRange) < 0.001 && ![...keys].some((key) => movementKey.test(key))
      }
      if (/^(Digit[1-6]|Key[JKT]|BracketLeft|BracketRight)$/.test(code)) takeControl()
      return
    }
    if (movementKey.test(code)) takeControl()
    if (/^(Key[QE]|Arrow)/.test(code)) atLandmark = false
  }
  function look(dx: number, dy: number) {
    if (dx === 0 && dy === 0) return
    takeControl()
    recentre = 0
    atLandmark = false
    lens.angle -= dx * 0.00237
    lens.pitch = clamp(lens.pitch - dy * 0.00227, -0.972, 0.457)
  }
  function zoom(amount: number) {
    takeControl()
    atLandmark = false
    targetRange = clamp(targetRange + amount, 0.625, 5.77)
  }
  function release(code: string) {
    keys.delete(code)
    sky.release(code)
  }
  function tap(code: string) {
    key(code)
    release(code)
  }
  function bind(canvas: Canvas) {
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
      takeControl()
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
    window.addEventListener('wheel', (e) => zoom(clamp(e.deltaY * 0.0026, -0.72, 0.72)))
    function lift(e: PointerEvent) {
      if (e.pointerType !== 'touch') cursor = undefined
    }
    window.addEventListener('pointerup', lift)
    window.addEventListener('pointercancel', lift)
    document.addEventListener('pointerlockchange', () => {
      cursor = undefined
    })
    window.addEventListener('blur', () => {
      keys.clear()
      running = false
      sky.blur()
      cursor = undefined
    })
  }

  function steer(dt: number, frame?: TwinStickFrame) {
    const turn = turnStick(dt, frame?.look)
    lens.angle += dt * 1.693 * (down('ArrowLeft') - down('ArrowRight')) + turn.yaw
    lens.pitch = clamp(lens.pitch + dt * (down('ArrowUp') - down('ArrowDown')) * 1.135 + turn.pitch, -0.972, 0.457)
    const push = down('KeyQ') - down('KeyE') + Number(!!frame?.held('down')) - Number(!!frame?.held('up'))
    if (push) zoom(dt * push * 2.46)
    lens.distance = lerp(lens.distance, targetRange, 1 - exp(-dt * 8.77))
    lens.side = lerp(lens.side, 0.445, 1 - exp(-dt * 5.16))
    if (recentre > 0) {
      lens.angle += deltaAngle(lens.angle, body.yaw) * (1 - exp(-dt * 8.27))
      lens.pitch = lerp(lens.pitch, level.pitch, 1 - exp(-dt * 7.6))
      recentre -= dt
    }
    const f = down('KeyW') - down('KeyS') - (frame?.move.y ?? 0),
      r = down('KeyD') - down('KeyA') + (frame?.move.x ?? 0)
    const amount = min(1, hypot(f, r))
    const forward = amount > 0
    // On foot, ease the low establishing shot up to shoulder height.
    // A manual look or zoom always takes priority.
    if (atLandmark && (forward || targetRange === level.distance)) {
      targetRange = level.distance
      lens.pitch = lerp(lens.pitch, level.pitch, 1 - exp(-dt * 2.03))
      if (Math.abs(lens.pitch - level.pitch) < 0.001) atLandmark = false
    }
    const desired = forward ? lens.angle + atan2(-r, f) : body.yaw
    const angle = deltaAngle(body.yaw, desired)
    body.yaw += clamp(angle * (1 - exp(-dt * 13.9)), -dt * 6.58, dt * 6.58)
    const fast = down('ShiftLeft') || down('ShiftRight') || running || frame?.held('r2')
    const target = amount * (fast ? pace.run : pace.walk) * clamp(1.39 - 0.6 * abs(angle), 0.09, 1)
    speed = lerp(speed, target, 1 - exp(-dt * (forward ? 8.1 : 13.7)))
    if (speed < 0.015) speed = 0
    const steps = max(1, Math.ceil((speed * dt) / 0.046)),
      d = (speed * dt) / steps
    const dx = d * cos(body.yaw),
      dy = d * sin(body.yaw)
    for (let n = 0; n < steps && d > 0; n++) {
      const a = body.x,
        b = body.y,
        h = street.elevation(a, b)
      const can = (x: number, y: number) =>
        street.inside(x, y, 0.415) && !obstructed(x, y, 0.29) && abs(street.elevation(x, y) - h) < 0.237
      if (can(a + dx, b + dy)) {
        body.x += dx
        body.y += dy
      } else if (can(a + dx, b)) body.x += dx
      else if (can(a, b + dy)) body.y += dy
    }
  }

  function place(dt: number, instant = false) {
    const { x, y } = body
    const { angle, pitch, distance } = lens
    const u = cos(angle),
      v = sin(angle)
    const floor = street.elevation(x, y)
    const reach = cos(pitch)
    eyeLevel = instant ? floor : lerp(eyeLevel, floor, 1 - exp(-dt * 12.42))
    const offset = lens.side * min(1, camera.aspect) * smoothstep(distance, 0.32, 3.352)
    const footX = -reach * u + (v * offset) / distance,
      footY = -reach * v - (u * offset) / distance
    // Test the entire spring arm. Collapse immediately on obstruction
    // and release gradually once the player has cleared the corner.
    // Sample the endpoint as well as the arm. A fixed minimum length
    // pushes the eye behind the wall when the player turns in a corner.
    const steps = Math.ceil(distance / 0.047)
    let available = distance
    // Start retracting before a wide car reaches the shoulder camera.
    const lookAhead = 1.18
    let predicted = distance
    for (let i = 1; i <= steps; i++) {
      const d = (distance * i) / steps
      const cx = x + footX * d,
        cy = y + footY * d
      if (!street.inside(cx, cy, 0.115) || obstructed(cx, cy, 0.167)) {
        available = (distance * (i - 1)) / steps
        break
      }
      if (approach && !sky.paused) {
        const time = approach(cx, cy, 0.167)
        if (time < lookAhead) {
          const clear = (distance * (i - 1)) / steps
          predicted = min(predicted, lerp(clear, distance, smoothstep(time, 0.13, lookAhead)))
        }
      }
    }
    // Anticipate a crossing so a passing car cannot snap a wide shot to a
    // headshot. Rate-limit recovery while keeping the hard wall limit intact.
    const goal = min(available, predicted)
    const rate = goal < boom ? 21 : 5.82
    boom = instant ? goal : min(available, boom + dt * 4.4, lerp(boom, goal, 1 - exp(-dt * rate)))
    // A short arm would put the camera inside the helmet. Lift the
    // viewpoint over the crown and ease back to normal portrait framing.
    const wide = smoothstep(boom, 0.62, 3.22)
    const tight = 1 - smoothstep(boom, 0.36, 0.85)
    const focus = lerp(1.738, 1.195, wide)
    const cx = x + footX * boom,
      cy = y + footY * boom
    const head = eyeLevel + focus
    // The helmet sits ahead of the pelvis. Keep its crown in the lower
    // part of the view as the camera swings from the back to the front.
    const depth = max(0.105, reach * boom + 0.11 * cos(body.yaw - angle))
    const above = floor + 1.975 + depth * (0.458 - min(0, pitch + 0.15))
    const eye = lerp(head - boom * sin(pitch), above, tight)
    // Looking down a flight of steps, the tread under the camera can
    // occlude the feet. Ease the boom up with the grade while keeping
    // its focus on the player. Ignore kerbs and ordinary street slopes.
    const behind = street.elevation(cx, cy)
    const rise = max(0, behind - floor - 0.265) * wide * 0.85
    lift = instant ? rise : lerp(lift, rise, 1 - exp(-dt * (rise > lift ? 11 : 5)))
    const h = max(behind + 0.247, eye + lift * wide)
    const bob = 0.008 * sin(body.cycle * 4 * Math.PI + 0.372) * smoothstep(body.speed, 0, walkingSpeed)
    camera.position.set(cx - origin[0], h + bob - origin[2], origin[1] - cy)
    const tilt = pitch - 0.137 * tight - atan2(h - eye, max(0.11, reach * boom))
    camera.rotation.set(tilt, angle - Math.PI / 2, 0, 'YXZ')
    camera.fov = lerp(lerp(39, 49, wide), 58, tight) + smoothstep(body.speed, walkingSpeed, runningSpeed) * 3.15
    // Keep the walker in frame above the thumb controls on narrow phones.
    camera.fov += 17 * smoothstep(1 - camera.aspect, 0, 0.56)
    camera.updateProjectionMatrix()
    return { x: cx, y: cy, eye: h + bob, yaw: angle, pitch: tilt, range: boom, fov: camera.fov }
  }

  function advance(delta: number, frame?: TwinStickFrame) {
    const dt = clamp(delta, 0, 0.25)
    if (frame) {
      if (frame.move.x || frame.move.y || frame.look.x || frame.look.y || frame.held('up') || frame.held('down'))
        takeControl()
      if (frame.look.x || frame.look.y) {
        atLandmark = false
        recentre = 0
      }
    }
    const s = sky.advance(dt)
    if ((tour >= 0 || holdView) && sky.paused && !cut) {
      body.continuous = true
      return { s, body, view: place(0), tour, restart: false }
    }
    const prevX = body.x,
      prevY = body.y,
      prevYaw = body.yaw
    if (tour >= 0) {
      if (!sky.paused) tour = min(duration, tour + dt)
      const { x, y, yaw, angle, pitch, distance, side } = promenade(tour)
      Object.assign(body, { x, y, yaw })
      Object.assign(lens, { angle, pitch, distance, side })
      if (tour === duration) takeControl()
    } else steer(dt, frame)
    const travel = hypot(body.x - prevX, body.y - prevY)
    const metresPerSecond = dt ? travel / dt : 0
    if (dt > 0) {
      body.turn = lerp(body.turn ?? 0, deltaAngle(prevYaw, body.yaw) / dt, 1 - exp(-dt * 8.4))
      body.acceleration = lerp(
        body.acceleration ?? 0,
        clamp((metresPerSecond - lastSpeed) / dt, -6, 6),
        1 - exp(-dt * 10.5),
      )
    }
    lastSpeed = metresPerSecond
    body.speed = metresPerSecond
    body.cycle += travel / strideLength(metresPerSecond)
    body.facing = sin(deltaAngle(body.yaw, lens.angle)) * 0.338
    body.tilt = -lens.pitch
    // Hold the idle pose when comparing lamps from a fixed position.
    // The player can still walk and inspect the scene with time stopped.
    if (!sky.paused || metresPerSecond > 0) body.seconds += dt
    body.wind = 0.08 + 0.58 * s.rain
    body.continuous = !cut
    const view = place(dt, cut)
    const restart = cut
    cut = false
    return { s, body, view, tour, restart }
  }
  return {
    advance, body, lens, key, tap, look, release, bind, sky, place,
    get touring() { return tour >= 0 },
    /** The stop where the walk last began, from 0 to locationCount - 1. */
    get stage() { return stage },
    get running() { return running },
  }
}
