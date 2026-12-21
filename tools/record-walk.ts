import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { capture, type Resolution } from './offscreen.ts'
import { recordings } from './rehearsal.ts'
import { keyboard } from './playback.ts'

const [scene = 'passage', size = '1280x720', rate = '30'] = process.argv.slice(2)
const recording = recordings[scene]
assert.ok(recording && Object.hasOwn(recordings, scene), 'Choose ' + Object.keys(recordings).join(', '))
const fps = Number(rate)
assert.ok(Number.isInteger(fps) && fps >= 8 && fps <= 60, 'Choose an integer rate between 8 and 60')
assert.match(size, /^[1-9]\d*x[1-9]\d*$/)
assert.ok(
  size.split('x').every((n) => Number(n) % 2 === 0),
  'Use even dimensions for H.264',
)
const output = join(import.meta.dirname, '..', 'out')
mkdirSync(output, { recursive: true })
const sequence = mkdtempSync(join(output, 'walk-' + scene + '-'))
const lead = Math.ceil(0.7 * fps),
  frames = recording.seconds * fps
const log = capture(
  {
    directory: 'dist-walk',
    name: basename(sequence),
    size: size as Resolution,
    frames: frames + lead,
    sequence,
  },
  keyboard,
  recording.keys,
  fps,
  lead,
)
assert.equal(readdirSync(sequence).filter((f) => /^\d{5}\.png$/.test(f)).length, frames + lead)
const states = Array.from(log.matchAll(/weather (\{[^\r\n]+\})/g), (m) => JSON.parse(m[1]!))
const poses = Array.from(log.matchAll(/pose (\{[^\r\n]+\})/g), (m) => JSON.parse(m[1]!))
assert.equal(states.length, recording.seconds)
assert.equal(poses.length, states.length)
if (scene === 'passage') {
  assert.ok(states[0].hour < 14 && states[21].rain > 0.85 && states[35].wet > 0.7 && states.at(-1).street > 0.9)
  assert.ok(poses.every(({ tour }, i) => Math.abs(tour - i - 1 / fps) < 1e-5))
}
if (scene === 'controls') {
  assert.ok(
    poses.every(({ tour }) => tour === -1),
    'Free play unexpectedly entered the tour',
  )
  assert.ok(poses[2].body.speed > poses[1].body.speed && poses[5].body.speed === 0, 'Run and stop')
  assert.ok(Math.abs(poses[6].view.yaw - poses[4].view.yaw) > 1, 'Orbit at rest')
  assert.ok(states[7].rain > 0.5 && states[8].lamp && !states[10].lamp, 'Shower, night and lights')
  assert.ok(!states[13].gi && states[14].gi, 'Indirect light toggle')
}
if (scene === 'close') {
  assert.ok(poses.every((p) => p.tour === -1))
  assert.ok(poses[1].body.y < 328 && poses[8].body.y > 334 && poses[12].body.y > 339)
  assert.ok(poses[7].view.eye > poses[11].view.eye + 0.76)
  // W is released at 11.78 s, so the first sample can include deceleration.
  assert.ok(poses[12].body.speed < poses[11].body.speed)
  assert.ok(poses.slice(13).every((p) => p.body.speed === 0 && p.body.y === poses[13].body.y))
  assert.ok(Math.abs(poses[15].view.yaw - poses[12].view.yaw) > 2.5)
  assert.ok(states[4].street === 0 && states[12].street > 0.92)
}
if (scene === 'mile') {
  assert.ok(poses.every((p) => p.tour === -1))
  assert.ok(poses[1].body.speed > 0 && poses[4].view.pitch > 0.1 && poses[9].view.yaw > 2.5)
  assert.ok(states[10].rain > 0.85 && states[16].street > 0.9 && states[17].street === 0 && states[19].street > 0.9)
  assert.deepEqual(poses[17], poses[19])
  assert.deepEqual({ ...states[17], street: states[19].street, frame: states[19].frame }, states[19])
  assert.ok(poses[22].body.x > 40)
}
if (scene === 'traffic') {
  assert.ok(poses[1].view.pitch > 0.1 && poses[14].view.yaw > 2.5)
  assert.ok(states[14].street > 0 && states[14].headlights)
  for (const [start, key] of [[1, 'headlights'], [14, 'reflections']] as const) {
    const fixed = states[start]
    for (let i = 0; i < 3; i++) {
      assert.deepEqual(poses[start + i], poses[start], 'Camera or player moved during ' + key + ' comparison')
      assert.deepEqual(states[start + i], { ...fixed, frame: (start + i) * fps, [key]: i !== 1 })
    }
  }
  assert.ok(states[17].seconds > states[16].seconds)
}
if (scene === 'shelter') {
  assert.ok(states[5].rain > 0.8 && states[15].lamp && !states[17].lamp && states[19].lamp)
  assert.ok(states[19].gi && !states[21].gi && states[23].gi)
  const fixed = states[19]
  assert.ok(fixed.street > 0.9)
  for (const second of [17, 21, 23]) {
    assert.deepEqual(poses[second], poses[19])
    assert.deepEqual(states[second], { ...fixed, frame: second * fps, lamp: second !== 17, gi: second !== 21 })
  }
}
writeFileSync(
  sequence + '.json',
  JSON.stringify({ scene, size, fps, lead, frames, keys: recording.keys, states, poses }, null, 2) + '\n',
)
const movie = sequence + '.mp4'
const encode = spawnSync(
  process.env.FFMPEG ?? 'ffmpeg',
  [
    '-v',
    'error',
    '-framerate',
    String(fps),
    '-start_number',
    String(lead),
    '-i',
    join(sequence, '%05d.png'),
    '-frames:v',
    String(frames),
    '-vf',
    'scale=in_range=full:out_range=tv:out_color_matrix=bt709',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '18',
    '-g',
    String(fps * 2),
    '-pix_fmt',
    'yuv420p',
    '-colorspace',
    'bt709',
    '-color_trc',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_range',
    'tv',
    '-movflags',
    '+faststart',
    movie,
  ],
  { stdio: 'inherit', windowsHide: true },
)
if (encode.error) throw encode.error
assert.equal(encode.status, 0)
console.log(movie)
