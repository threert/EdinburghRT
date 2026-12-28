import assert from 'node:assert/strict'
import test from 'node:test'
import { cast, pathOf } from '../walk/footpath.ts'
import { encounters, type Person } from '../walk/crowd.ts'
import { smoothstep } from '../walk/math.ts'

// An open pavement with a slope, which shows heights that were not taken again.
const slope = { inside: () => true, elevation: (x: number, y: number) => 86.79 + 0.024 * (x + 11.8) + 0.045 * (y - 308) }
const rates = [[1 / 60], [1 / 45], [1 / 30], [0.01668, 0.03337, 0.01668, 0.03332, 0.03336]]
const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

test('two walkers and a player who turns abruptly find room for all three', () => {
  function trial(times: number[], rain: number, turn: number, delta: number) {
    const meetings = cast.map(() => ({ side: 0 })), settle = encounters(slope)
    let before: Person[] | undefined
    let unsettled = Infinity, closest = Infinity
    for (let t = 5.75, n = 0; t < 15; n++) {
      const dt = times[n % times.length]!
      t += dt
      const stride = smoothstep((t - turn) / 0.55, 0, 1)
      const player = { x: -11.82 + 0.29 * stride, y: 308.9 - delta * stride }
      const people = cast.map((person, i) => {
        const { x, y, yaw, travel } = pathOf(person, t, player, slope, meetings[i]!)
        return { x, y, z: slope.elevation(x, y), yaw, cycle: travel, open: person.canopy === undefined ? 0 : rain }
      })
      const raw = structuredClone(people)
      unsettled = Math.min(unsettled, apart(raw[1]!, raw[3]!))
      settle(people, player, t, meetings, dt, !before)
      for (const [i, p] of people.entries()) {
        assert.deepEqual([p.cycle, p.open], [raw[i]!.cycle, raw[i]!.open])
        assert.ok(Math.abs(p.z - slope.elevation(p.x, p.y)) < 1e-9)
        assert.ok(apart(p, player) > 0.57)
        if (before) {
          const was = before[i]!, angle = p.yaw - was.yaw
          assert.ok(apart(p, was) / dt < 4.37, 'an abrupt step to the side')
          assert.ok(Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) < 3.66 * dt)
        }
        for (let j = 0; j < i; j++) closest = Math.min(closest, apart(p, people[j]!))
      }
      if (t > 10 && t < 10.05) {
        // While the clock stands, everybody keeps the place they made for one another.
        const again = structuredClone(raw)
        settle(again, player, t, meetings, dt, false)
        assert.deepEqual(again, people)
      }
      if (t >= 14.75) assert.deepEqual(people, raw)
      before = people
    }
    assert.ok(unsettled < 0.25, 'without the meeting this tests nothing')
    assert.ok(closest > (rain === 1 ? 1 : 0.72), 'not enough room to pass')
  }
  for (const rate of rates)
    for (const rain of [0, 0.6, 1]) for (const start of [8.81, 8.98, 9.25]) for (const delta of [0.86, 0.96, 1.06]) trial(rate, rain, start, delta)
})

test('an umbrella waits for who comes the other way, then moves at a bounded pace', () => {
  function trial(times: number[], closing: boolean, where: 'across' | 'behind' | 'inline') {
    const meetings = cast.map(() => ({ side: 0 })), settle = encounters(slope)
    const player = { x: -0.96, y: 1.92 }
    const from = closing ? 1 : 0, to = 1 - from
    let people: Person[] = [], last = from, waited = 0, moved = 0, time = 0
    for (let n = 0; time < 2.1; n++) {
      const dt = times[n % times.length]!
      time += dt
      people = cast.map((_, i) => ({ x: 20 + i * 4, y: 8, z: 86.6, yaw: 0, cycle: 0, open: 0 }))
      const wanted = Math.abs(from - Math.min(1, Math.max(0, time - 0.1) * 1.45))
      const x = (where === 'behind' ? -1 : 1) * (0.81 + time), y = where === 'inline' ? 0 : 0.82
      Object.assign(people[0]!, { x: 0, y: 0, z: slope.elevation(0, 0), cycle: time, open: wanted })
      Object.assign(people[3]!, { x, y, z: slope.elevation(x, y), yaw: Math.PI, cycle: time })
      const raw = structuredClone(people)
      settle(people, player, time, meetings, dt, !n)
      assert.deepEqual([people[0]!.x, people[3]!.x], [0, x])
      const { open } = people[0]!
      if (where !== 'across') assert.equal(open, wanted)
      else {
        if (time > 0.1 && Math.hypot(x, y) < 1.51) {
          assert.equal(open, from)
          waited++
          settle(raw, player, time, meetings, dt, false)
          assert.deepEqual(raw, people)
        }
        if (last !== open) moved++
        assert.ok(closing ? open <= last : open >= last)
        assert.ok(Math.abs(open - last) <= dt * 1.851)
      }
      last = open
    }
    if (where === 'across') assert.ok(waited > 5 && moved > 10)
    assert.equal(last, to)
    // A cut to another stop ends the wait.
    const at = (seconds: number, open: number, reset: boolean) => {
      people[0]!.open = open
      settle(people, player, seconds, meetings, times[0]!, reset)
      return people[0]!.open
    }
    Object.assign(people[3]!, { x: 0.85, y: 0.87 })
    at(10, to, true)
    assert.equal(at(10 + times[0]!, from, false), to)
    assert.equal(at(10 + times[0]!, from, true), from)
  }
  for (const rate of rates) for (const closing of [true, false]) for (const where of ['across', 'behind', 'inline'] as const) trial(rate, closing, where)
})
