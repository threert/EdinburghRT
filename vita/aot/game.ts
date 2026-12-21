// This entry and the browser both run walk/play.ts. Rendering, the controller
// and the sampled city are platform boundaries. All positions stay Z-up.
import { PerspectiveCamera } from 'three/webgpu'
import { vita } from './wasi.ts'
import { pass } from './crowd.ts'
import { play, locationCount } from '../../walk/play.ts'
import { motor, taxi, courier } from '../../walk/traffic.ts'
import { cast, pathOf } from '../../walk/footpath.ts'
import { strideLength } from '../../walk/gait.ts'
import { courtFloor } from '../../walk/close-grade.ts'
import { solarVector, site } from '../../walk/daylight.ts'

const street = {
  inside: vita.inside,
  clear: (x: number, y: number) => vita.inside(x, y, 0),
  elevation: (x: number, y: number) => courtFloor(x, y) ?? vita.elevation(x, y),
}
const camera = new PerspectiveCamera(49, 960 / 544)
const cab = motor(street, taxi, -22.12)
const van = motor(street, courier, -124)
const state = new Float32Array(48 + 16 * 6)
const meetings = cast.map(() => ({ side: 0 }))
let cx = -22.12,
  cy = 313,
  vx = -124,
  vy = 320
function blocked(x: number, y: number, r: number) {
  if (Math.abs(x - cx) < 3.4 && Math.abs(y - cy) < 2 && cab.obstructed(x, y, r)) return true
  if (Math.abs(x - vx) < 3.4 && Math.abs(y - vy) < 2 && van.obstructed(x, y, r)) return true
  if (r > 0.2) {
    for (let i = 48; i < state.length; i += 6) {
      const dx = x - state[i]!,
        dy = y - state[i + 1]!
      if (state[i + 2]! > 0 && dx * dx + dy * dy < (0.239 + r) * (0.239 + r)) return true
    }
  }
  return false
}
function approach(x: number, y: number, r: number) {
  return Math.min(
    Math.abs(x - cx) < 15 ? cab.approach(x, y, r) : Infinity,
    Math.abs(x - vx) < 13 ? van.approach(x, y, r) : Infinity,
  )
}
// The bridge consumes the returned pose. Three's renderer does not run here.
const game = play(street, camera, blocked, approach)
let held = 0,
  previous = -1,
  stage = 0,
  clock = -1,
  mood = 0
const frame = {
  move: { x: 0, y: 0 },
  look: { x: 0, y: 0 },
  held: (button: string) => !!(held & (button === 'up' ? 16 : button === 'down' ? 64 : 512)),
}
function writeMotor(i: number, m: ReturnType<typeof cab.advance>) {
  state[i] = m.x
  state[i + 1] = m.y
  state[i + 2] = m.z
  state[i + 3] = m.yaw
  state[i + 4] = m.pitch
  state[i + 5] = m.roll
  state[i + 6] = m.spin
  state[i + 7] = m.braking ? 1 : 0
}
function tick(dt: number, buttons: number, lx: number, ly: number, rx: number, ry: number, jump: number) {
  if (jump > 0) {
    game.tap('KeyR')
    stage = 0
    for (let j = 1; j < jump; j++) {
      game.tap('Tab')
      stage++
    }
    held = 0
  }
  const edge = buttons & ~held
  held = buttons
  const shift = (buttons & 512) !== 0
  if (edge & 8) game.tap('Space')
  if (edge & 32) {
    game.tap('Tab')
    stage = (stage + 1) % locationCount
  }
  if (edge & 128) {
    game.tap('PageUp')
    stage = (stage + locationCount - 1) % locationCount
  }
  if (edge & 256) game.tap(shift ? 'Digit0' : 'KeyL')
  if (edge & 4096) {
    if (shift) {
      const preset = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6']
      game.tap(preset[mood]!)
      mood = (mood + 1) % 6
    } else game.tap('KeyN')
  }
  if (edge & 8192) game.tap(shift ? 'KeyH' : 'KeyC')
  if (edge & 16384) {
    if (shift) game.tap('Enter')
    if (!game.touring) stage = 0
    game.tap('KeyM')
  }
  if (edge & 32768) game.tap(shift ? 'KeyU' : 'KeyX')
  if (edge & 65536) {
    game.tap('KeyR')
    stage = 0
  }
  if (edge & 131072) game.tap('KeyF')
  if (edge & 262144) game.tap('Digit1')
  if (edge & 524288) game.tap('Digit6')
  if (edge & 1048576) game.tap('Digit3')
  if (edge & 2097152) game.tap('Digit4')
  if (edge & 4194304) game.tap('Digit5')
  frame.move.x = lx
  frame.move.y = ly
  frame.look.x = rx
  frame.look.y = ry
  const { s, body: b, view: v, tour } = game.advance(dt, frame)
  state[0] = v.x
  state[1] = v.y
  state[2] = v.eye
  state[3] = v.yaw
  state[4] = v.pitch
  state[5] = v.fov
  state[6] = b.x
  state[7] = b.y
  state[8] = street.elevation(b.x, b.y)
  state[9] = b.yaw
  state[10] = b.speed
  state[11] = b.cycle
  state[12] = b.seconds
  state[13] = b.turn ?? 0
  state[14] = b.facing ?? 0
  state[15] = b.tilt ?? 0
  state[16] = s.hour
  state[17] = s.rain
  state[18] = s.wet
  state[19] = s.cover ?? 0
  state[20] = s.street
  state[21] = s.lamp ? 1 : 0
  state[22] = s.seconds
  state[23] = tour
  state[24] = stage
  state[25] = s.headlights ? 1 : 0
  state[26] = game.sky.paused ? 1 : 0
  const sun = solarVector(site.latitude, site.declination, s.hour, undefined, site.heading)
  state[27] = sun.x
  state[28] = -sun.z
  state[29] = sun.y
  state[30] = v.range
  state[31] = b.acceleration ?? 0
  const delta = s.seconds - previous
  const reset = delta < 0 || delta > 0.25 || previous < 0
  if (reset || Math.abs(s.traffic - ((clock + delta) % 18)) > 0.0001) cab.reset(80 - s.traffic * taxi.cruise)
  if (reset) van.reset(-124)
  previous = s.seconds
  clock = s.traffic
  const a = cab.advance(reset ? 0 : delta, b),
    d = van.advance(reset ? 0 : delta, b)
  cx = a.x
  cy = a.y
  vx = d.x
  vy = d.y
  writeMotor(32, a)
  writeMotor(40, d)
  for (let i = 0; i < cast.length; i++) {
    const person = cast[i]!,
      meet = meetings[i]!,
      k = 48 + i * 6
    if (reset) meet.side = 0
    const p = pathOf(person, s.seconds, b, street, meet)
    const scale = 1 + 0.036 * Math.sin(i * 13.64)
    state[k] = p.x
    state[k + 1] = p.y
    state[k + 2] = street.elevation(p.x, p.y)
    state[k + 3] = p.yaw
    state[k + 4] = p.travel / (strideLength((person.opposite ? 1.114 : 1.234) / scale) * scale) + 0.274 * i
    state[k + 5] = person.canopy === undefined ? 0 : Math.max(0, Math.min(1, (s.rain - person.delay - 0.052) / 0.563))
  }
  pass(state, street, meetings, dt, reset || jump > 0)
  vita.emit(state)
}
vita.register(tick)
