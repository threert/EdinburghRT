import type { Action } from './actions.ts'
import { clamp, lerp, smoothstep as ramp } from './math.ts'
import { altitude, streetPower } from './site.ts'
import { still, type Moment } from './relight.ts'

export const duration = 57
type Weather = { hour: number; rain: number; wet: number; cover: number }
const daylight = { hour: 13.24, rain: 0, wet: 0, cover: 0 }
const rain = { rain: 0.94, wet: 1, cover: 1 }
const clear = { rain: 0, wet: 0, cover: 0 }
const after = { rain: 0, wet: 0.855, cover: 0.067 }
export const moods: Weather[] = [
  daylight,
  { hour: 14.78, cover: 0.96, rain: 0, wet: 0.08 },
  { hour: 15.71, ...rain },
  { hour: 16.51, ...after },
  { hour: 18.58, ...after },
  { hour: 20.11, ...after },
]

export function passage(seconds: number): Weather {
  const t = clamp(seconds, 0, duration)
  const at = (a: number, b: number) => ramp(t, a, b)
  return {
    hour:
      daylight.hour +
      2.02 * at(1, 15) +
      0.62 * at(15, 25) +
      0.52 * at(25, 32) +
      0.32 * at(32, 40) +
      1.71 * at(40, 49) +
      1.68 * at(49, duration),
    cover: 0.97 * at(10.5, 18) * (1 - at(24.6, 31.8)) + 0.08 * at(25, 32),
    rain: 0.948 * at(15.8, 19.6) * (1 - at(24.1, 29.4)),
    wet: at(16.9, 22.4) - 0.174 * at(31, 54),
  }
}

export function forecast() {
  const state: Moment = {
    ...still(16.44),
    wet: 0,
    rain: 0,
    cover: 0,
    street: 0,
    lamp: false,
    headlights: false,
    traffic: 11.04,
  }
  let goal = { hour: state.hour, ...clear }
  let weather = 0
  let film = -1
  let paused = false
  let source: boolean | undefined
  let banks: boolean | undefined
  let beams: boolean | undefined
  let traffic = state.traffic
  function stop() {
    if (film >= 0) {
      goal = { hour: state.hour, cover: state.cover, rain: state.rain, wet: state.wet }
      weather = state.rain > 0.05 ? 1 : state.wet > 0.41 ? 2 : 0
      film = -1
    }
  }
  function lighting() {
    const power = streetPower(state.hour)
    state.street = banks === undefined ? power : Number(banks)
    state.lamp = source ?? power > 0.175
    state.headlights = beams ?? (altitude(state.hour) < 0.115 || state.rain > 0.32)
  }
  function start({ keepConditions = false } = {}) {
    paused = false
    // A player can follow the route in their own weather. The default
    // walkthrough and recorded light study still run the scripted sky.
    if (keepConditions) {
      stop()
      return
    }
    source = banks = beams = undefined
    film = 0
    traffic = 10.37
    state.seconds = 0
    state.traffic = traffic
    state.porch = 3
    Object.assign(state, passage(0))
    lighting()
  }
  function seek(hour: number) {
    stop()
    source = banks = undefined
    goal.hour = clamp(hour, 7, 22.5)
    if (paused) state.hour = goal.hour
  }
  /** Whether it was for the sky, the lamps or the clock. */
  function press(action: Action, n = 0) {
    switch (action) {
      case 'film':
        start()
        return true
      case 'pause':
        paused = !paused
        return true
      case 'gi':
        state.gi = !state.gi
        return true
      case 'reflections':
        state.reflections = !state.reflections
        return true
      case 'arcade':
        source = !state.lamp
        lighting()
        return true
      case 'lights':
        source = banks = !(state.lamp || state.street > 0.25)
        lighting()
        return true
      case 'streetlights':
        banks = !(state.street > 0.25)
        lighting()
        return true
      case 'porch':
        state.porch = (state.porch + 1) % 4
        return true
      case 'headlights':
        beams = !state.headlights
        lighting()
        return true
      case 'car':
        traffic = 6.28
        state.traffic = traffic
        beams = true
        lighting()
        return true
      case 'earlier':
      case 'later':
        stop()
        seek(goal.hour + (action === 'earlier' ? -0.25 : 0.25))
        return true
      case 'night':
        seek(altitude(film >= 0 ? state.hour : goal.hour) < 0 ? daylight.hour : moods[5]!.hour)
        return true
      case 'dusk':
        seek(moods[4]!.hour)
        return true
      case 'weather':
        stop()
        weather = (weather + 1) % 3
        Object.assign(goal, weather === 1 ? rain : weather === 2 ? after : clear)
        break
      case 'mood':
        stop()
        source = banks = beams = undefined
        goal = { ...moods[n]! }
        weather = goal.rain > 0 ? 1 : goal.wet > 0.45 ? 2 : 0
        break
      default:
        return false
    }
    if (paused) Object.assign(state, goal)
    return true
  }
  /** `wind` turns the clock: 1 forward, -1 back. */
  function advance(dt: number, wind = 0) {
    if (wind) seek(goal.hour + dt * wind * 0.91)
    if (!paused) {
      state.seconds += dt
      traffic = (traffic + dt) % 18
      state.traffic = traffic
      if (film >= 0) {
        film = Math.min(film + dt, duration)
        Object.assign(state, passage(film))
        if (film === duration) stop()
      } else {
        const follow = (v: number, t: number, rate: number) =>
          Math.abs(t - v) < 0.0001 ? t : lerp(v, t, 1 - Math.exp(-dt * rate))
        state.hour = follow(state.hour, goal.hour, 1.36)
        state.cover = follow(state.cover, goal.cover, 1.56)
        state.rain = follow(state.rain, goal.rain, 1.46)
        state.wet = follow(state.wet, goal.wet, 0.79)
      }
    }
    lighting()
    return state
  }
  return {
    advance,
    press,
    start,
    stop,
    state,
    get night() {
      return altitude(film >= 0 ? state.hour : goal.hour) < 0
    },
    get paused() {
      return paused
    },
    get elapsed() {
      return film
    },
  }
}
