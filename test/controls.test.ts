import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera } from 'three/webgpu'
import { readFileSync } from 'node:fs'
import type { PadButton, TwinStickFrame } from '@threert/demo-kit'
import { play } from '../walk/play.ts'
import { walkControls } from '../walk/controls.ts'

const flat = { inside: () => true, elevation: () => 0, clear: () => true }
function walk(aspect = 16 / 9) {
  const game = play(flat, new PerspectiveCamera(49, aspect))
  game.tap('Home')
  return game
}
function frame(x = 0, y = 0, rx = 0, ry = 0, ...buttons: PadButton[]): TwinStickFrame {
  return { move: { x, y }, look: { x: rx, y: ry }, held: (b) => buttons.includes(b) }
}

test('twin stick movement has partial speed, diagonal limits, run and a clean stop', () => {
  function pace(input: TwinStickFrame) {
    const game = walk()
    for (let i = 0; i < 90; i++) game.advance(1 / 60, input)
    const speed = game.body.speed
    for (let i = 0; i < 45; i++) game.advance(1 / 60, frame())
    assert.equal(game.body.speed, 0)
    return speed
  }
  const full = pace(frame(0, -1))
  assert.ok(full > 1.5)
  assert.ok(Math.abs(pace(frame(0, -0.5)) / full - 0.5) < 0.01)
  assert.ok(Math.abs(pace(frame(1, 1)) - full) < 0.01)
  assert.ok(pace(frame(0, -1, 0, 0, 'r2')) > 2 * full)
})

test('look is frame-rate independent and both axes take over a paused or moving tour', () => {
  for (const fps of [15, 30, 60, 120]) {
    const game = walk()
    const { angle, pitch } = game.lens
    for (let i = 0; i < fps; i++) game.advance(1 / fps, frame(0, -0.42, 0.4, -0.3))
    assert.ok(Math.abs(game.lens.angle - (angle - 0.4 * 0.65 * 1.86)) < 0.001)
    assert.ok(Math.abs(game.lens.pitch - (pitch + 0.3 * 0.65 * 1.02)) < 0.001)
    assert.ok(game.body.speed > 0.5)
    const { onPress } = walkControls(game)
    onPress('a')
    game.advance(1 / fps, frame())
    assert.ok(game.touring)
    onPress('start')
    game.advance(1 / fps, frame(0, 0, 0.2, 0))
    assert.equal(game.touring, false)
    onPress('a')
    game.advance(1 / fps, frame(0, 1))
    assert.equal(game.touring, false)
  }
})

test('a quarter second stall cannot turn a full right stick by more than ten degrees', () => {
  const game = walk()
  const before = game.lens.angle
  game.advance(0.25, frame(0, 0, 1, 0))
  assert.ok(before - game.lens.angle > 0 && before - game.lens.angle < Math.PI / 18)
})

test('labelled buttons and controller shortcuts drive the same clock, lighting, tour and stops', () => {
  const game = walk()
  const { onPress, touch } = walkControls(game)
  const button = (label: string) => [...touch.top, ...touch.bottom].find(item => item.label === label)!
  const { x, y } = game.body
  button('Next').run()
  assert.notEqual(game.body.x, x)
  onPress('l1')
  assert.equal(game.body.x, x)
  assert.equal(game.body.y, y)
  onPress('r1')
  assert.notEqual(game.body.x, x)
  onPress('select')
  assert.equal(game.body.x, x)
  touch.left.run()
  assert.ok(game.running)
  touch.left.run()
  assert.ok(!game.running)
  button('Lights').run()
  assert.ok(game.sky.state.lamp)
  onPress('l2')
  assert.ok(!game.sky.state.lamp)
  onPress('y')
  assert.ok(game.sky.night)
  button('Night').run()
  assert.ok(!game.sky.night)
  button('Weather').run()
  game.advance(0.2)
  assert.ok(game.sky.state.rain > 0)
  onPress('x')
  const rain = game.sky.state.rain
  game.advance(0.2)
  assert.ok(game.sky.state.rain < rain)
  button('Tour').run()
  assert.ok(game.touring)
  onPress('a')
  assert.ok(!game.touring)
  const camera = game.lens.distance
  touch.right.run()
  game.advance(0.2)
  assert.notEqual(game.lens.distance, camera)
})

test('a guided route keeps manual weather, lights and time, even when paused or restarted', () => {
  const game = walk()
  const { onPress } = walkControls(game)
  onPress('l2')
  onPress('x')
  onPress('a')
  for (let i = 0; i < 90; i++) game.advance(1 / 30)
  assert.ok(game.touring && game.sky.state.lamp && game.sky.state.rain > 0.9)
  onPress('y')
  assert.ok(game.touring && game.sky.night)
  onPress('start')
  const paused = game.advance(0.1).tour
  assert.ok(paused > 0)
  assert.equal(game.advance(0.1).tour, paused)
  onPress('start')
  assert.ok(game.advance(0.1).tour > paused)
  onPress('x')
  assert.ok(game.touring)
  onPress('a')
  onPress('a')
  assert.ok(game.sky.night && game.touring)
  for (let i = 0; i < 120; i++) game.advance(1 / 30)
  assert.ok(game.sky.state.rain < 0.01 && game.sky.state.wet > 0.8)
  game.tap('Enter')
  assert.ok(!game.touring && !game.sky.night)
  assert.equal(game.sky.elapsed, 0)
})

test('the cathedral traffic shortcut keeps the weather and lets the player compare frozen lights', () => {
  const game = walk(390 / 844)
  game.tap('KeyM')
  game.tap('Digit3')
  for (let i = 0; i < 30; i++) game.advance(1 / 30, frame())
  game.tap('Digit7')
  game.tap('KeyH')
  const { s, view } = game.advance(1 / 30, frame())
  assert.ok(!game.touring && view.pitch > 0.1 && s.rain > 0.5 && s.headlights)
  assert.ok(Math.abs(s.traffic - (6.28 + 1 / 30)) < 0.001)
  game.tap('Space')
  const held = { ...s }
  for (const key of ['headlights', 'reflections'] as const) {
    for (const on of [false, true]) {
      game.tap(key === 'headlights' ? 'KeyU' : 'KeyI')
      assert.deepEqual(game.advance(1 / 30, frame()).s, { ...held, [key]: on })
    }
  }
})

test('portrait and landscape preserve a usable field of view', () => {
  const wide = walk().advance(0).view
  const tall = walk(390 / 844).advance(0).view
  assert.equal(wide.fov, 49)
  assert.ok(tall.fov > wide.fov + 14)
})

test('the published project declares both sticks and a reachable touch and controller guide', () => {
  const m = JSON.parse(readFileSync(new URL('../threert.json', import.meta.url), 'utf8'))
  assert.deepEqual(m.input.gamepad.needs, ['input.buttons', 'input.analog.left', 'input.analog.right'])
  assert.equal(m.input.touch.controls, 'page')
  assert.equal(m.controls.gamepad, 'standard')
  assert.equal(m.companion.defaultTab, 'controls')
  assert.deepEqual(m.companion.deck.map((a: { action: string }) => a.action), ['KeyM', 'KeyX', 'KeyN', 'Tab'])
})
