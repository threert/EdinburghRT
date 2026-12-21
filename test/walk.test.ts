import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cast, pathOf } from '../walk/footpath.ts'
import { survey } from '../walk/district.ts'
import { actors } from '../walk/walkers.ts'
import { promenade } from '../walk/promenade.ts'
import { parseGrid } from '../walk/assets.ts'
const base = join(import.meta.dirname, '../walk/scene')
const grid = (name: string) => parseGrid(JSON.parse(readFileSync(join(base, name + '.json'), 'utf8')))
const buf = (name: string) => new Uint8Array(readFileSync(join(base, name + '.bin'))).buffer
const street = survey(
  grid('ground'),
  new Float32Array(buf('ground')),
  grid('paving-height'),
  new Uint16Array(buf('paving-height')),
  actors,
)
import assert from 'node:assert/strict'
import test from 'node:test'
import { Euler, PerspectiveCamera, Vector3 } from 'three/webgpu'
import { duration, forecast, passage } from '../walk/forecast.ts'
import { altitude, site, solarVector, streetPower } from '../walk/daylight.ts'
import { retention } from '../walk/pavement.ts'
import { rainfall } from '../walk/rainfall.ts'
import { DataUtils } from 'three/webgpu'
import { play, locationCount } from '../walk/play.ts'
import { motor, roadCentre } from '../walk/traffic.ts'
import { aventador, centenario } from '../walk/vehicle.ts'
import { origin } from '../walk/scene.ts'
import { court, level, runs } from '../walk/close-grade.ts'

test('the camera anticipates a passing vehicle without stepping into it or popping back out', () => {
  for (const hz of [12, 30, 60]) {
    const car = motor(street, aventador, -22.12)
    const game = play(street, new PerspectiveCamera(), car.obstructed, car.approach)
    game.key('Digit7')
    const start = game.lens.distance
    let previous = start, closest = start
    for (let frame = 0; frame < hz * 5; frame++) {
      const { view, body } = game.advance(1 / hz)
      car.advance(1 / hz, body)
      assert.equal(car.obstructed(view.x, view.y, 0.085), false)
      assert.ok(Math.abs(view.range - previous) * hz < 5.1, 'camera jerk at ' + hz + ' Hz')
      previous = view.range
      closest = Math.min(closest, view.range)
    }
    assert.ok(closest > 1 && closest < start - 1)
    assert.ok(Math.abs(previous - start) < 0.01)
  }
})

test('calling a car keeps it in the cathedral shot on phones and respects a manual orbit', () => {
  for (const aspect of [390 / 844, 3 / 4, 1, 4 / 3, 16 / 9]) {
    const camera = new PerspectiveCamera(49, aspect, 0.085, 790)
    const drive = motor(street, aventador, 0)
    const game = play(street, camera, drive.obstructed, drive.approach)
    game.tap('Digit7')
    game.tap('KeyH')
    drive.reset(80 - game.sky.state.traffic * aventador.cruise)
    for (let i = 1; i <= 180; i++) {
      const { body } = game.advance(1 / 30)
      const p = drive.advance(1 / 30, body)
      if (i < 120) continue
      camera.updateMatrixWorld(true)
      for (const side of [-1, 1]) {
        const lamp = new Vector3(aventador.lamp[0], side * aventador.lamp[1], aventador.lamp[2])
          .applyEuler(new Euler(p.roll, p.pitch, p.yaw, 'ZYX'))
        const point = new Vector3(p.x + lamp.x - origin[0], p.z + lamp.z - origin[2], origin[1] - p.y - lamp.y)
          .project(camera)
        assert.ok(Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && point.z < 1)
      }
    }
    game.look(50, 0)
    const manual = game.lens.angle
    game.tap('KeyH')
    assert.equal(game.lens.angle, manual)
  }
})

test('freezing an approaching car holds the exact camera until the player takes over', () => {
  const car = motor(street, aventador, -28)
  const game = play(street, new PerspectiveCamera(49, 16 / 9), car.obstructed, car.approach)
  game.tap('Digit7')
  for (let i = 0; i < 24; i++) car.advance(1 / 30, game.advance(1 / 30).body)
  const before = game.advance(1 / 30)
  assert.ok(before.view.range < game.lens.distance - 0.3)
  game.tap('Space')
  for (const code of ['KeyU', 'KeyI', 'KeyU', 'KeyI']) {
    game.tap(code)
    for (let i = 0; i < 30; i++) assert.deepEqual(game.advance(1 / 30).view, before.view)
  }
  game.look(90, 0)
  const manual = game.advance(1 / 30)
  assert.notEqual(manual.view.yaw, before.view.yaw)
  assert.ok(game.sky.paused)
  game.tap('Space')
  game.key('ArrowLeft')
  game.tap('Space')
  assert.ok(game.advance(1 / 30).view.yaw > manual.view.yaw)
})

test('a stationary traffic clock does not push a distant camera forward', () => {
  const car = motor(street, aventador, -38)
  const game = play(street, new PerspectiveCamera(), car.obstructed, car.approach)
  game.key('Digit7')
  game.key('Space')
  const { view } = game.advance(1 / 30)
  assert.equal(view.range, game.lens.distance)
})

test('walk and run down the close, stop at the gate and climb back to the square', () => {
  for (const fast of [false, true]) {
    const game = play(street, new PerspectiveCamera(49, 16 / 9, 0.085, 790))
    game.key('Digit9')
    game.key('Tab')
    if (fast) game.key('ShiftLeft')
    const start = game.body.y
    for (const [code, dir] of [
      ['KeyW', 1],
      ['KeyS', -1],
    ] as const) {
      game.key(code)
      const steps = new Set<number>()
      for (let i = 0; i < 22 * 30; i++) {
        const { body, view } = game.advance(1 / 30)
        assert.ok(street.inside(body.x, body.y, 0.41))
        assert.ok(street.clear(view.x, view.y))
        if (body.y >= court.start) {
          const z = street.elevation(body.x, body.y)
          assert.equal(z, level(body.y))
          steps.add(z)
        }
        if (dir < 0 && body.y < start) break
      }
      assert.equal(
        steps.size,
        runs.reduce((n, r) => n + r.count, 1),
      )
      if (dir > 0) assert.ok(game.body.y < court.gate - 0.4 && game.body.y > court.gate - 0.75)
      else assert.ok(game.body.y <= start)
      game.release(code)
    }
  }
})

test('the three landmark keys preserve weather and leave both lanes clear', () => {
  const game = play(street, new PerspectiveCamera(49, 16 / 9, 0.085, 790))
  game.key('Space')
  game.key('Digit3')
  const rain = game.advance(0.04).s
  const hour = rain.hour
  assert.ok(rain.rain > 0.8)
  const views = new Set<number>()
  for (const key of ['Digit7', 'Digit8', 'Digit9']) {
    game.key(key)
    const { body, s: state, view } = game.advance(0.03)
    views.add(body.x)
    assert.equal(state.hour, hour)
    assert.ok(state.rain > 0.8)
    assert.ok(view.pitch > 0 && street.clear(view.x, view.y))
    for (const vehicle of [aventador, centenario]) {
      const car = motor(street, vehicle, body.x - vehicle.direction * 22)
      for (let j = 0; j < 180; j++) {
        const at = car.advance(1 / 30, body)
        assert.ok(!at.braking, key + ' blocked a lane at ' + at.x)
        assert.ok(!car.obstructed(body.x, body.y, 0.38))
      }
    }
  }
  assert.equal(views.size, 3)
  game.key('Home')
  const home = game.advance(0).view
  game.key('KeyR')
  const start = game.advance(0).view
  assert.ok(home.pitch < 0 && start.pitch > 0)
  game.key('Space')
  game.key('KeyW')
  for (let i = 0; i < 75; i++) game.advance(1 / 30)
  assert.ok(game.lens.pitch < 0 && game.body.speed > 1)
})

test('the complete walk, all alternate stops and occupied footways stay on traversable paving', () => {
  for (let i = 0; i <= duration * 60; i++) {
    const { x, y } = promenade(i / 60)
    assert.ok(street.inside(x, y, 0.174), 'blocked entrance at ' + i / 60)
    assert.ok(street.elevation(x, y) > 80)
  }
  const game = play(street, new PerspectiveCamera(49, 16 / 9, 0.085, 790))
  for (let i = 0; i < locationCount; i++) {
    const { body, view } = game.advance(0.01)
    assert.ok(street.inside(body.x, body.y, 0.168), 'bad spawn ' + i)
    assert.ok(street.clear(view.x, view.y), 'view behind wall ' + i)
    game.key('Tab')
  }
  for (const [i, person] of cast.entries()) {
    const meeting = { side: 0 }
    let last
    for (let f = 0; f < 240 * 30; f++) {
      const t = f / 30,
        hero = promenade(t)
      const p = pathOf(person, t, hero, street, meeting)
      if (Math.abs(p.x) < 59) assert.ok(street.inside(p.x, p.y, 0.17), i + ' blocked at ' + t)
      if (last) assert.ok(Math.hypot(last.x - p.x, last.y - p.y) < 0.095, 'jump on ' + i + ' at ' + t)
      assert.ok(Math.hypot(p.x - hero.x, p.y - hero.y) > 0.52, 'collision at ' + t)
      last = p
    }
  }
})

test('the orbit retracts over the helmet at a wall and recovers on the open side', () => {
  const game = play(street, new PerspectiveCamera(49, 16 / 9, 0.085, 790))
  let retracted = 0,
    extended = 0
  for (let site = 0; site < locationCount; site++)
    for (let heading = 0; heading < 16; heading++) {
      game.key('Home')
      for (let i = 0; i < site; i++) game.key('Tab')
      game.advance(0)
      game.lens.angle = game.body.yaw = (heading * Math.PI) / 8
      game.key('KeyW')
      for (let i = 0; i < 100; i++) game.advance(0.035)
      game.release('KeyW')
      for (let i = 0; i < 25; i++) game.advance(0.035)
      const { x, y } = game.body
      for (let i = 0; i < 72; i++) {
        game.lens.angle = (i * Math.PI) / 36
        const view = game.place(0.035, true)
        assert.ok(street.inside(view.x, view.y, 0.065), 'camera outside paving at ' + [site, heading, i])
        if (view.range < 0.36) {
          assert.ok(view.eye > street.elevation(x, y) + 1.98, 'camera inside helmet')
          retracted++
        }
        if (view.range > 3) extended++
      }
    }
  assert.ok(retracted > 0 && extended > 0)
})

test('both chassis follow the surveyed crossfall and pass the scan boundaries without jumping', () => {
  const away = { x: 0, y: 0 }
  for (const car of [aventador, centenario]) {
    const drive = motor(street, car, -138 * car.direction)
    let last = drive.advance(0, away)
    for (let frame = 0; frame < Math.ceil(276 * 30 / car.cruise); frame++) {
      const p = drive.advance(1 / 30, away)
      assert.ok(p.z > 80 && p.z < 91 && Math.abs(p.z - last.z) < 0.06)
      assert.ok(Math.abs(p.roll) < 0.13 && Math.abs(p.pitch) < 0.1)
      assert.ok(p.distance > last.distance && p.distance - last.distance < 0.32)
      last = p
      // The central stretch has uninterrupted measured setts in both lanes.
      if (p.x < -116 || p.x > 69) continue
      for (const axle of [car.front, car.rear]) {
        for (const side of [-1, 1]) {
          const spot = new Vector3(axle.x, side * axle.track / 2, 0)
            .applyEuler(new Euler(p.roll, p.pitch, p.yaw, 'ZYX'))
          const road = street.elevation(p.x + spot.x, p.y + spot.y)
          assert.ok(Math.abs(p.z + spot.z - road) < 0.005, car.model + ' at ' + p.x)
        }
      }
    }
    assert.ok(last.x * car.direction >= 138 - 1e-6)
  }
})

test('vehicle clearance during the walk and on the next circuit', () => {
  for (const hz of [10, 30, 60]) {
    const weather = forecast()
    weather.start()
    const cars = [motor(street, aventador, 80 - weather.state.traffic * aventador.cruise), motor(street, centenario, -124)]
    for (let i = 0; i < 65 * hz; i++) {
      const p = promenade((i + 1) / hz)
      for (const car of cars) {
        const at = car.advance(1 / hz, p)
        assert.ok(at.z > 72 && at.z < 100, 'lost road at ' + at.x)
        assert.ok(!car.obstructed(p.x, p.y, 0.281), 'collision at ' + i / hz + ' ' + JSON.stringify(at))
      }
    }
  }
})

test('a stopped player gets the right of way, a driver moves again once clear', () => {
  for (const vehicle of [aventador, centenario]) {
    const sign = vehicle.direction
    const car = motor(street, vehicle, -sign * 25)
    const player = { x: 0, y: roadCentre(0) + sign * 1.94 }
    for (let i = 0; i < 192; i++) {
      car.advance(1 / 30, player)
      assert.ok(!car.obstructed(player.x, player.y, 0.38))
    }
    const stopped = car.advance(0.03, player)
    assert.ok(stopped.braking && Math.abs(stopped.x) < 3.6)
    assert.deepEqual(car.advance(0.2, player), stopped)
    player.y += sign * 4
    for (let i = 0; i < 120; i++) car.advance(1 / 30, player)
    assert.ok(car.advance(0.01, player).x * sign > 5)
  }
})

test('pause freezes the rig in mid-stride, free input retakes the camera and stops the sun', () => {
  const game = play(street, new PerspectiveCamera(49, 16 / 9, 0.085, 790))
  game.key('KeyM')
  for (let i = 0; i < 70; i++) game.advance(1 / 30)
  game.key('Space')
  const paused = structuredClone(game.advance(0.08))
  const frozen = game.advance(0.08)
  assert.ok(paused.body.speed > 1)
  assert.deepEqual(frozen.body, paused.body)
  assert.equal(frozen.tour, paused.tour)
  assert.equal(frozen.s.seconds, paused.s.seconds)
  game.key('Space')
  game.look(233, -18)
  assert.equal(game.sky.elapsed, -1)
  game.key('KeyW')
  for (let i = 0; i < 32; i++) game.advance(1 / 30)
  assert.ok(Math.hypot(game.body.x - paused.body.x, game.body.y - paused.body.y) > 0.9)
  assert.equal(game.sky.state.hour, paused.s.hour)
  game.release('KeyW')
  for (let i = 0; i < 25; i++) game.advance(1 / 30)
  assert.equal(game.body.speed, 0)
  game.key('KeyM')
  game.advance(0.1)
  game.key('Digit3')
  assert.equal(game.advance(0.11).tour, -1)
  game.key('KeyM')
  for (let i = 0; i < duration * 30 + 2; i++) game.advance(1 / 30)
  assert.equal(game.advance(0.01).tour, -1)
  assert.equal(game.sky.elapsed, -1)
  assert.ok(game.sky.state.lamp)
})

test('a paused arch lamp comparison keeps the idle pose and camera fixed, then permits free movement', () => {
  const game = play(street, new PerspectiveCamera(49, 16 / 9, 0.085, 790))
  game.key('Tab')
  game.key('Digit6')
  for (let i = 0; i < 240; i++) game.advance(1 / 24)
  game.key('Space')
  const before = structuredClone(game.advance(1 / 24))
  game.key('Digit0')
  for (let i = 0; i < 48; i++) game.advance(1 / 24)
  assert.deepEqual(game.advance(1 / 24), { ...before, s: { ...before.s, lamp: false } })
  game.key('KeyW')
  for (let i = 0; i < 24; i++) game.advance(1 / 24)
  assert.ok(game.body.seconds > before.body.seconds)
  assert.equal(game.sky.state.seconds, before.s.seconds)
  assert.ok(Math.hypot(game.body.x - before.body.x, game.body.y - before.body.y) > 0.6)
})

test('sky direction, lamps, weather and passenger controls are independent', () => {
  for (let i = 0; i <= 96; i++) {
    const h = i / 4
    const a = solarVector(site.latitude, site.declination, h, undefined, site.heading)
    assert.ok(Math.abs(a.length() - 1) < 1e-6)
    assert.equal(a.y.toFixed(7), altitude(h).toFixed(7))
    assert.ok(streetPower(h) >= 0 && streetPower(h) <= 1)
  }
  let last = 0
  for (let i = 0; i <= duration * 20; i++) {
    const { hour, cover, rain, wet } = passage(i / 20)
    assert.ok(hour >= last && [cover, rain, wet].every((x) => x >= 0 && x <= 1))
    last = hour
  }
  const f = forecast()
  f.key('Space')
  f.key('Digit6')
  const before = structuredClone(f.advance(0.032))
  f.key('KeyL')
  const after = f.advance(0.032)
  assert.deepEqual({ ...before, lamp: false, street: 0 }, after)
  f.key('KeyX')
  assert.equal(f.advance(0.03).hour, before.hour)
  assert.equal(f.state.wet, 0)
  f.key('KeyN')
  assert.ok(f.advance(0).hour < 16)
  assert.ok(!f.state.lamp)
})

test('accumulated water has an edge under an awning and ignores thin aerial wires', () => {
  const n = 65
  const floor = new Float32Array(n * n).fill(80)
  const roof = new Uint16Array(n * n).fill(DataUtils.toHalfFloat(80))
  for (let i = 0; i < n * n; i++) {
    if (i % n < 20) roof[i] = DataUtils.toHalfFloat(83)
    if (i % n === 48) roof[i] = DataUtils.toHalfFloat(89)
  }
  const field = rainfall(n, n, 8, roof, floor)
  const at = (x: number) => field[32 * n + x]!
  assert.equal(at(3), 0)
  assert.ok(at(19) > 0 && at(19) < at(20) && at(20) < 255)
  assert.equal(at(32), 255)
  assert.ok(at(48) > 246)
})

test('water first collects in hollows and a planar slope has no artificial basins', () => {
  const grid = Uint16Array.from({ length: 21 * 21 }, (_, i) => 2300 + 2 * (i % 21) + Math.floor(i / 21) * 4)
  assert.equal(retention(grid, 21, 220, 8), 0.5)
  grid[220]! -= 12
  assert.ok(retention(grid, 21, 220, 8) > 0.89)
  grid[220]! += 24
  assert.ok(retention(grid, 21, 220, 8) < 0.11)
})
