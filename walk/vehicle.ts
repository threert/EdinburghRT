import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { read } from './assets.ts'
import { seatedDriver } from './citizen.ts'

// Local +X drives forward, +Y is left, +Z is up. Axle offsets are measured
// from the centre of the body, not the midpoint between the two axles.
const modelY = {
  model: 'model-y-performance-v2', halfLength: 2.395, halfWidth: 1.064,
  front: { x: 1.48295, track: 1.60856 }, rear: { x: -1.42471, track: 1.60856 },
  lamp: [2.262, 0.778, 0.641], projectorIntensity: 16,
} as const

export const ultraRed = {
  ...modelY, direction: -1, cruise: 9.25, registration: 'SL17KBD',
  driver: 'man-in-t-shirt', seat: [0.062, 0.4, 0.813], footDrop: 0.109,
} as const
export const pearlWhite = {
  ...modelY, direction: 1, cruise: 7.12, registration: 'SF24RGT',
  driver: 'teacher', seat: [0.078, 0.4, 0.813], footDrop: 0.09,
} as const
export type Vehicle = typeof ultraRed | typeof pearlWhite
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

export async function loadCars() {
  const { scene } = await new GLTFLoader().parseAsync(await read(`${modelY.model}.bin`), '')
  // Clone the hierarchy before rigging either car. Both share geometry, not
  // transforms, mutable finishes, registrations or the driver's skeleton.
  const other = scene.clone()
  async function mount(spec: Vehicle, model: T.Group) {
    const driver = await seatedDriver(spec.driver, spec.footDrop)
    driver.position.fromArray(spec.seat)
    const car = rigCar(spec, model)
    car.root.add(driver)
    return car
  }
  return Promise.all([mount(ultraRed, scene), mount(pearlWhite, other)] as const)
}

// Showroom's lens and indirect tail-light profiles in model space. Baked UVs
// follow the car through corners in both WebGPU and the native ray tracer.
function opticalMask(sample: (u: number, v: number) => number) {
  const bytes = new Uint8Array(128 * 64 * 4)
  for (let i = 0; i < bytes.length; i += 4) {
    const u = ((i / 4) % 128 + 0.5) / 128
    const v = (Math.floor(i / 512) + 0.5) / 64
    const value = Math.round(255 * sample(u, v))
    bytes[i] = bytes[i + 1] = bytes[i + 2] = value
    bytes[i + 3] = 255
  }
  const map = new T.DataTexture(bytes, 128, 64)
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}
// Silver rays under enamel on the small Performance plaque. The model's
// original rectangular plaque has no texture until Showroom adds the finish.
const plaque = opticalMask((u, v) => {
  if (Math.min(u, v, 1 - u, 1 - v) < 0.024) return 0.84
  const x = (u - 0.5) * 384, y = (v - 0.5) * 168
  const r = Math.hypot(x, y)
  const angle = Math.atan2(y, x)
  for (let i = 0; i < 136; i++) {
    const start = 22 + 17 * Math.sin(13 * i)
    if (r < start || (!(i % 3) && r > start + 40)) continue
    const width = (1.75 + 1.2 * Math.sin(23 * i)) * (r - start) / (i % 3 ? 235 - start : 40)
    if (Math.cos(angle - i * 2.39996323) > Math.cos(width / r)) return i % 4 ? 0.46 : 0.89
  }
  return 0.011
})
const recessMask = opticalMask((u, v) =>
  Math.exp(-62 * Math.max(0, 0.112 - 0.14 * v)) * (1 - T.MathUtils.smoothstep(u * 0.8, 0.61, 0.71)),
)
const lensMask = opticalMask((u, v) => {
  const r = Math.hypot((u - 0.5) * 2, (v - 0.5) * 2)
  return 0.013 + 0.16 * (1 - T.MathUtils.smoothstep(r, 0.2, 1)) + 0.82 * Math.exp(-8 * r * r)
})

export function rigCar(spec: Vehicle, scene: T.Group) {
  const root = new T.Group()
  root.name = spec.model + '-' + spec.registration
  const other = spec.registration === ultraRed.registration ? pearlWhite : ultraRed
  scene.getObjectByName(other.registration)?.removeFromParent()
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
    const src = o.material as T.MeshStandardMaterial
    const m = surfaces.get(src.name) ?? src.clone()
    o.material = m
    if (m.name === 'paint' && spec.registration === pearlWhite.registration) {
      m.color.set(0xf4f3ee)
      m.metalness = 0.16
      m.roughness = 0.36
    }
    if (m.name === 'badge') m.map = plaque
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
  projector.emissiveMap = lensMask
  const recess = emitter('recess', 0xff0701)
  recess.emissiveMap = recessMask
  const tail = emitter('tail', 0xff1204)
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
    running.emissiveIntensity = beams ? 2.6 : 0
    recess.emissiveIntensity = pose.braking ? 2.2 : beams ? 1.15 : 0
    tail.emissiveIntensity = pose.braking ? 9 : beams ? 3.5 : 0
    stop.emissiveIntensity = pose.braking ? 8 : beams ? 3 : 0
  }
  return { root, spec, headlights, update }
}
