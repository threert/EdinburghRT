import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import plan from '../walk/quality.json' with { type: 'json' }
import manifest from '../threert.json' with { type: 'json' }
import { adapt, budget, room } from '../walk/quality.ts'
import { levels, type Draw } from '../walk/light.ts'
import { crowds } from '../walk/walkers.ts'

test('every axis of the plan can be read by any backend', () => {
  const known = ['gpu', 'script', 'encode', 'memory']
  assert.equal(new Set(plan.axes.map((axis) => axis.name)).size, plan.axes.length)
  assert.equal(plan.rateRank.length, plan.rates.length - 1)
  for (const axis of plan.axes as { name: string; relieves: string[]; steps: string[]; rank?: number[]; needs?: number[]; watts?: number[] }[]) {
    assert.ok(axis.steps.length > 1 && axis.relieves.length && axis.relieves.every((r) => known.includes(r)), axis.name)
    // Decided before loading by what it needs, or on the way by its rank.
    if (axis.needs) {
      assert.equal(axis.needs.length, axis.steps.length, axis.name)
      assert.equal(axis.needs.at(-1), 0, `${axis.name}: the last step fits everywhere`)
      if (axis.watts) assert.deepEqual([axis.watts.length, axis.watts.at(-1)], [axis.steps.length, 0], axis.name)
    } else assert.equal(axis.rank!.length, axis.steps.length - 1, axis.name)
    const traced = (plan.traced.ranks as Record<string, number[]>)[axis.name]
    if (traced) assert.ok(traced.length === axis.rank!.length && traced.every((n, i) => n > (traced[i - 1] ?? plan.traced.rateRank[0]!)), `${axis.name}: traced, the frame rate goes first`)
    const order = axis.needs ? axis.needs.map((bytes) => -bytes) : axis.rank!
    assert.ok(order.every((n, i) => !i || n > order[i - 1]!), `${axis.name}: each step costs the game more than the one before`)
  }
})

test('threert.json says of the survey what the plan says', () => {
  assert.deepEqual(Object.values(manifest.needs), [{ watts: plan.axes.find((axis) => axis.name === 'street')!.watts![0] }])
})

test('every step of the crowd has people that are there, and at the end those who can be bumped into', () => {
  assert.equal(crowds.length, plan.axes.find((axis) => axis.name === 'crowd')!.steps.length)
  assert.deepEqual(crowds[0], { reach: Infinity, unhurried: Infinity })
  assert.ok(crowds.every((c, i) => !i || c.reach < crowds[i - 1]!.reach || c.unhurried < crowds[i - 1]!.unhurried))
  // The camera makes room for people up to 5 m away (headroom.ts), whether they are drawn or not.
  assert.equal(crowds.at(-1)!.reach, 5)
})

test('what was chosen before loading is said again with the rest, and without a controller all is as authored', async () => {
  const light = async () => ({})
  assert.deepEqual(await room(light), { street: 0, textures: 0 })
  assert.equal(adapt({}), undefined)
  const said: { axes: { name: string; level?: number }[] }[] = []
  const host = globalThis as { ThreeRT?: unknown }
  host.ThreeRT = { quality: { declare: (next: (typeof said)[0]) => (said.push(next), { level: { street: 1, textures: 2 }, target: 60 }) } }
  try {
    assert.deepEqual(await room(light), { street: 1, textures: 2 })
    assert.deepEqual(said[0]!.axes.map((axis) => axis.name), ['street', 'textures'])
    adapt({ crowd() {} }, { crowd: 1 })
    const level = Object.fromEntries(said[1]!.axes.map((axis) => [axis.name, axis.level]))
    assert.deepEqual([level.street, level.textures, level.crowd, level.lens], [1, 2, 1, undefined])
    adapt({}, {}, true)
    assert.equal((said.pop() as unknown as { rateRank: number[] }).rateRank[0], plan.traced.rateRank[0])
    // A package without the light street.
    await room(() => Promise.reject(new Error('404')))
    assert.deepEqual(said[2]!.axes.map((axis) => axis.name), ['textures'])
  } finally { delete host.ThreeRT }
})

test('a page without a controller goes by the bytes it may take, whatever the device is called', async () => {
  const none = () => Promise.reject(new Error('no light street'))
  const textures = async (hand: boolean, memory?: number) => (await room(none, budget(hand, memory))).textures
  // A phone that says nothing, a big one, a small one, the smallest; a computer that says nothing, a small one.
  assert.deepEqual(await Promise.all([textures(true, 4), textures(true, 8), textures(true, 2), textures(true, 1)]), [1, 1, 1, 2])
  assert.deepEqual(await Promise.all([textures(false, 8), textures(false, 4), textures(false, 2)]), [0, 0, 1])
  assert.deepEqual(await room(async () => ({}), budget(true, 4)), { street: 1, textures: 1 })
})

test('a part is as coarse as its distance allows, and gone where nobody sees it', () => {
  // Two levels, 300 and 30 indices, 5 cm apart, for a cell of 5 m radius: near, far, and behind the camera.
  const part = (id: number, z: number) =>
    ({ id, piece: [0, 100, [0, 300], [300, 30], [0, 0.05], [0, 0, z, 5]], centre: new T.Vector3(0, 0, z), radius: 5, view: [0, 0], sun: [0, 0] }) as unknown as Draw['parts'][0]
  const parts = [part(0, -4), part(1, -120), part(2, 40), part(3, -15)], mesh = new T.Mesh()
  const camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 1000)
  let blind = false
  const choose = levels([{ mesh, parts }], () => (blind ? { sees: (id) => id !== 1, shades: (id) => id === 3 } : undefined))
  const counts = () => parts.map((p) => p.view[1])
  choose(camera, 360, 1, false)
  assert.deepEqual(counts(), [300, 30, 0, 300])
  choose(camera, 360, 4, false)
  assert.deepEqual(counts(), [300, 30, 0, 30], 'more pixels of error')
  // Rays see what the camera does not.
  blind = true
  choose(camera, 360, 1, true)
  assert.deepEqual(counts(), [300, 30, 30, 300])
  choose(camera, 360, 1, false)
  assert.deepEqual(counts(), [300, 0, 0, 300], 'behind the houses')
  assert.ok(mesh.visible)
  // The camera leans over a walker, whose model at rest ends 20 cm below the picture. The pose may reach into it.
  const walker = { id: -1, piece: [0, 100, [0], [300], [0], [0, -2.4, -1, 1.2]], centre: new T.Vector3(0, -2.4, -1), radius: 1.2, view: [0, 0], sun: [0, 0] } as unknown as Draw['parts'][0]
  const still = { ...walker }
  levels([{ mesh: new T.Mesh(), parts: [walker], moves: true }, { mesh: new T.Mesh(), parts: [still] }], () => undefined)(camera, 360, 1, false)
  assert.deepEqual([walker.view[1], still.view[1]], [300, 0])
})
