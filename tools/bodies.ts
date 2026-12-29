// What moves in the walk, each by itself and without a renderer: the player, those who pass by, the cars, their wheels and
// the umbrellas. tools/prepare.ts puts them beside the street. walk/shown.ts says where each of them is.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { seat, walkingRig } from '../walk/citizen.ts'
import { pace as strolling } from '../walk/crowd.ts'
import { cast } from '../walk/footpath.ts'
import { locomotion } from '../walk/humanoid.ts'
import { pace } from '../walk/locomotion.ts'
import { bodies, breath, clips } from '../walk/shown.ts'
import { umbrella } from '../walk/umbrella.ts'
import { rigCar } from '../walk/vehicle.ts'
import { pearlWhite, ultraRed, type Vehicle } from '../walk/vehicle-spec.ts'
import { unpack } from './figure.ts'
import { folder } from './street.ts'

type Facts = { body?: string; poses?: object; joints?: Record<string, T.Object3D>; surface?: string; group?: string; importance?: number; mapped?: number }
type Describe = <O extends T.Object3D>(object: O, facts: Facts) => O
const flat = () => 0

/** From the axes of the survey, x ahead and z up, to those of a thing by itself: z ahead, y up. */
function upright(o: T.Object3D) {
  const turned = new T.Group(), own = new T.Group()
  turned.quaternion.set(-0.5, -0.5, -0.5, 0.5)
  turned.add(o)
  own.add(turned)
  return own
}
/** Which clip a pose is of, and how far through that. */
function poseOf(all: Record<string, number>, pose: number) {
  for (const [clip, count] of Object.entries(all)) {
    if (pose < count) return { clip, at: pose / count }
    pose -= count
  }
  throw Error('no such pose')
}

/** `pictures`: what the figures wear, as the files have it. */
export async function movers(describe: Describe) {
  const all: T.Object3D[] = [], pictures = new Map<string, Buffer>()
  const count = (all: Record<string, number>) => Object.values(all).reduce((a, b) => a + b)

  async function figure(role: string) {
    const { scene, animations, maps, images, textures } = await unpack(role)
    pictures.set(role, images[textures[maps.pbrMetallicRoughness.baseColorTexture.index]!.source]!)
    const skin = scene.getObjectByProperty('isSkinnedMesh', true) as T.SkinnedMesh
    skin.material = new T.MeshStandardMaterial({ map: Object.assign(new T.Texture(), { name: role, flipY: false }), roughness: 0.8 })
    describe(skin, { surface: role })
    return { scene, animations }
  }
  const player = await figure('space-marine'), hero = locomotion(player.scene, player.animations, flat)
  all.push(describe(upright(hero.root), {
    body: bodies.player,
    poses: {
      count: count(clips.player), seconds: 1.13, clips: clips.player,
      set(pose: number) {
        const { clip, at } = poseOf(clips.player, pose), still = clip === 'idle'
        hero.pose({ x: 0, y: 0, yaw: 0, speed: still ? 0 : pace[clip as 'walk' | 'run'], cycle: still ? 0 : at, seconds: still ? at * breath : 0, continuous: false })
      },
    },
  }))
  for (const role of new Set(cast.map(({ model }) => model))) {
    const { scene, animations } = await figure(role), { root, hand, pose } = walkingRig(scene, animations, flat)
    const who = cast.findIndex(({ model }) => model === role), covers = cast.some(({ model, canopy }) => model === role && canopy !== undefined), own = covers ? clips.covered : clips.walker
    all.push(describe(upright(root), {
      body: role, joints: { hand },
      poses: {
        count: count(own), seconds: 1.2, clips: own,
        set(n: number) {
          const { clip, at } = poseOf(own, n)
          pose({ x: 0, y: 0, yaw: 0, speed: strolling(who), cycle: at, seconds: 0, continuous: false, ...(clip === 'under' && { parasol: 1 }) })
        },
      },
    }))
  }
  // Open and shut: between the two its corners go straight.
  for (const shade of new Set(cast.flatMap(({ canopy }) => canopy ?? []))) {
    const root = new T.Group(), open = umbrella(root, new T.Bone(), shade, true), group = root.children[0]!
    const cloth = group.children[0] as T.Mesh
    describe(cloth, { surface: bodies.umbrella(shade) })
    all.push(describe(upright(root), {
      body: bodies.umbrella(shade),
      poses: { count: 2, seconds: 1, clips: { open: { count: 2, once: true } }, set(pose: number) { open(pose); group.position.set(0, 0, 0); group.rotation.set(0, 0, 0) } },
    }))
  }

  const car = readFileSync(join(folder, `${ultraRed.model}.bin`)), load = async () => (await new GLTFLoader().parseAsync(car.buffer.slice(car.byteOffset, car.byteOffset + car.byteLength) as ArrayBuffer, '')).scene
  for (const spec of [ultraRed, pearlWhite] as Vehicle[]) {
    const scene = await load(), { root } = rigCar(spec, scene), driver = seat((await figure(spec.driver)).scene, spec.footDrop), red = spec === ultraRed
    driver.position.fromArray(spec.seat)
    root.add(driver)
    for (const name of ['frontLeft', 'frontRight', 'rearLeft', 'rearRight']) {
      const wheel = scene.getObjectByName(name)!, side = name.endsWith('Left') ? 0 : 1
      wheel.traverse((o) => { if (o instanceof T.Mesh) describe(o, { surface: `wheel ${(o.material as T.Material).name}` }) })
      // Those of both cars are alike, and so are the front ones and the rear ones.
      if (red && name.startsWith('front')) describe(wheel, { body: bodies.wheels[side] })
      else wheel.removeFromParent()
    }
    root.traverse((o) => {
      if (!(o instanceof T.Mesh) || (o as unknown as T.SkinnedMesh).isSkinnedMesh) return
      const m = o.material as T.MeshStandardMaterial, shines = LIGHTS[m.name]
      if (wheelOf(o)) return
      if (shines) m.emissiveIntensity = shines.power * bright(m.emissiveMap)
      // The silver of a plaque as large as a hand: its mean will do.
      if (m.map) m.color.multiplyScalar(bright(m.map))
      m.map = m.emissiveMap = null
      describe(o, { surface: `${shines && !shines.of ? bodies.rear(spec) : m.name === 'paint' ? bodies.car(spec) : 'car'} ${m.name}`, ...(shines && { group: shines.of ?? bodies.rear(spec) }), ...(PRINT.has(m.name) && { importance: 4 }) })
    })
    all.push(describe(upright(root), { body: bodies.car(spec) }))
  }
  return { all, pictures }
}
/** The lights of a car at their brightest, and what they are switched with (walk/vehicle.ts): those in the rear by who brakes. */
const LIGHTS: Record<string, { power: number; of?: string }> = {
  projector: { power: ultraRed.projectorIntensity, of: 'beams' }, running: { power: 2.6, of: 'beams' }, recess: { power: 2.2 }, tail: { power: 9 }, stop: { power: 8 },
}
const PRINT = new Set(['ink', 'plates', 'badge'])
const wheelOf = (o: T.Object3D | null): boolean => !!o && (/^(front|rear)(Left|Right)$/.test(o.name) || wheelOf(o.parent))
/** The mean of a picture that the walk has painted itself, in linear light. */
export function bright(map: T.Texture | null) {
  if (!map) return 1
  const { data } = map.image as { data: Uint8Array }
  let sum = 0
  for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!
  return sum / (data.length / 4) / 255
}
