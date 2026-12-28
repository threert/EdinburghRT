import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { BUTTONS, NOWHERE, type Pad, type Shown } from '@threert/three/play'
import { idle, type Action } from '../walk/actions.ts'
import { shortcuts } from '../walk/controls.ts'
import { cast as people } from '../walk/footpath.ts'
import look from '../walk/look.ts'
import { session } from '../walk/session.ts'
import shown, { bodies, cast, circuits } from '../walk/shown.ts'
import { simulate } from '../walk/simulation.ts'
import { origin } from '../walk/site.ts'
import { umbrella } from '../walk/umbrella.ts'
import { ultraRed, wheelRadius } from '../walk/vehicle-spec.ts'
import { rigCar } from '../walk/vehicle.ts'
import { street } from './street.ts'

const [east, north, high] = origin
const world = {
  inside: (x: number, z: number, r: number) => street.inside(x + east, north - z, r),
  floor: (x: number, z: number) => { const h = street.elevation(x + east, north - z); return Number.isFinite(h) ? h - high : NOWHERE },
}
/** The axes and the place of one thing in a picture, as ThreeRT's play.ts says it. */
function frame({ x, y, z, yaw, pitch, roll }: Shown) {
  const ahead = new T.Vector3(Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch))
  const left = new T.Vector3(Math.sin(yaw), 0, -Math.cos(yaw)), up = ahead.clone().cross(left)
  return new T.Matrix4().makeBasis(left, up, ahead).multiply(new T.Matrix4().makeRotationZ(roll)).setPosition(x, y, z)
}
/** From the axes of the survey to those of a scene with y up. */
const upright = new T.Matrix4().set(0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1)
const inWorld = (o: T.Object3D) => new T.Matrix4().set(1, 0, 0, -east, 0, 0, 1, -high, 0, -1, 0, north, 0, 0, 0, 1).multiply(o.matrixWorld)
function same(a: T.Matrix4, b: T.Matrix4, what: string, by = 1e-6) {
  a.elements.forEach((v, i) => assert.ok(Math.abs(v - b.elements[i]!) < by, `${what}: ${a.elements.map((v) => v.toFixed(4))}, not ${b.elements.map((v) => v.toFixed(4))}`))
}
const nothing: Pad = { move: { x: 0, y: 0 }, look: { x: 0, y: 0 }, held: 0, pressed: 0 }

test('a renderer without three.js is told of everybody where the walk has them', () => {
  const { picture, advance } = shown(world), twin = simulate(street), at = (name: string) => picture.shown.flatMap((o, i) => (cast[o.body] === name ? [i] : []))
  assert.equal(picture.shown.length, 1 + people.length + people.filter(({ canopy }) => canopy !== undefined).length + 2 * 5)
  assert.deepEqual(look.cast, cast)
  assert.deepEqual([picture.light!.lamps.length, Object.keys(look.lamps)], [circuits.length, circuits])
  // Hubs as the model of the car has them, without the rest of it.
  const scene = new T.Group()
  for (const [name, x, z] of [['frontLeft', 1, 'front'], ['frontRight', -1, 'front'], ['rearLeft', 1, 'rear'], ['rearRight', -1, 'rear']] as const) {
    const hub = new T.Group()
    hub.name = name
    hub.position.set((x * ultraRed[z].track) / 2, wheelRadius, ultraRed[z].x)
    scene.add(hub)
  }
  for (const name of ['projector', 'recess', 'tail', 'running', 'stop']) scene.add(new T.Mesh(new T.BufferGeometry(), new T.MeshStandardMaterial({ name })))
  const car = rigCar(ultraRed, scene), [red] = at(bodies.car(ultraRed))
  let rolled = 0, walked = 0
  for (let n = 0; n < 900; n++) {
    advance(1 / 30, nothing)
    twin.advance(1 / 30, idle())
    if (n % 60) continue
    const pose = twin.state.cars[0]
    car.update(pose, false)
    car.root.updateMatrixWorld(true)
    const own = frame(picture.shown[red!]!)
    same(own, inWorld(car.root).multiply(upright.clone().invert()), 'the car')
    for (const [k, name] of ['frontLeft', 'frontRight', 'rearLeft', 'rearRight'].entries()) {
      const wheel = picture.shown[red! + 1 + k]!
      assert.deepEqual([wheel.on, cast[wheel.body]], [red, bodies.wheels[k % 2]])
      same(own.clone().multiply(frame(wheel)), inWorld(scene.getObjectByName(name)!), name)
    }
    rolled = Math.max(rolled, pose.distance)
    twin.state.people.forEach((who, i) => {
      const o = picture.shown[at(people[i]!.model)[people.slice(0, i).filter(({ model }) => model === people[i]!.model).length]!]!
      const p = new T.Vector3(who.x - east, who.z - high, north - who.y)
      assert.ok(p.distanceTo(new T.Vector3(o.x, o.y, o.z)) < 1e-6 && o.phase === who.cycle, people[i]!.model)
      walked = Math.max(walked, who.cycle)
    })
  }
  assert.ok(rolled > 50 && walked > 10)
})

test('an umbrella points where the browser has it', () => {
  // The guided walk comes into the shower: see it go up, and compare its shaft with the browser's for how far it is.
  const { picture, advance } = shown(world), twin = simulate(street), who = people.findIndex(({ canopy }) => canopy !== undefined)
  const covers = picture.shown.filter((o) => cast[o.body]!.startsWith('umbrella')), root = new T.Group(), hand = new T.Bone(), show = umbrella(root, hand, 0xffffff)
  root.add(hand)
  hand.position.set(0.1, 0.2, 1.1)
  const seen = new Set<number>()
  twin.press(shortcuts.a as Action)
  for (let n = 0; n < 1800; n++) {
    advance(1 / 30, { ...nothing, pressed: n ? 0 : 1 << BUTTONS.south })
    twin.advance(1 / 30, idle())
    const { open } = twin.state.people[who]!, cover = covers[0]!
    show(T.MathUtils.smoothstep(open, 0, 1))
    root.updateMatrixWorld(true)
    const group = root.children.find((o) => o !== hand)!
    // What lies along the shaft: in the browser its z, here a body's y. Up in the survey is z, and ahead x.
    const [ahead, left, up] = new T.Vector3(0, 0, 1).applyQuaternion(group.quaternion).toArray()
    const shaft = new T.Vector3().setFromMatrixColumn(frame(cover), 1)
    assert.ok(shaft.distanceTo(new T.Vector3(left, up, ahead)) < 1e-6, `open ${open}: ${shaft.toArray()}`)
    assert.ok(Math.abs(hand.position.z + cover.y - group.position.z) < 1e-9)
    assert.ok(Math.abs(cover.phase - (group.children[1] as T.Mesh).morphTargetInfluences![0]!) < 1e-9)
    seen.add(Math.round(open * 10))
  }
  assert.ok(seen.size > 5, [...seen].join())
})
test('thumbs on the HUD are as good as sticks, and the crowd gets smaller where a device asks for that', () => {
  let left = 0
  const { picture, advance, hands } = shown({ ...world, leave: () => { left++ } }), { eye } = picture
  const run = (n: number) => { for (let i = 0; i < n; i++) advance(1 / 30, nothing) }
  run(30)
  const before = { ...eye }, { yaw } = picture
  session.move.y = -1
  run(30)
  session.move.y = 0
  assert.ok(Math.hypot(eye.x - before.x, eye.z - before.z) > 0.5)
  session.look.x = 0.8
  run(30)
  session.look.x = 0
  assert.ok(Math.abs(picture.yaw - yaw) > 0.3)
  session.leave!()
  assert.equal(left, 1)
  // Everybody, then those nearby with what they carry.
  const there = () => picture.shown.filter(({ hidden }) => !hidden), all = there().length, player = picture.shown[0]!
  assert.equal(all, picture.shown.length)
  hands!.crowd!(4)
  run(1)
  for (const it of picture.shown) if (it.on < 0 && it.hidden) assert.ok(Math.hypot(it.x - player.x, it.z - player.z) >= 15)
  for (const it of picture.shown) if (it.on >= 0) assert.equal(it.hidden, picture.shown[it.on]!.hidden)
  assert.ok(there().length < all)
  hands!.crowd!(0)
  run(1)
  assert.equal(there().length, all)
})
