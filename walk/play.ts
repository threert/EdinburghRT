// The player and the camera behind them. Nothing here knows a key, a canvas or a renderer: keyboard.ts and controls.ts
// say what is asked for, and camera.ts gives the view to three.js.
import { idle, type Action, type Input } from './actions.ts'
import { pace, strideLength, walkingSpeed, runningSpeed, type Player } from './locomotion.ts'
import type { District } from './district.ts'
import { forecast, duration } from './forecast.ts'
import { turnStick } from './sticks.ts'
import { clamp, deltaAngle, lerp, smoothstep } from './math.ts'
import { promenade } from './promenade.ts'

const { sin, cos, atan2, min, max, hypot, abs, exp } = Math
const initial = promenade(0)
const level = { pitch: -0.099, distance: 3.278, side: 0.413 }
type Stop = { name: string; x: number; y: number; yaw: number; angle: number; pitch?: number; distance?: number; side?: number }
const cathedral = { name: 'St Giles’ Cathedral', x: -42.4, y: 315.97, yaw: 3.427, angle: 0.431, pitch: 0.218, distance: 4.51 }
/** Where the walk can begin, and what the place is called. */
export const stops: Stop[] = [
  { name: 'Royal Mile', ...initial },
  { name: 'The arcade', x: -32.64, y: 302.67, yaw: 1.41, angle: 1.383 },
  { name: 'Parliament Square', x: -21.17, y: 308.19, yaw: 0.057, angle: 0.063 },
  { name: 'High Street', x: -30.52, y: 323.37, yaw: 0.23, angle: 0.325 },
  { name: 'Cathedral porch', x: 51.88, y: 333.01, yaw: 3.09, angle: 3.13 },
  cathedral,
  { name: 'Tron Kirk', x: -39.82, y: 315.92, yaw: 0.036, angle: 2.816, pitch: 0.083, distance: 4.21 },
  { name: 'The east end', x: 44.91, y: 311.2, yaw: -0.213, angle: 2.77, pitch: 0.108, distance: 4.268 },
  { name: 'The close', x: -45.26, y: 326.58, yaw: Math.PI / 2, angle: Math.PI / 2, pitch: -0.124, distance: 3.54, side: 0.297 },
]
export const locationCount = stops.length
type Obstructed = (x: number, y: number, clearance: number) => boolean
/** What one sees with: `yaw` from the axis x of the survey, `pitch` up, `fov` from bottom to top in degrees. */
export type View = { x: number; y: number; eye: number; yaw: number; pitch: number; range: number; fov: number }
const still = idle()
const wished = ({ x, y }: { x: number; y: number }) => x !== 0 || y !== 0
/** `frame` has the shape of the picture, width over height, as it is now. */
export function play(
  street: Pick<District, 'inside' | 'elevation'>,
  frame: { readonly aspect: number },
  obstructed: Obstructed = () => false,
  approach?: (x: number, y: number, clearance: number) => number,
) {
  const sky = forecast()
  const body: Player = {
    x: initial.x,
    y: initial.y,
    z: street.elevation(initial.x, initial.y),
    yaw: initial.yaw,
    speed: 0,
    cycle: 0,
    seconds: 0,
    facing: 0,
    tilt: 0,
    turn: 0,
    acceleration: 0,
    wind: 0,
    continuous: true,
  }
  const lens = { angle: initial.angle, pitch: initial.pitch, distance: initial.distance, side: initial.side }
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
  let busy = false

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
  function visit(index: number, levelStart = false) {
    takeControl()
    reset(index, levelStart)
  }
  function press(action: Action, n = 0) {
    switch (action) {
      case 'run':
        running = !running
        return
      case 'tour':
        if (tour >= 0) {
          takeControl()
        } else {
          reset()
          sky.start({ keepConditions })
          tour = 0
        }
        return
      case 'next':
        visit((stage + 1) % stops.length)
        return
      case 'previous':
        visit((stage + stops.length - 1) % stops.length)
        return
      case 'start':
        visit(0, true)
        return
      case 'restart':
        visit(0)
        return
      case 'stop':
        visit(n)
        return
      case 'distance':
        takeControl()
        atLandmark = false
        targetRange =
          targetRange > 3.8 ? level.distance : targetRange > 2.8 ? 1.68 : targetRange > 1.2 ? 0.84 : level.distance
        return
      case 'recentre':
        takeControl()
        atLandmark = false
        recentre = 0.75
        return
    }
    if (action === 'film') takeControl()
    // The westbound lane falls outside the cathedral shot in portrait.
    // Reframe only when calling a car from the untouched landmark view.
    if (action === 'car' && atLandmark && stops[stage] === cathedral && frame.aspect < 16 / 9) {
      lens.angle = lerp(-0.09, cathedral.angle, smoothstep(frame.aspect, 0.4, 16 / 9))
      cut = true
    }
    // HUD and companion buttons also work during the guided walk. Picking
    // a camera, a film preset or precise clock controls still exits it.
    if (action === 'weather' || action === 'night' || action === 'lights') keepConditions = true
    if (action === 'film' || action === 'mood') keepConditions = false
    if (!sky.press(action, n)) return
    // Freeze the camera with a stationary player. Otherwise the camera
    // arm springs back as soon as a passing car stops approaching.
    if (action === 'pause')
      holdView = sky.paused && !cut && speed === 0 && recentre <= 0 && abs(lens.distance - targetRange) < 0.001 && !busy
    if (action === 'mood' || action === 'dusk' || action === 'earlier' || action === 'later') takeControl()
  }
  /** Turns the view by angles, as a pointer does. */
  function look(right: number, down: number) {
    if (right === 0 && down === 0) return
    takeControl()
    recentre = 0
    atLandmark = false
    lens.angle -= right
    lens.pitch = clamp(lens.pitch - down, -0.972, 0.457)
  }
  function zoom(metres: number) {
    takeControl()
    atLandmark = false
    targetRange = clamp(targetRange + metres, 0.625, 5.77)
  }

  function steer(dt: number, input: Input) {
    const turn = turnStick(dt, input.look)
    lens.angle += turn.yaw - dt * 1.693 * input.turn.x
    lens.pitch = clamp(lens.pitch - dt * 1.135 * input.turn.y + turn.pitch, -0.972, 0.457)
    if (input.zoom) zoom(dt * input.zoom * 2.46)
    lens.distance = lerp(lens.distance, targetRange, 1 - exp(-dt * 8.77))
    lens.side = lerp(lens.side, 0.445, 1 - exp(-dt * 5.16))
    if (recentre > 0) {
      lens.angle += deltaAngle(lens.angle, body.yaw) * (1 - exp(-dt * 8.27))
      lens.pitch = lerp(lens.pitch, level.pitch, 1 - exp(-dt * 7.6))
      recentre -= dt
    }
    const f = -input.move.y,
      r = input.move.x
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
    const fast = running || input.run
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

  function place(dt: number, instant = false): View {
    const { x, y } = body
    const { angle, pitch, distance } = lens
    const u = cos(angle),
      v = sin(angle)
    const floor = (body.z = street.elevation(x, y))
    const reach = cos(pitch)
    eyeLevel = instant ? floor : lerp(eyeLevel, floor, 1 - exp(-dt * 12.42))
    const offset = lens.side * min(1, frame.aspect) * smoothstep(distance, 0.32, 3.352)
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
    const tilt = pitch - 0.137 * tight - atan2(h - eye, max(0.11, reach * boom))
    const fov =
      lerp(lerp(39, 49, wide), 58, tight) +
      smoothstep(body.speed, walkingSpeed, runningSpeed) * 3.15 +
      // Keep the walker in frame above the thumb controls on narrow phones.
      17 * smoothstep(1 - frame.aspect, 0, 0.56)
    return { x: cx, y: cy, eye: h + bob, yaw: angle, pitch: tilt, range: boom, fov }
  }

  function advance(delta: number, input: Input = still) {
    const dt = clamp(delta, 0, 0.25)
    const looks = wished(input.look)
    const frames = wished(input.turn) || input.zoom !== 0
    busy = wished(input.move) || looks || frames
    if (busy || input.hour) takeControl()
    if (looks || frames) atLandmark = false
    if (looks) recentre = 0
    const s = sky.advance(dt, input.hour)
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
    } else steer(dt, input)
    const travel = hypot(body.x - prevX, body.y - prevY)
    // A picture of no time shows somebody who walks as the one before it did.
    const metresPerSecond = dt ? travel / dt : lastSpeed
    if (dt > 0) {
      body.turn = lerp(body.turn, deltaAngle(prevYaw, body.yaw) / dt, 1 - exp(-dt * 8.4))
      body.acceleration = lerp(
        body.acceleration,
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
    advance, body, lens, press, look, zoom, take: takeControl, sky, place,
    get touring() { return tour >= 0 },
    /** The stop where the walk last began, from 0 to locationCount - 1. */
    get stage() { return stage },
    get running() { return running },
  }
}
