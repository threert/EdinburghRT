import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { basename, join } from 'node:path'
import { capture } from './offscreen.ts'
import { height, luma, pavingChange, pixels, top, width, yawStep } from './paving.ts'
import { keyboard } from './playback.ts'
import { type Keyframe, recordings } from './rehearsal.ts'

const fps = 30, lead = Math.ceil(0.7 * fps)
const out = join(import.meta.dirname, '..', 'out')
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg'
execFileSync(ffmpeg, ['-version'], { stdio: 'ignore', windowsHide: true })
mkdirSync(out, { recursive: true })
checkFirstPose()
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

// Pause at the first pose update, before traffic starts changing transforms.
// A sparse Metal build used to lose the shadows across the cathedral façade.
function checkFirstPose() {
  const sequence = mkdtempSync(join(out, 'first-pose-'))
  const keys: Keyframe[] = [[0, 'Digit7'], [0, 'Digit4'], [0, 'KeyU'], [1 / fps, 'Space']]
  capture(
    { directory: 'dist-walk', name: basename(sequence), sequence, size: '1280x720', frames: 2 },
    keyboard, keys, fps, 0,
  )
  const area = 292 * 94
  const gray = execFileSync(ffmpeg, [
    '-v', 'error', '-xerror', '-start_number', '0', '-start_number_range', '1',
    '-i', join(sequence, '%05d.png'), '-frames:v', '2', '-vf', 'crop=292:94:90:432',
    '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1',
  ], { windowsHide: true })
  assert.equal(gray.length, 2 * area)
  const mean = (start: number) => gray.subarray(start, start + area).reduce((sum, x) => sum + x, 0) / area
  const first = mean(0), second = mean(area)
  console.log('First pose, mean façade luma', first.toFixed(2), second.toFixed(2), sequence)
  assert.ok(first > 10 && first < 240, 'Blank or clipped first frame')
  assert.ok(Math.abs(first - second) < 6, 'Check shadow coverage after the first pose update')
}
