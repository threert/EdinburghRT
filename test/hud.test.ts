import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera } from 'three/webgpu'
import { discPixels, iconPixels, outline } from '../walk/icon.ts'
import { locationCount, play } from '../walk/play.ts'
import { thumbStick } from '../walk/sticks.ts'
import { walkControls } from '../walk/controls.ts'

const street = { inside: () => true, elevation: () => 0, clear: () => true }

test('a drawn stick rests in its middle, reaches full strength at its edge and keeps its knob inside', () => {
  assert.deepEqual(thumbStick(0.05, 0.05).value, { x: 0, y: 0 })
  const { value, shown } = thumbStick(3, -4)
  for (const at of [value, shown]) assert.ok(Math.abs(at.x - 0.6) < 1e-9 && Math.abs(at.y + 0.8) < 1e-9)
  const half = thumbStick(0.5, 0)
  assert.ok(half.shown.x === 0.5 && half.value.x > 0.4 && half.value.x < 0.5)
})

test('the walk says at which stop it is', () => {
  const game = play(street, new PerspectiveCamera(49, 16 / 9))
  const { touch } = walkControls(game)
  assert.equal(game.stage, 0)
  for (let n = 1; n <= locationCount; n++) {
    touch.bottom[1]!.run()
    assert.equal(game.stage, n % locationCount)
  }
})

test('the icons of the controls become pixels, inside their box', () => {
  const { touch } = walkControls(play(street, new PerspectiveCamera(49, 16 / 9)))
  for (const { label, icon } of [touch.left, touch.right, ...touch.top, ...touch.bottom]) {
    assert.ok(icon, label)
    const ends = outline(icon)
    assert.ok(ends.length > 0 && ends.every(v => v >= 0 && v <= 24), label)
    const pixels = iconPixels(icon, 32, 1.8, [1, 2, 3]), covered = pixels.filter((v, n) => n % 4 === 3 && v > 127).length
    assert.ok(covered > 40 && covered < 500, `${label}: ${covered}`)
  }
  // A quarter of a circle from (4, 0) to (0, 4) about (0, 0).
  const quarter = outline('M4 0A4 4 0 0 1 0 4')
  for (let n = 2; n < quarter.length; n += 4) assert.ok(Math.abs(Math.hypot(quarter[n]!, quarter[n + 1]!) - 4) < 1e-9)
  assert.throws(() => outline('M0 0Q1 1 2 2'), /command Q/)
})
test('a disc is clear outside, filled inside and has its ring at the edge', () => {
  const disc = discPixels(64, [10, 20, 30, 0.5], [200, 210, 220, 1], 3), at = (x: number, y: number) => [...disc.slice((y * 64 + x) * 4, (y * 64 + x) * 4 + 4)]
  assert.deepEqual([at(0, 0)[3], at(32, 32), at(8, 32)], [0, [10, 20, 30, 127], [10, 20, 30, 127]])
  assert.deepEqual([at(2, 32), at(61, 32), at(32, 2), at(32, 61)], Array(4).fill([200, 210, 220, 255]))
})
