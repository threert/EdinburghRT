import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { read } from './assets.ts'
import { seatedDriver } from './citizen.ts'

// Local +X drives forward, +Y is left, +Z is up. Axle offsets are measured
// from the centre of the body, not the midpoint between the two axles.
export const modelY = {
  model: 'model-y', direction: -1, cruise: 9.25, halfLength: 2.385, halfWidth: 1.063,
  front: { x: 1.501, track: 1.636 }, rear: { x: -1.389, track: 1.636 },
  lamp: [2.21, 0.671, 0.75], projectorIntensity: 10,
  driver: 'man-in-t-shirt', seat: [0.01, 0.373, 0.697], footDrop: 0.205,
} as const
export const model3 = {
  model: 'model-3', direction: 1, cruise: 7.12, halfLength: 2.357, halfWidth: 1.094,
  front: { x: 1.56, track: 1.663 }, rear: { x: -1.3, track: 1.663 },
  lamp: [2.119, 0.63, 0.654], projectorIntensity: 18,
  driver: 'teacher', seat: [0.17, 0.419, 0.54], footDrop: 0.029,
} as const
export type Vehicle = typeof modelY | typeof model3
export type VehiclePose = {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  roll: number
  distance: number
  turn: number
  curvature: number
  braking: boolean
}

export async function loadCar(spec: Vehicle) {
  const { scene } = await new GLTFLoader().parseAsync(await read(`${spec.model}.bin`), '')
  const driver = await seatedDriver(spec.driver, spec.footDrop)
  driver.position.fromArray(spec.seat)
  const car = rigCar(spec, scene)
  car.root.add(driver)
  return car
}

export function rigCar(spec: Vehicle, scene: T.Group) {
  const root = new T.Group()
  root.name = spec.model
  // glTF +Z forward, +Y up. Keep the hub frames in model space.
  scene.quaternion.set(0.5, 0.5, 0.5, 0.5)
  root.add(scene)
  const wheels = ['frontLeft', 'frontRight', 'rearLeft', 'rearRight'].map((name) => {
    const hub = scene.getObjectByName(name)
    if (!hub || !(hub.position.y > 0)) throw Error('Missing wheel ' + name)
    const arm = name.startsWith('front') ? spec.front.x - spec.rear.x : 0
    return { hub, radius: hub.position.y, side: hub.position.x, arm }
  })
  const surfaces = new Map<string, T.MeshStandardMaterial>()
  scene.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    const m = o.material as T.MeshStandardMaterial
    if (m.transparent) {
      m.depthWrite = false
      m.userData.threeRTThinReflection = true
    }
    o.castShadow = o.receiveShadow = !m.transparent
    surfaces.set(m.name, m)
  })
  function emitter(name: string, color: number) {
    const m = surfaces.get(name)
    if (!m) throw Error('Missing light ' + name)
    m.emissive.set(color)
    m.emissiveIntensity = 0
    return m
  }
  const projector = emitter('projector', 0xe1efff)
  const tail = emitter('tail', 0xff1305)
  const running = emitter('running', 0xe3f3ff)
  const stop = emitter('stop', 0xff1305)

  // Start the dipped beams just clear of the outer lens. The left beam
  // covers the kerb. Both targets and finite sources turn with the car.
  const [x, y, z] = spec.lamp
  const headlights = [-1, 1].map((side) => {
    const light = new T.SpotLight(projector.emissive, 0, 26, side > 0 ? 0.223 : 0.184, 0.81, 2)
    light.position.set(x, side * y, z)
    light.target.position.set(x + 14, side * y + (side > 0 ? 0.8 : -0.34), z - 1.29)
    light.shadow.autoUpdate = false
    light.castShadow = true
    light.userData.radius = 0.039
    root.add(light, light.target)
    return light
  })
  function update(pose: VehiclePose, beams: boolean) {
    root.position.set(pose.x, pose.y, pose.z)
    root.rotation.set(pose.roll, pose.pitch, pose.yaw, 'ZYX')
    // Ackermann steering around a common turn centre on the rear axle.
    // Steer the spindle before rolling it. Inside tyres travel a shorter arc.
    for (const { hub, radius, side, arm } of wheels) {
      const steer = arm ? Math.atan2(arm * pose.curvature, 1 - side * pose.curvature) : 0
      hub.rotation.set((pose.distance - side * pose.turn) / radius, steer, 0, 'YXZ')
    }
    for (const light of headlights) light.intensity = beams ? 278 : 0
    projector.emissiveIntensity = beams ? spec.projectorIntensity : 0
    running.emissiveIntensity = beams ? 3.6 : 0
    tail.emissiveIntensity = pose.braking ? 9 : beams ? 3.5 : 0
    stop.emissiveIntensity = pose.braking ? 8 : 0
  }
  return { root, spec, headlights, update }
}
