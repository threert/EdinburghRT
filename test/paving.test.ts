import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera } from 'three/webgpu'
import { origin } from '../walk/scene.ts'
import { keyboard } from '../tools/playback.ts'
import { height, luma, pavingChange, pixels, top, width, yawStep } from '../tools/paving.ts'

test('only the paving pass offsets the player camera, starting after the fixed view', () => {
  assert.equal(keyboard([], 30, 21).frameCamera, undefined)
  const pan = keyboard([], 30, 21, { first: 80, step: yawStep })
  const camera = new PerspectiveCamera()
  for (const tick of [0, 79, 80, 127]) {
    camera.rotation.y = -1 // reset by the normal player camera each frame
    pan.before!(tick)
    pan.frameCamera!(camera, origin)
    assert.equal(camera.rotation.y, -1 + Math.max(0, tick - 79) * yawStep)
  }
})

test('fixed paving measures absolute changes on the 8-bit luma scale', () => {
  const rgb = new Uint8Array(pixels * 3 * 3)
  for (let i = 0; i < pixels; i++) rgb[i * 3] = 255
  rgb.fill(120, pixels * 3, pixels * 6)
  const frames = luma(rgb)
  assert.equal(frames[0], 76)
  assert.equal(pavingChange(frames, 0.218, 49, 0), (44 + 120) / 2)
  assert.throws(() => pavingChange(frames.subarray(1), 0.218, 49, 0))
})

test('midpoint alignment isolates flicker from a slow pan across a stationary pattern', () => {
  const pitch = 0.218, fov = 49, f = height / (2 * Math.tan(fov * Math.PI / 360))
  const frames = new Uint8Array(pixels * 2)
  for (let y = top; y < height; y++) {
    const depth = Math.cos(pitch) * f - Math.sin(pitch) * (height / 2 - y - 0.5)
    for (let x = 0; x < width; x++) {
      const angle = Math.atan2(x + 0.5 - width / 2, depth)
      const p = (y - top) * width + x
      frames[p] = Math.round(128 + 90 * Math.cos(angle * 60))
      frames[p + pixels] = Math.round(128 + 90 * Math.cos((angle - yawStep) * 60))
    }
  }
  assert.ok(pavingChange(frames, pitch, fov, 0) > 6)
  assert.ok(pavingChange(frames, pitch, fov, yawStep) < 0.5)
  assert.ok(pavingChange(frames, pitch, fov, -yawStep) > 12)
})
