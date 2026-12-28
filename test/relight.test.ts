import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { keyboard } from '../walk/keyboard.ts'
import { duration, forecast, moods, passage } from '../walk/forecast.ts'
import { installSky, outlets } from '../walk/arcade.ts'
import { seasons } from '../walk/daylight.ts'
import { site } from '../walk/site.ts'
import { recordings } from '../tools/rehearsal.ts'
import { roomRecesses } from '../walk/rooms.ts'
import type { Practical } from '../walk/arcade.ts'
import { skyline } from '../walk/skyline.ts'

test('the buildings across the street use the same fabric and vary the sash within each circuit', async () => {
  const signs: Practical[] = []
  const city = new T.Group()
  const fabric = roomRecesses(city, []).finish()
  await skyline(city, signs, async () => new T.Texture(), fabric)
  assert.ok(signs.length > 1)
  for (const { material } of signs) {
    assert.equal(material.emissiveMap, fabric)
    const group = city.children.find((child) => child instanceof T.Mesh && child.material === material)
    assert.ok(group instanceof T.Mesh)
    const uv = group.geometry.getAttribute('uv')
    const tiles = new Set<number>()
    const index = group.geometry.index
    for (let i = 0; i < (index?.count ?? uv.count); i += 6) {
      const tile = (j: number) => {
        const k = index?.getX(j) ?? j
        return Math.floor(4 * uv.getX(k)) + 4 * Math.floor(4 * uv.getY(k))
      }
      const key = tile(i)
      assert.ok(key >= 0 && key < 16)
      for (let j = i + 1; j < i + 6; j++) assert.equal(tile(j), key, 'window straddles multiple curtains')
      tiles.add(key)
    }
    assert.equal(tiles.size, 16)
  }
})

test('each recessed window keeps one repeatable, padded fabric tile through a lighting change', () => {
  const positions = []
  for (let i = 0; i < 60; i++) {
    const x = i * 2.23
    const a = [x, 0, 4],
      b = [x + 1, 0, 4],
      c = [x + 1, 0, 6],
      d = [x, 0, 6]
    positions.push(...a, ...b, ...c, ...a, ...c, ...d)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  function assemble() {
    const city = new T.Group()
    const signs: Practical[] = []
    const rooms = roomRecesses(city, signs)
    rooms.add(geometry)
    rooms.finish()
    const tiles: number[] = []
    for (const mesh of city.children) {
      if (!(mesh instanceof T.Mesh)) continue
      const uv = mesh.geometry.getAttribute('uv')
      if (!uv) continue
      const tile = (i: number) => Math.floor(4 * uv.getX(i)) + 4 * Math.floor(4 * uv.getY(i))
      for (let i = 0; i < uv.count; i += 6) {
        for (let j = 0; j < 6; j++) {
          assert.equal(tile(i + j), tile(i))
          for (const n of [uv.getX(i + j), uv.getY(i + j)]) assert.ok((4 * n) % 1 > 0.02 && (4 * n) % 1 < 0.98)
        }
        tiles.push(tile(i))
      }
    }
    assert.equal(tiles.length, 60)
    assert.ok(new Set(tiles).size >= 12)
    const maps = signs.map((s) => s.material.emissiveMap)
    assert.equal(new Set(maps).size, 1)
    const scene = new T.Scene()
    scene.environment = new T.Texture()
    const light = installSky(scene, [], signs, seasons(site.latitude, site.declination, site.heading))
    const clock = forecast()
    light(clock.state)
    assert.ok(signs.every((s) => s.material.emissiveIntensity === 0))
    clock.press('pause')
    clock.press('mood', 5)
    light(clock.advance(0))
    assert.ok(signs.every((s, i) => s.material.emissiveMap === maps[i] && s.material.emissiveIntensity === s.intensity))
    return tiles
  }
  assert.deepEqual(assemble(), assemble())
})

test('the recorded shelter controls isolate one bulb and then indirect diffuse', () => {
  const clock = forecast()
  const world = new T.Scene()
  world.environment = new T.Texture()
  const lamps = outlets(new T.Group())
  for (const outlet of lamps) outlet.glass.push(new T.MeshStandardMaterial())
  const practical = { material: new T.MeshStandardMaterial(), intensity: 2.8, start: 0.15 }
  const light = installSky(world, lamps, [practical], seasons(site.latitude, site.declination, site.heading))
  function sample() {
    light(clock.state)
    return {
      inputs: { ...clock.state },
      sky: world.environmentIntensity,
      room: practical.material.emissiveIntensity,
      sources: lamps.map(({ light, glass }) => [light.intensity, glass[0]!.emissiveIntensity]),
    }
  }
  const recordingsAtSecond = []
  const { key } = keyboard({ press: (action, n) => pressed.push(clock.press(action, n)), look() {}, zoom() {}, take() {}, touring: false, running: false })
  const pressed: boolean[] = []
  const { keys, seconds } = recordings.shelter!
  for (let i = 0; i < seconds * 24; i++) {
    for (const [t, code] of keys) if (i === t * 24) key(code)
    clock.advance(1 / 24)
    if (i % 24 === 0) recordingsAtSecond.push(sample())
  }
  // Tab goes to the next stop. Everything else in the recording is for the sky and the lamps.
  assert.deepEqual(pressed, keys.map(([, code]) => code !== 'Tab'))
  const on = recordingsAtSecond[19]!
  assert.ok(on.inputs.lamp && on.inputs.gi && on.room > 0)
  assert.ok(on.sources.every((pair) => pair.every((value) => value > 0)))
  assert.deepEqual(recordingsAtSecond[17], {
    ...on,
    inputs: { ...on.inputs, lamp: false },
    sources: [[0, 0], ...on.sources.slice(1)],
  })
  assert.deepEqual(recordingsAtSecond[21], { ...on, inputs: { ...on.inputs, gi: false } })
  assert.deepEqual(recordingsAtSecond[23], on)
})

test('clock restart clears held time edits and restores automatic lighting', () => {
  const t = forecast()
  t.advance(1, 1)
  t.press('streetlights')
  t.press('arcade')
  t.press('headlights')
  t.press('film')
  assert.equal(t.state.street, 0)
  assert.equal(t.state.lamp, false)
  assert.equal(t.state.headlights, false)
  for (let i = 1; i <= duration * 8; i++) {
    const expected = passage(i / 8)
    const state = t.advance(1 / 8)
    assert.deepEqual({ hour: state.hour, rain: state.rain, wet: state.wet, cover: state.cover }, expected)
  }
  assert.equal(t.elapsed, -1)
  assert.equal(t.state.street, 1)
  assert.equal(t.state.lamp, true)
  assert.equal(t.state.headlights, true)
  t.press('pause')
  t.press('night')
  const day = t.advance(0).hour
  assert.equal(day, moods[0]!.hour)
  t.advance(1, 1)
  assert.equal(t.advance(5).hour, day + 0.91)
  t.press('dusk')
  assert.equal(t.advance(0).hour, moods[4]!.hour)
})

test('weather, lamp circuits and headlights can be edited separately with time paused', () => {
  const t = forecast()
  t.press('pause')
  t.press('mood', 2)
  const wet = { ...t.advance(0) }
  assert.ok(wet.rain > 0.9 && wet.wet === 1 && wet.headlights)
  t.press('weather')
  const clear = { ...t.advance(3) }
  assert.equal(clear.hour, wet.hour)
  assert.ok(clear.rain === 0 && clear.wet > 0.8 && !clear.headlights)
  t.press('car')
  t.press('streetlights')
  t.press('porch')
  assert.deepEqual(t.advance(1), { ...clear, traffic: 6.28, headlights: true, street: 1, porch: 0 })
  t.press('headlights')
  t.press('arcade')
  t.press('reflections')
  assert.deepEqual(t.advance(8), {
    ...clear,
    traffic: 6.28,
    lamp: true,
    street: 1,
    porch: 0,
    reflections: false,
  })
})
