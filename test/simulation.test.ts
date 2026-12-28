import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'
import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { duration } from '../walk/forecast.ts'
import * as math from '../walk/math.ts'
import { locationCount } from '../walk/play.ts'
import { around, falloff, overhead } from '../walk/sky.ts'
import { modelY, ultraRed, wheelRadius } from '../walk/vehicle-spec.ts'
import { rigCar } from '../walk/vehicle.ts'
import { frames, visit } from './recording.ts'

const walk = join(import.meta.dirname, '../walk')
const strip = (source: string) => source.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')

test('the simulation knows no renderer, no page and no device', () => {
  const seen = new Set<string>()
  function visit(file: string) {
    if (seen.has(file)) return
    seen.add(file)
    const source = strip(readFileSync(file, 'utf8'))
    for (const [, type, from] of source.matchAll(/^import (type )?[^'"]*?['"]([^'"]+)['"]/gm)) {
      if (type) continue
      assert.ok(from!.startsWith('./'), `${file} imports ${from}`)
      visit(resolve(file, '..', from!))
    }
    assert.doesNotMatch(source, /\b(window|document|navigator|globalThis|performance)\b[.?]|\b(Date|requestAnimationFrame|Math\.random)\b/, file)
  }
  visit(join(walk, 'simulation.ts'))
  assert.ok(seen.size > 12)
})

const shape = (value: unknown): unknown => Array.isArray(value) ? value.map(shape)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shape(v)])) : typeof value

test('the same input gives the same walk, and its state never changes shape', () => {
  const first = visit(), second = visit()
  const start = JSON.stringify(shape(first.state))
  assert.doesNotMatch(start, /undefined|string|function|null/)
  const seen = { tour: 0, rain: 0, night: 0, stops: new Set<number>(), ran: 0, lamps: 0, stood: 0 }
  for (let n = 0, more = true; more; n++) {
    const step = first.step()
    assert.deepEqual(second.step(), step)
    more = step.more
    const { tour, weather, stop, player, lamps, paused } = first.state
    seen.tour = Math.max(seen.tour, tour)
    seen.rain = Math.max(seen.rain, weather.rain)
    seen.night = Math.max(seen.night, weather.hour)
    seen.ran = Math.max(seen.ran, player.speed)
    seen.lamps = Math.max(seen.lamps, ...lamps)
    seen.stood += Number(paused)
    seen.stops.add(stop)
    if (n % 40 === 0 || !more) {
      assert.deepEqual(first.state, second.state)
      assert.equal(JSON.stringify(shape(first.state)), start)
      assert.doesNotMatch(JSON.stringify(first.state), /null/, 'a number that is none')
    }
    if (!more) assert.equal(n + 1, frames)
  }
  // The recording is worth something only if it goes everywhere.
  assert.ok(seen.tour > duration - 1 && seen.rain > 0.9 && seen.night > 20 && seen.stops.size === locationCount && seen.ran > 3 && seen.lamps === 1 && seen.stood > 50, JSON.stringify(seen))
})

test('the walk calculates as three.js does', () => {
  const { MathUtils } = T
  for (let x = -2; x <= 2; x += 0.0625) {
    assert.equal(math.clamp(x, -0.5, 1), MathUtils.clamp(x, -0.5, 1))
    assert.equal(math.lerp(3, -7, x), MathUtils.lerp(3, -7, x))
    assert.equal(math.smoothstep(x, -1, 1.5), MathUtils.smoothstep(x, -1, 1.5))
    assert.ok(Math.abs(math.deltaAngle(x * 9, 1) - T.MathUtils.euclideanModulo(1 - x * 9 + Math.PI, 2 * Math.PI) + Math.PI) < 1e-9)
  }
})

test('the light of the whole sky on the ground is that of the cloud picture', () => {
  const file = readFileSync(join(walk, 'scene/clouds.bin')), half = new Uint16Array(file.buffer, file.byteOffset, file.length / 2)
  const width = 2048, height = 1024, over = [0, 0, 0], low = [0, 0, 0]
  // The upper half is stored last.
  for (let j = height / 2; j < height; j++) {
    const theta = Math.PI * (j + 0.5) / height, y = -Math.cos(theta), band = Math.exp(-falloff * y)
    const weight = 8 * Math.sin(theta) * y / (width * height) * Math.PI
    for (let i = 0; i < width; i += 4) for (let c = 0; c < 3; c++) {
      const v = T.DataUtils.fromHalfFloat(half[(j * width + i) * 4 + c]!) * weight
      over[c]! += v * (1 - band)
      low[c]! += v * band
    }
  }
  for (const [c, k] of (['r', 'g', 'b'] as const).entries()) {
    assert.ok(Math.abs(over[c]! / overhead[k] - 1) < 0.002)
    assert.ok(Math.abs(low[c]! / around[k] - 1) < 0.002)
  }
})

test('the wheels of the simulation are those of the model', async () => {
  const file = readFileSync(join(walk, 'scene', modelY.model + '.bin'))
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, '')
  const { root } = rigCar(ultraRed, scene)
  root.updateMatrixWorld(true)
  const hubs: number[] = []
  root.traverse((o) => { if (/^(front|rear)(Left|Right)$/.test(o.name)) hubs.push(o.getWorldPosition(new T.Vector3()).z) })
  assert.equal(hubs.length, 4)
  for (const z of hubs) assert.ok(Math.abs(z - wheelRadius) < 0.004, String(z))
})
