import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { drapery } from '../walk/drapery.ts'
import { clockHeight, clockwork, crest } from '../walk/landmarks.ts'
import { highStreet } from '../walk/tenements.ts'
import { skyline } from '../walk/skyline.ts'
import { dressPlinth, lanterns } from '../walk/street-furniture.ts'
import { bin, furnished, lamps, pavementSigns, phone } from '../walk/forecourt.ts'
import { setts } from '../walk/setts.ts'
import { Stonework } from '../walk/millwork.ts'
import { sconces } from '../walk/close.ts'
import { court, level, runs, courtSamples } from '../walk/close-grade.ts'
import { cutClose } from '../walk/close-cut.ts'

test('the survey cut preserves interpolated paving outside the stairwell', () => {
  const { x0, x1, start, end } = court
  const left = x0 - 1,
    right = x1 + 1,
    bottom = start - 1,
    top = end + 1
  const pts = [
    [left, bottom],
    [right, bottom],
    [right, top],
    [left, bottom],
    [right, top],
    [left, top],
  ]
  const g = new T.BufferGeometry()
  g.setAttribute(
    'uv',
    new T.Float32BufferAttribute(
      pts.flatMap(([x, y]) => [x! - left, y! - bottom]),
      2,
    ),
  )
  g.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      pts.flatMap(([x, y]) => [x!, y!, 85]),
      3,
    ),
  )
  cutClose(g)
  const p = g.getAttribute('position'),
    uv = g.getAttribute('uv')
  let area = 0
  for (let i = 0; i < p.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => new T.Vector3().fromBufferAttribute(p, i + j)) as [
      T.Vector3,
      T.Vector3,
      T.Vector3,
    ]
    const n = b.sub(a).cross(c.sub(a)).z
    assert.ok(n > 0)
    area += n / 2
  }
  assert.ok(Math.abs(area - ((right - left) * (top - bottom) - (x1 - x0) * (end - start))) < 0.001)
  for (let k = 0; k < uv.count; k++) {
    assert.ok(Math.abs(p.getX(k) - left - uv.getX(k)) < 0.0001)
    assert.ok(Math.abs(p.getY(k) - bottom - uv.getY(k)) < 0.0001)
  }
})
test('the stair stones, rain cells and walkable grade agree on both flights', async () => {
  const city = await street()
  const grid = { ox: -46.26, oy: 331, width: 16, height: 208, scale: 8 }
  const floors = new Map<number, number>()
  courtSamples(grid, 0, (index, height) => floors.set(index, height))
  for (const r of runs)
    for (let j = 0; j < r.count; j++) {
      const i = Math.round((r.at + (j + 0.5) * r.step - grid.oy) * grid.scale)
      const y = grid.oy + i / grid.scale
      const z = level(y)
      assert.equal(floors.get(i * grid.width + 8), z)
      const ray = new T.Raycaster(new T.Vector3(-45.26, y, z + 2), new T.Vector3(0, 0, -1), 0, 3)
      const hits = ray.intersectObjects(city.children)
      assert.ok(hits.length > 0 && Math.abs(hits[0]!.point.z - z) < 0.005)
      assert.ok(hits[0]!.object.castShadow)
    }
})

async function street() {
  const root = new T.Group()
  const fabric = drapery()
  await skyline(root, [], async () => new T.Texture(), fabric)
  root.updateMatrixWorld()
  return root
}

test('stone mapping keeps each triangle once, including the hidden sides of the pedestal', () => {
  const city = new T.Group()
  const block = new T.BoxGeometry(1.3, 1.36, 1.2).translate(-47.237, 322.795, 87.6).toNonIndexed()
  const before = block.getAttribute('position')
  const g = new T.BufferGeometry()
  // One loose triangle touches the boundary. Preserve it in its old batch.
  const points = [...before.array, -47, 323, 87, -47, 325, 87, -46, 323, 87]
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(new Float32Array(points.length).fill(0.3), 3))
  city.add(new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })))
  const stone = new Stonework(1.74)
  dressPlinth(city, stone)
  assert.deepEqual(stone.p, [...before.array])
  assert.equal(g.index?.count, 3)
  assert.equal(stone.index.length + g.index!.count, points.length / 3)
  for (let i = 0; i < stone.uv.length; i += 6) {
    const [a, b, c, d, e, f] = stone.uv.slice(i, i + 6)
    assert.ok(Math.abs((c! - a!) * (f! - b!) - (e! - a!) * (d! - b!)) > 0.1)
  }
})

test('collision covers the kiosk, boards and lanterns in the pedestrian area', () => {
  for (const q of [phone, bin, ...lamps, ...pavementSigns]) assert.ok(furnished(q.x, q.y))
  assert.ok(furnished(-58.72, 333.67))
  assert.ok(!furnished(-57.1, 328.6))
})

test('street bays are pierced, with real reveals in front of reflective glass and curtained recesses', async () => {
  const city = await street()
  const along = new T.Vector3(20.77, 0.12, 0).normalize()
  const normal = new T.Vector3(-along.y, along.x, 0)
  const ray = new T.Raycaster()
  function layers(u: number, z: number) {
    const b = new T.Vector3(-67.7, 333.39, z).addScaledVector(along, u).addScaledVector(normal, -2)
    ray.set(b, normal)
    return ray.intersectObject(city, true).filter((h) => h.distance < 2.78)
  }
  const frame = layers(10.385 + 0.142, 91.244)
  assert.equal(frame[0]?.object.name, 'Crown glass')
  assert.ok(frame[0]!.distance > 2.16 && frame[0]!.distance < 2.21)
  assert.ok(!frame[0]!.object.castShadow)
  assert.ok(frame[1]!.distance > 2.35 && frame[1]!.object.castShadow)
  const stone = layers(10.385 + 1.015, 91.244)[0]!
  assert.ok(stone.distance < 2.01 && stone.object.castShadow)
  const door = layers(10.385 + 0.328, 86.803)[0]!
  assert.ok(door.distance > 2.09 && door.distance < 2.31)
})
test('the tower clears the ridge, its two clock hands advance at different rates, lanterns follow the circuit', async () => {
  const city = await street()
  const boundary = new T.Box3().setFromObject(city.getObjectByName('High Street roof')!)
  assert.ok(Math.abs(boundary.max.z - crest) < 0.005)
  const time = clockwork(city)
  const hands = city.getObjectByName('Hands') as T.Mesh
  assert.equal(hands.position.z, clockHeight)
  time(15.25)
  // The tip of a hand lies furthest from the axis of its face: at a quarter past three both point the same way, nearly.
  const place = hands.geometry.getAttribute('position'), each = place.count / 8
  for (const [k, angle] of [[0, 15.25 * Math.PI / 6], [4, 15.25 * 2 * Math.PI]] as const) {
    const tip = [...Array(each).keys()].map((i) => new T.Vector3().fromBufferAttribute(place, k * each + i)).filter((p) => Math.hypot(p.x, p.z) > 0.8)
    assert.equal(tip.length, each / 2)
    const at = tip.reduce((sum, p) => sum.add(p), new T.Vector3()).divideScalar(tip.length)
    assert.ok(Math.abs(Math.sin(Math.atan2(at.x, at.z) - angle)) < 1e-5 && Math.cos(Math.atan2(at.x, at.z) - angle) > 0)
  }
  const circuit = lanterns(city)
  const lights = city.children.filter((o): o is T.PointLight => o instanceof T.PointLight)
  assert.equal(lights.length, lamps.length + sconces.length)
  circuit(1)
  for (const light of lights) {
    assert.ok(light.intensity > 0 && light.castShadow)
    const { x, y, z } = light.position
    const mount = sconces.find((p) => p.x === x && p.y === y)
    if (mount) assert.equal(z, mount.z)
    else assert.ok(Math.abs(z - highStreet(x) - 4.18) < 1e-5 && lamps.some((p) => p.x === x && p.y === y))
  }
  circuit(0)
  assert.ok(lights.every((l) => l.intensity === 0))
})
test('the downhill road extension preserves the surveyed grade and has individual top and edge normals', () => {
  const elevation = (x: number, y: number) => highStreet(x) - 0.133 + 0.002 * (y - 316)
  const geometry = setts({ elevation })
  const p = geometry.getAttribute('position'),
    normal = geometry.getAttribute('normal')
  assert.ok(p.count > 50000)
  let tops = 0,
    shoulders = 0
  for (let i = 0; i < p.count; i++) {
    const h = p.getZ(i) - elevation(p.getX(i), p.getY(i))
    assert.ok(h > -0.006 && h < 0.025)
    const nz = normal.getZ(i)
    assert.ok(nz > 0.015 && nz <= 1)
    if (nz > 0.98) tops++
    if (nz < 0.8) shoulders++
  }
  assert.ok(tops > 0 && shoulders > tops)
})
