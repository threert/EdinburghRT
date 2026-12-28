import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3, type SkinnedMesh } from 'three/webgpu'
import { fixture } from './rig.ts'
import { strideLength, walkingSpeed, type Movement } from '../walk/locomotion.ts'

const height = (x: number, y: number) => 0.041 * x - 0.038 * y
const still = (): Movement => ({ x: 0, y: 0, yaw: 0, speed: 0, cycle: 0, seconds: 0, continuous: true })
async function stage() {
  const { root, pose, scene, maps } = await fixture(height)
  const mesh = scene.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh
  const p = new Vector3(),
    attr = mesh.geometry.getAttribute('position')
  const markers = [[], []] as [number[], number[]]
  for (let i = 0; i < attr.count; i++) {
    if (attr.getY(i) < 0.046 && i % 3 === 0) markers[attr.getX(i) < 0 ? 1 : 0].push(i)
  }
  const bones = ['Hips', 'Head', 'LeftHand', 'LeftFoot', 'RightFoot'].map((n) => scene.getObjectByName(n)!)
  function tick(body: Movement) {
    pose(body)
    root.updateMatrixWorld(true)
    const floor = markers.map((ids) => {
      let min = Infinity
      for (const i of ids) {
        p.fromBufferAttribute(attr, i)
        mesh.applyBoneTransform(i, p).applyMatrix4(mesh.matrixWorld)
        min = Math.min(min, p.z - height(p.x, p.y))
      }
      return min
    })
    const joints = bones.map((b) => b.getWorldPosition(new Vector3()))
    return { floor, joints }
  }
  return { tick, maps, mesh }
}

test('the playable import keeps all PBR inputs, hierarchy and a stable paused pose', async () => {
  const { tick, maps, mesh } = await stage()
  assert.equal(mesh.skeleton.bones.length, 24)
  assert.ok(
    maps.normalTexture &&
      maps.pbrMetallicRoughness.baseColorTexture &&
      maps.pbrMetallicRoughness.metallicRoughnessTexture,
  )
  const s = { ...still(), facing: 0.23, turn: 0.4, speed: walkingSpeed, cycle: 0.21 }
  const sample = tick(s)
  for (let i = 0; i < 32; i++) {
    const current = tick(s)
    for (const [j, bone] of current.joints.entries()) assert.ok(sample.joints[j]!.distanceTo(bone) < 1e-5)
  }
})

test('a warp at paused time releases both world-space foot plants immediately', async () => {
  const { tick } = await stage()
  tick(still())
  const target = { ...still(), x: 32.41, y: 13.6, yaw: 2.84 }
  const instance = tick(target)
  const fresh = tick({ ...target, continuous: false })
  for (const [i, b] of instance.joints.entries()) assert.ok(b.distanceTo(fresh.joints[i]!) < 0.00001)
  for (const z of instance.floor) assert.ok(Math.abs(z) < 0.014)
})

test('contact, ankle pin and the loop seam on a sloped floor', async () => {
  const { tick } = await stage()
  const body = { ...still(), speed: walkingSpeed }
  const length = strideLength(body.speed)
  let previous, anchor
  for (let i = 0; i < 240; i++) {
    body.x = (i * length) / 120
    body.cycle = body.x / length
    body.seconds = body.x / body.speed
    const { joints, floor } = tick(body)
    const support = Math.min(...floor)
    assert.ok(support >= -0.011 && support < 0.022, 'sole height ' + support + ' at ' + i)
    if (i === 14) anchor = joints[3]!.clone()
    if (anchor && i <= 41) assert.ok(Math.hypot(joints[3]!.x - anchor.x, joints[3]!.y - anchor.y) < 0.006)
    if (previous) for (const j of [3, 4]) assert.ok(joints[j]!.distanceTo(previous[j]!) < 0.069, 'slip at ' + i)
    previous = joints
  }
})

test('a stationary half-turn steps with alternate feet and settles', async () => {
  const { tick } = await stage()
  const activity = new Set<number>()
  for (let i = 0; i <= 180; i++) {
    const t = i / 60,
      u = Math.min(t * 0.5, 1)
    const { floor } = tick({
      ...still(),
      yaw: Math.PI * u * u * (3 - 2 * u),
      seconds: t,
      turn: 3 * Math.PI * u * (1 - u),
    })
    assert.ok(Math.min(...floor) < 0.013)
    assert.ok(Math.min(...floor) > -0.012)
    floor.forEach((z, k) => {
      if (z > 0.043) activity.add(k)
    })
    if (i === 180) assert.ok(Math.max(...floor) < 0.01)
  }
  assert.equal(activity.size, 2)
})
