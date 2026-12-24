import assert from 'node:assert/strict'
import { Matrix4, Vector3 } from 'three'

export const yawStep = 0.002
export const width = 1280, height = 720, top = 654
export const pixels = width * (height - top)

export function luma(rgb: Uint8Array) {
  assert.equal(rgb.length % (pixels * 3), 0)
  const values = new Uint8Array(rgb.length / 3)
  for (let i = 0, p = 0; i < rgb.length; i += 3) {
    // Full-range 8-bit BT.601. Round once before any camera resampling.
    values[p++] = (19595 * rgb[i]! + 38470 * rgb[i + 1]! + 7471 * rgb[i + 2]! + 32768) >> 16
  }
  return values
}

// Reproject the same pixel centre into each frame, half a yaw step either
// side of the midpoint. The camera turns in place, so no depth is needed.
function sampler(pitch: number, fov: number, yaw: number) {
  const f = height / (2 * Math.tan(fov * Math.PI / 360))
  const rotation = new Matrix4().makeRotationX(-pitch)
    .multiply(new Matrix4().makeRotationY(yaw))
    .multiply(new Matrix4().makeRotationX(pitch))
  const ray = new Vector3()
  return (x: number, y: number) => {
    ray.set(x + 0.5 - width / 2, height / 2 - y - 0.5, -f).applyMatrix4(rotation)
    const u = width / 2 - 0.5 - f * ray.x / ray.z, v = height / 2 - 0.5 + f * ray.y / ray.z
    const i = Math.floor(u), j = Math.floor(v)
    assert.ok(i >= 0 && i + 1 < width && j >= top && j + 1 < height)
    const a = u - i, b = v - j, index = (j - top) * width + i
    return (frames: Uint8Array, frame: number) => {
      const p = index + frame * pixels
      return (1 - b) * ((1 - a) * frames[p]! + a * frames[p + 1]!)
        + b * ((1 - a) * frames[p + width]! + a * frames[p + width + 1]!)
    }
  }
}

export function pavingChange(frames: Uint8Array, pitch: number, fov: number, step: number) {
  const count = frames.length / pixels
  assert.ok(Number.isInteger(count) && count > 1)
  const before = sampler(pitch, fov, step / 2), after = sampler(pitch, fov, -step / 2)
  let sum = 0
  for (let y = 662; y < 713; y++) {
    for (let x = 32; x < 1248; x++) {
      const left = before(x, y), right = after(x, y)
      for (let n = 1; n < count; n++) sum += Math.abs(left(frames, n - 1) - right(frames, n))
    }
  }
  return sum / ((count - 1) * (713 - 662) * (1248 - 32))
}
