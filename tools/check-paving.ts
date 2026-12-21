import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { basename, join } from 'node:path'
import { capture } from './offscreen.ts'
import { height, luma, pavingChange, pixels, top, width, yawStep } from './paving.ts'
import { keyboard } from './playback.ts'
import { recordings } from './rehearsal.ts'

const fps = 30, lead = Math.ceil(0.7 * fps)
const out = join(import.meta.dirname, '..', 'out')
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg'
execFileSync(ffmpeg, ['-version'], { stdio: 'ignore', windowsHide: true })
mkdirSync(out, { recursive: true })
for (const second of [1, 14]) {
  const period = second === 1 ? 'day' : 'dusk'
  const sequence = mkdtempSync(join(out, 'paving-' + period + '-'))
  const keys = recordings.traffic!.keys.filter(([time]) => time <= second)
  const start = lead + fps * second
  const log = capture(
    { directory: 'dist-walk', name: basename(sequence), sequence, size: '1280x720', frames: start + 128 },
    keyboard, keys, fps, lead, { first: start + 80, step: yawStep },
  )
  const poses = [...log.matchAll(/pose (\{[^\r\n]+\})/g)].slice(second).map((m) => JSON.parse(m[1]!))
  const states = [...log.matchAll(/weather (\{[^\r\n]+\})/g)].slice(second).map((m) => JSON.parse(m[1]!))
  assert.equal(poses.length, 5)
  assert.equal(states.length, 5)
  assert.ok(states[0].headlights)
  for (let i = 1; i < poses.length; i++) {
    assert.deepEqual(poses[i], poses[0], 'Player or base camera moved')
    assert.deepEqual(states[i], { ...states[0], frame: states[i].frame }, 'Simulation still running')
  }
  const { pitch, fov } = poses[0].view
  const frames = 128 - 40
  const raw = execFileSync(ffmpeg, [
    '-v', 'error', '-xerror', '-start_number', String(start + 40), '-start_number_range', '1',
    '-i', join(sequence, '%05d.png'), '-frames:v', String(frames), '-vf', 'crop=' + width + ':' + (height - top) + ':0:' + top,
    '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1',
  ], { maxBuffer: frames * pixels * 3 + 1024, windowsHide: true })
  assert.equal(raw.length, frames * pixels * 3)
  const data = luma(raw)
  for (let i = 0; i < frames; i++) {
    const strip = data.subarray(i * pixels, (i + 1) * pixels)
    assert.ok(strip.some((value) => value !== strip[0]), 'Blank paving in frame ' + (start + 40 + i))
  }
  const fixed = pavingChange(data.subarray(0, 40 * pixels), pitch, fov, 0)
  const pan = pavingChange(data.subarray((87 - 40) * pixels), pitch, fov, yawStep)
  const last = [...log.matchAll(/\bentry (\{[^\r\n]+\})/g)].at(-1)!
  const { upscaler, renderWidth, renderHeight } = JSON.parse(last[1]!)
  console.log(period, upscaler, renderWidth + '×' + renderHeight, 'fixed', fixed.toFixed(3), 'pan', pan.toFixed(3), sequence)
}
