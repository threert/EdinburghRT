import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { ultraRed, pearlWhite, type Vehicle } from '../walk/vehicle-spec.ts'
import { rigCar } from '../walk/vehicle.ts'
import { motor } from '../walk/traffic.ts'

async function fixture(spec: Vehicle) {
  const file = readFileSync(join(import.meta.dirname, '../walk/scene', spec.model + '.bin'))
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, '')
  const car = rigCar(spec, gltf.scene)
  car.root.updateMatrixWorld(true)
  const materials = new Map<string, T.MeshStandardMaterial>()
  const parts: T.Mesh[] = []
  gltf.scene.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    parts.push(o)
    materials.set(o.material.name, o.material)
  })
  return { ...car, materials, parts, asset: gltf.asset }
}

const parked = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, distance: 0, turn: 0, curvature: 0, wheel: 0, steer: 0, braking: false }
for (const spec of [ultraRed, pearlWhite]) {
  test(spec.registration + ' fits the collision bounds and carries its own finishes and attribution', async () => {
    const { root, materials, parts, asset } = await fixture(spec)
    assert.match(asset.copyright ?? '', /Tesla Model Y Performance.*BloxBloger.*CC BY-NC 4\.0.*sketchfab\.com.*EdinburghRT/i)
    assert.ok(asset.copyright?.includes('https://sketchfab.com/3d-models/2026-tesla-model-y-performance-8a0bc252f9da4015a02a7bd99efd4847'))
    assert.ok(asset.copyright?.includes('https://creativecommons.org/licenses/by-nc/4.0/'))
    assert.match(asset.copyright ?? '', /Noncommercial use only.*jamesalmeida.*EdinburghRT adapted/)
    assert.doesNotMatch(asset.copyright ?? '', /github\.com|showroom|project permission/i)
    const box = new T.Box3().setFromObject(root, true)
    assert.ok(Math.abs(box.min.z) < 0.001)
    assert.ok(Math.abs(box.max.z - 1.6523) < 0.002)
    for (const end of [box.min, box.max]) {
      assert.ok(Math.abs(Math.abs(end.x) - spec.halfLength) < 0.025)
      assert.ok(Math.abs(Math.abs(end.y) - spec.halfWidth) < 0.01)
    }
    const paint = materials.get('paint')
    assert.ok(paint instanceof T.MeshPhysicalMaterial && paint.clearcoat > 0 && paint.vertexColors)
    for (const name of ['window', 'roof', 'lens', 'ruby']) {
      const glass = materials.get(name)!
      assert.ok(glass.transparent && !glass.depthWrite)
      assert.ok(!parts.some((part) => part.material === glass && part.castShadow))
    }
    assert.ok(parts.length <= 42)
    // Keep the complete refined panels, including lenses, tyre tread and cabin.
    const shell = parts.filter((mesh) => mesh.name !== spec.registration)
    assert.equal(parts.length - shell.length, 1)
    assert.equal(shell.reduce((sum, mesh) => sum + mesh.geometry.index!.count / 3, 0), 828908)
    for (const part of shell) assert.equal(part.geometry.attributes.color!.count, part.geometry.attributes.position!.count)
    for (const name of ['projector', 'recess']) assert.ok(materials.get(name)?.emissiveMap instanceof T.DataTexture)
  })

  test(spec.registration + ' has visible front and rear plates and unobstructed low beams', async () => {
    const { parts, headlights } = await fixture(spec)
    const [front, rear] = [0.544, 0.53]
    for (const sign of [-1, 1]) {
      const eye = new T.Vector3(3 * sign, 0, sign > 0 ? front : rear)
      const ray = new T.Raycaster(eye, new T.Vector3(-sign, 0, 0))
      const hits = ray.intersectObjects(parts, false)
      assert.equal(hits[0]?.object.name, spec.registration)
      assert.equal(hits[1]?.object.name, 'body-plates')
    }
    // Look back at the source so that front-facing lenses can block it.
    for (const spot of headlights) {
      const end = spot.target.getWorldPosition(new T.Vector3())
      const ray = spot.getWorldPosition(new T.Vector3()).sub(end)
      const cast = new T.Raycaster(end, ray.clone().normalize(), 0, ray.length())
      assert.equal(cast.intersectObjects(parts, false).length, 0)
    }
  })

  test(spec.registration + ' rolls four rigid wheels about their own spindles at road speed', async () => {
    const { root, update, parts } = await fixture(spec)
    const positions = parts.map((mesh) => mesh.geometry.getAttribute('position'))
    for (const [end, axle] of [['front', spec.front], ['rear', spec.rear]] as const) {
      for (const side of ['Left', 'Right']) {
        const hub = root.getObjectByName(end + side)!
        const centre = hub.getWorldPosition(new T.Vector3())
        assert.ok(Math.abs(centre.x - axle.x) < 0.001)
        assert.ok(Math.abs(centre.y - (side === 'Left' ? 1 : -1) * axle.track / 2) < 0.004)
        assert.ok(centre.z > 0.33 && centre.z < 0.38)
        for (let step = 0; step < 12; step++) {
          const distance = step * spec.cruise / 30
          update({ ...parked, x: distance, distance }, false)
          root.updateMatrixWorld(true)
          assert.ok(Math.abs(hub.rotation.x * centre.z - distance) < 1e-6)
          assert.ok(Math.abs(new T.Box3().setFromObject(hub, true).min.z) < 0.001)
        }
        update(parked, false)
      }
    }
    for (const [i, mesh] of parts.entries()) {
      assert.equal(mesh.geometry.getAttribute('position'), positions[i])
      const position = positions[i]
      assert.ok(position instanceof T.BufferAttribute && position.version === 0)
    }
  })

  test(spec.registration + ' steers the front pair into the bend and rolls the inside wheels more slowly', async () => {
    const { root, update } = await fixture(spec)
    const sign = spec.direction
    const route = motor({ elevation: () => 0 }, spec, 13 - sign * 3)
    const away = { x: 0, y: 0 }
    const inner = sign === 1 ? 'Left' : 'Right', outer = sign === 1 ? 'Right' : 'Left'
    const wheel = (end: string, side: string) => root.getObjectByName(end + side)!
    const angle = (side: string) => wheel('front', side).rotation.y * sign
    for (let i = 0; i < 18; i++) update(route.advance(3 / (18 * spec.cruise), away), false)
    root.updateMatrixWorld(true)
    assert.ok(angle(inner) > angle(outer) && angle(outer) > 0.07 && angle(inner) < 0.09)
    for (const end of ['front', 'rear']) {
      const inside = wheel(end, inner), outside = wheel(end, outer)
      assert.ok(inside.rotation.x > 0 && inside.rotation.x < outside.rotation.x)
      for (const hub of [inside, outside]) {
        if (end === 'rear') assert.equal(hub.rotation.y, 0)
        assert.ok(Math.abs(new T.Box3().setFromObject(hub, true).min.z) < 0.001)
      }
    }
    const held = route.advance(0, away)
    assert.deepEqual(route.advance(0, away), held)
    for (let i = 0; i < 18; i++) update(route.advance(3 / (18 * spec.cruise), away), false)
    assert.ok(Math.abs(angle(inner)) + Math.abs(angle(outer)) < 1e-10)
  })

  test(spec.registration + ' turns the dipped beams with the body and brakes independently of the light switch', async () => {
    const { root, update, headlights, materials } = await fixture(spec)
    const pose = { ...parked, x: -3, y: 1, z: 7, yaw: Math.PI / 2 }
    assert.equal(headlights.length, 2)
    assert.ok(headlights[1]!.angle > headlights[0]!.angle)
    for (const beams of [true, false, true]) {
      update(pose, beams)
      root.updateMatrixWorld(true)
      for (const spot of headlights) {
        const direction = spot.target.getWorldPosition(new T.Vector3())
          .sub(spot.getWorldPosition(new T.Vector3())).normalize()
        assert.ok(direction.y > 0.98 && direction.z < -0.05 && spot.distance > 10 && spot.castShadow)
        assert.equal(spot.intensity > 0, beams)
      }
      for (const name of ['projector', 'tail', 'running', 'recess', 'stop']) {
        assert.equal(materials.get(name)!.emissiveIntensity > 0, beams)
      }
      const stop = materials.get('stop')!.emissiveIntensity
      const tail = materials.get('tail')!
      const idle = tail.emissiveIntensity
      update({ ...pose, braking: true }, beams)
      assert.ok(tail.emissiveIntensity > idle)
      assert.ok(materials.get('stop')!.emissiveIntensity > stop)
      assert.equal(materials.get('projector')!.emissiveIntensity, beams ? spec.projectorIntensity : 0)
    }
  })
}

test('the two finishes share immutable geometry while steering, braking and paint are independent', async () => {
  const file = readFileSync(join(import.meta.dirname, '../walk/scene', ultraRed.model + '.bin'))
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, '')
  const copy = scene.clone()
  const red = rigCar(ultraRed, scene), white = rigCar(pearlWhite, copy)
  const paint = (root: T.Group) => root.getObjectByName('body-paint') as T.Mesh<T.BufferGeometry, T.MeshPhysicalMaterial>
  assert.equal(paint(red.root).geometry, paint(white.root).geometry)
  assert.notEqual(paint(red.root).material, paint(white.root).material)
  assert.equal(paint(red.root).material.color.getHex(), 0xa50c19)
  assert.equal(paint(white.root).material.color.getHex(), 0xf4f3ee)
  assert.equal(red.root.getObjectByName(pearlWhite.registration), undefined)
  assert.equal(white.root.getObjectByName(ultraRed.registration), undefined)
  red.update({ ...parked, distance: 2, braking: true }, true)
  white.update(parked, false)
  const stop = (root: T.Group) => (root.getObjectByName('body-stop') as T.Mesh).material as T.MeshStandardMaterial
  assert.ok(stop(red.root).emissiveIntensity > 0)
  assert.equal(stop(white.root).emissiveIntensity, 0)
  assert.ok(red.root.getObjectByName('frontLeft')!.rotation.x > 0)
  assert.equal(white.root.getObjectByName('frontLeft')!.rotation.x, 0)
})
