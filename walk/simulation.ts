// The whole walk without its picture: the player and the camera, the weather and the light, the cars and the people.
// It imports nothing that draws and knows no device, so it runs in a browser, in node and compiled ahead of time alike.
// Whoever draws the walk calls `advance` once a frame and shows `state`.
import type { Input } from './actions.ts'
import { crowd } from './crowd.ts'
import type { District } from './district.ts'
import { headroom } from './headroom.ts'
import { fixtures, lightLamps } from './lamps.ts'
import type { Player } from './locomotion.ts'
import { play } from './play.ts'
import type { Moment } from './relight.ts'
import { clearSky, paintSky } from './sky.ts'
import { traffic } from './traffic.ts'

/** What the walk asks of the ground. */
export type Ground = Pick<District, 'inside' | 'elevation'>

/** Everybody else in the street. */
export function town(street: Ground) {
  const { cars, ...drive } = traffic(street)
  const { people, ...walk } = crowd(street)
  return {
    cars, people,
    advance(moment: Pick<Moment, 'seconds' | 'traffic' | 'rain'>, player: { x: number; y: number }, dt: number, cut = false, clock = moment.seconds) {
      const jump = drive.advance(moment, player)
      walk.advance(clock, moment.rain, player, dt, jump, cut)
    },
    /** The camera arm (a small `r`) goes through people and not through cars. */
    blocked: (x: number, y: number, r: number) => drive.obstructed(x, y, r) || (r > 0.2 && walk.obstructed(x, y, r)),
    approach: drive.approach,
  }
}

/** `frame` has the shape of the picture, width over height, as it is now. */
export function simulate(street: Ground, frame: { readonly aspect: number } = { aspect: 16 / 9 }) {
  const { cars, people, ...others } = town(street)
  const game = play(street, frame, others.blocked, others.approach)
  const rise = headroom()
  /** Numbers, booleans, and objects and arrays of them. Its shape never changes. */
  const state = {
    camera: game.place(0, true),
    player: game.body,
    weather: game.sky.state,
    sky: paintSky(clearSky(), game.sky.state),
    /** How much of its power each of the `fixtures` (lamps.ts) has. */
    lamps: lightLamps(fixtures.map(() => 0), game.sky.state),
    cars,
    people,
    /** Seconds into the guided walk, or -1. */
    tour: -1,
    /** Where the walk last began: 0 to locationCount - 1. */
    stop: 0,
    paused: false,
  }
  /** Returns whether the picture starts anew. `review` sets somebody up for a picture (tools/). */
  function advance(dt: number, input?: Input, review?: { body?: Partial<Player>; pedestrians?: number }) {
    const { s, body, view, tour, restart } = game.advance(dt, input)
    if (review?.body) Object.assign(body, review.body)
    others.advance(s, body, dt, restart, review?.pedestrians)
    rise(view, body, people, s.seconds, dt, restart)
    Object.assign(state.camera, view)
    paintSky(state.sky, s)
    lightLamps(state.lamps, s)
    state.tour = tour
    state.stop = game.stage
    state.paused = game.sky.paused
    return restart
  }
  return { state, advance, game, press: game.press }
}
export type Walk = ReturnType<typeof simulate>
export type State = Walk['state']
