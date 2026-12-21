import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { modelY, model3, rigCar, type Vehicle } from '../walk/vehicle.ts'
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

const parked = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, distance: 0, turn: 0, curvature: 0, braking: false }
for (const spec of [modelY, model3]) {
  test(spec.model + ' fits the collision bounds and carries its own finishes and attribution', async () => {
    const { root, materials, parts, asset } = await fixture(spec)
    assert.match(asset.copyright ?? '', /Tesla.*CC BY 4\.0.*sketchfab\.com.*EdinburghRT/i)
    assert.match(asset.copyright ?? '', spec === modelY ? /763468712.*BaiLiping/ : /Ameer Studio/)
    const box = new T.Box3().setFromObject(root, true)
    assert.ok(Math.abs(box.min.z) < 0.001)
    assert.ok(Math.abs(box.max.z - (spec === modelY ? 1.624 : 1.409)) < 0.002)
    for (const end of [box.min, box.max]) {
      assert.ok(Math.abs(Math.abs(end.x) - spec.halfLength) < 0.025)
      assert.ok(Math.abs(Math.abs(end.y) - spec.halfWidth) < 0.01)
    }
    const paint = materials.get('paint')
    assert.ok(paint instanceof T.MeshPhysicalMaterial && paint.clearcoat > 0 && paint.vertexColors)
    for (const name of ['window', 'roof', 'lens', 'ruby']) {
      const glass = materials.get(name)!
      assert.ok(glass.transparent && !glass.depthWrite && glass.userData.threeRTThinReflection)
      assert.ok(!parts.some((part) => part.material === glass && part.castShadow))
    }
    assert.ok(parts.length <= 26)
    const triangles = parts.reduce((count, mesh) => count + mesh.geometry.index!.count / 3, 0)
    assert.ok(triangles > 0 && triangles <= 160000)
  })

  test(spec.model + ' has visible front and rear plates and unobstructed low beams', async () => {
    const { parts, headlights } = await fixture(spec)
    const [front, rear] = spec === modelY ? [0.51, 0.823] : [0.428, 0.732]
    for (const sign of [-1, 1]) {
      const eye = new T.Vector3(3 * sign, 0, sign > 0 ? front : rear)
      const ray = new T.Raycaster(eye, new T.Vector3(-sign, 0, 0))
      assert.equal(ray.intersectObjects(parts, false)[0]?.object.name, 'body-plates')
    }
    // Look back at the source so that front-facing lenses can block it.
    for (const spot of headlights) {
      const end = spot.target.getWorldPosition(new T.Vector3())
      const ray = spot.getWorldPosition(new T.Vector3()).sub(end)
      const cast = new T.Raycaster(end, ray.clone().normalize(), 0, ray.length())
      assert.equal(cast.intersectObjects(parts, false).length, 0)
    }
  })

  test(spec.model + ' rolls four rigid wheels about their own spindles at road speed', async () => {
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

  test(spec.model + ' steers the front pair into the bend and rolls the inside wheels more slowly', async () => {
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

  test(spec.model + ' turns the dipped beams with the body and brakes independently of the light switch', async () => {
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
      for (const name of ['projector', 'tail', 'running']) {
        assert.equal(materials.get(name)!.emissiveIntensity > 0, beams)
      }
      assert.equal(materials.get('stop')!.emissiveIntensity, 0)
      const tail = materials.get('tail')!
      const idle = tail.emissiveIntensity
      update({ ...pose, braking: true }, beams)
      assert.ok(tail.emissiveIntensity > idle)
      assert.ok(materials.get('stop')!.emissiveIntensity > 0)
      assert.equal(materials.get('projector')!.emissiveIntensity, beams ? spec.projectorIntensity : 0)
    }
  })
}
