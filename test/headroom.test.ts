import assert from 'node:assert/strict'
import test from 'node:test'
import type { Person } from '../walk/crowd.ts'
import { headroom } from '../walk/headroom.ts'

const view = { x: 0, y: 0, eye: 87.6, yaw: 0, pitch: -0.1 }
const player = { x: 3.2, y: 0.25, z: 86 }
const person = (x: number, y = 0, z = 86, open = 0): Person => ({ x, y, z, yaw: 0, cycle: 0, open })

test('somebody walks through the camera: it rises over the head and the player keeps their row of the picture', () => {
  for (const fps of [30, 45, 60]) {
    const rise = headroom(), row = (v: typeof view) => Math.atan2(player.z + 1.5 - v.eye, player.x) - v.pitch
    let last = view.pitch, close = 0
    for (let i = 0; i < 5 * fps; i++) {
      const t = i / fps, passer = person(4.8 - 3.2 * t, 0.14), v = { ...view }
      rise(v, player, [passer], t, 1 / fps, false)
      assert.ok(Math.abs(row(v) - row(view)) < 1e-9)
      assert.deepEqual([v.x, v.y, v.yaw], [view.x, view.y, view.yaw])
      assert.ok(Math.abs(v.pitch - last) * fps < 0.8)
      last = v.pitch
      if (Math.abs(passer.x) < 0.5) {
        assert.ok(v.eye - passer.z >= 2.08)
        close++
      }
      if (i === 0 || t > 4.2) assert.deepEqual(v, view)
    }
    assert.ok(close > 5)
  }
})

test('the highest head counts, an umbrella with it, and nothing is left of it after a cut', () => {
  const rise = headroom()
  rise({ ...view }, player, [person(9)], 0, 0, true)
  const v = { ...view }
  rise(v, player, [person(0.52, 0, 86.23), person(1.02, 0, 86.16, 1)], 0, 0.001, false)
  assert.ok(Math.abs(v.eye - 88.54) < 1e-4)
  const after = { ...view }
  rise(after, player, [person(10), person(10)], 0, 1 / 60, true)
  assert.deepEqual(after, view)
})
