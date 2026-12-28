// Freeze all motion and use a shared linear environment for both renderers.
// These cameras are inspection points only. They are never engine inputs.
import * as T from 'three/webgpu'
import { prepareSky } from './path-view.ts'
import { neighbourhood } from '../walk/world.ts'
import { still } from '../walk/relight.ts'
import { origin, streetPower } from '../walk/site.ts'
import { town } from '../walk/simulation.ts'
import type { Movement } from '../walk/locomotion.ts'

export type Look = {
  name: string
  position: [number, number, number]
  orbit: [number, number, number, number]
  hour: number
  seconds: number
  lamp?: boolean
  wet?: number
  traffic?: number
  drive?: number
}
export const looks: Look[] = [
  {
    name: 'ultra-red',
    position: [-25.45, 312.896, 0],
    orbit: [0.65, 4.6, 1.34, 0.8],
    hour: 16.44,
    seconds: 12.14,
    wet: 0.89,
    traffic: 11.4,
  },
  {
    name: 'pearl-white',
    position: [-25.45, 316.776, 0],
    orbit: [2.492, 4.55, 1.29, 0.72],
    hour: 16.44,
    seconds: 14,
    wet: 0.89,
    traffic: 11.4,
    drive: 13.841,
  },
  ...[false, true].map(
    (lamp) =>
      ({
        name: lamp ? 'arch-on' : 'arch-off',
        position: [-32.62, 302.112, 1.65],
        orbit: [-1.612, 2.018, 1.43, 1.176],
        hour: 19.78,
        seconds: 16.95,
        lamp,
      }) as Look,
  ),
  { name: 'stroll', position: [-36.64, 313.64, -0.23], orbit: [0.052, 3.35, 1.606, 1.154], hour: 13.24, seconds: 7 },
  {
    name: 'sunset',
    position: [-24.92, 308.537, 0.087],
    orbit: [-0.035, 3.37, 1.582, 1.167],
    hour: 16.54,
    seconds: 35,
    wet: 0.853,
  },
  {
    name: 'windows',
    position: [-22.82, 307.742, 3.03],
    orbit: [2.843, 3.184, 1.545, 1.201],
    hour: 19.76,
    seconds: 54.273,
    wet: 0.81,
  },
  {
    name: 'display',
    position: [-14.47, 304.98, -0.41],
    orbit: [-1.114, 2.69, 1.553, 1.68],
    hour: 19.3,
    seconds: 49.1,
    wet: 0.89,
  },
  {
    name: 'mile',
    position: [-37.44, 317.15, 0.036],
    orbit: [2.757, 4.124, 0.877, 1.192],
    hour: 18.82,
    seconds: 8.126,
    wet: 0.804,
  },
  {
    name: 'crown',
    position: [-42.4, 315.97, 3.427],
    orbit: [0.431, 4.403, 0.284, 1.244],
    hour: 16.44,
    seconds: 4.877,
    wet: 0.837,
  },
  {
    name: 'close',
    position: [-45.26, 340.7, Math.PI / 2],
    orbit: [Math.PI / 2, 3.6, 1.56, 1.195],
    hour: 19.78,
    seconds: 12.92,
    wet: 0.83,
  },
]

// Compare transport on the intersection of the two native shading models.
// Neither reference implementation gets runtime
// puddle cutouts or the procedural micro-normal graph. An identical normal
// map and a continuous film on the paving remain active in both.
function sharedMaterials(scene: T.Scene, wet: number) {
  const all = new Map<T.Material, T.MeshStandardMaterial>()
  const overlays: T.Mesh[] = []
  scene.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    const m = o.material
    if (!(m instanceof T.MeshStandardNodeMaterial)) return
    const pavement = !!m.userData.weatherSurface
    if (pavement && !m.roughnessMap) {
      overlays.push(o)
      return
    }
    if (!all.has(m)) {
      const standard = new T.MeshPhysicalMaterial({
        color: m.color,
        map: m.map,
        normalMap: m.normalMap,
        normalScale: m.normalScale,
        vertexColors: m.vertexColors,
        roughnessMap: m.roughnessMap,
        roughness: m.roughness,
        metalness: m.metalness,
        alphaTest: m.alphaTest,
        side: m.side,
        ior: m instanceof T.MeshPhysicalNodeMaterial ? m.ior : 1.5,
      })
      if (pavement) {
        standard.color.multiplyScalar(1 - wet * 0.35)
        standard.roughness = T.MathUtils.lerp(0.965, 0.341, wet)
      }
      all.set(m, standard)
    }
    o.material = all.get(m)!
  })
  // The path tracer compiles materials even in invisible subtrees.
  for (const mesh of overlays) mesh.removeFromParent()
  console.log('shared shaders', all.size, 'removed pool surfaces', overlays.length)
}
export async function picture(look: Look) {
  const [x, y, yaw] = look.position
  const [angle, radius, eye, focus] = look.orbit
  const scene = new T.Scene()
  const world = await neighbourhood(scene)
  const others = town(world.street)
  const z = world.street.elevation(x, y) - origin[2]
  const cam = new T.PerspectiveCamera(49, innerWidth / innerHeight, 0.085, 790)
  cam.position.set(x - radius * Math.cos(angle) - origin[0], z + eye, origin[1] - y + radius * Math.sin(angle))
  cam.lookAt(x - origin[0], z + focus, origin[1] - y)
  const { hour, seconds } = look
  const street = streetPower(hour)
  const body: Movement = { x, y, yaw, speed: 0, cycle: 0.03, seconds, continuous: false }
  const state = {
    ...still(hour),
    seconds,
    street,
    traffic: 11.3,
    headlights: street > 0.3,
    wet: look.wet ?? 0,
    lamp: look.lamp ?? street > 0.3,
    cover: 0.07,
  }
  if (look.traffic !== undefined) {
    // Stand on the footway, leaving the lane and camera target clear.
    body.x = -40
    body.y = 310
    state.traffic = look.traffic
    const travel = look.drive ?? 0
    for (let t = 0; t < travel; t += 0.25)
      others.advance({ ...state, seconds: seconds - travel + t, traffic: (state.traffic + t) % 18 }, body, 0)
    state.traffic = (state.traffic + travel) % 18
  }
  others.advance(state, body, 0)
  world.show({ weather: state, player: body, cars: others.cars, people: others.people })
  // Freeze visibility as well as transforms. The path compiler can visit
  // inactive subtrees, including hidden weather effects.
  const hidden: T.Object3D[] = []
  scene.traverse((o) => {
    if (!o.visible) hidden.push(o)
  })
  for (const o of hidden) o.removeFromParent()
  sharedMaterials(scene, state.wet)
  prepareSky(scene)
  delete scene.userData.threeRTEnvironmentGradient
  delete scene.userData.threeRTEnvironmentTint
  scene.updateMatrixWorld(true)
  cam.updateMatrixWorld(true)
  let faces = 0,
    meshes = 0
  scene.traverseVisible((o) => {
    if (!(o instanceof T.Mesh)) return
    meshes++
    faces += (o.geometry.index?.count ?? o.geometry.getAttribute('position').count) / 3
  })
  console.log('fixed inputs', JSON.stringify({ state, body, view: cam.matrixWorld.elements, faces, meshes }))
  return { scene, cam }
}
type Renderer = {
  setSize(width: number, height: number): void
  toneMapping: number
  toneMappingExposure: number
  render(scene: T.Scene, camera: T.PerspectiveCamera): void
  setAnimationLoop(draw: () => void): void
  info: { render: { triangles: number } }
  getHybridStats?(): {
    active: boolean
    reflectionMode: string
    tracedSky: boolean
    rasterReason: string | null
    pendingMeshes: number
    skippedMeshes: number
    skippedTextures: number
  }
}
export async function renderPhoto(
  renderer: Renderer,
  name: string,
  prepare?: (scene: T.Scene, camera: T.PerspectiveCamera) => () => void,
) {
  const look = looks.find((l) => l.name === name)
  if (!look) throw Error('No such reference')
  renderer.setSize(innerWidth, innerHeight)
  renderer.toneMapping = T.AgXToneMapping
  renderer.toneMappingExposure = 1.29
  const { scene, cam } = await picture(look)
  const draw = prepare?.(scene, cam) ?? (() => renderer.render(scene, cam))
  let once = true
  await renderer.setAnimationLoop(() => {
    draw()
    const s = renderer.getHybridStats?.()
    if (
      s &&
      (!s.active ||
        s.rasterReason ||
        s.reflectionMode !== 'hardware' ||
        !s.tracedSky ||
        s.pendingMeshes ||
        s.skippedMeshes ||
        s.skippedTextures)
    )
      throw Error(JSON.stringify(s))
    if (!once) return
    once = false
    console.log('geometry', name, renderer.info.render.triangles)
    if (s) console.log('hybrid pass', JSON.stringify(s))
  })
}
