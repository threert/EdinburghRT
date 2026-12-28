import { mountTwinStickControls, type InputKind } from '@threert/demo-kit'
import { printColor } from './wardrobe.ts'
import { buildScene, origin } from './scene.ts'
import { installNavigation, type Pose } from './navigation.ts'
import { pass, uv, uniform, vec3, vec4, max, step, Fn, attribute, mrt, output } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import * as T from 'three/webgpu'

/** Optional fixed-step hooks used by the native captures and the browser smoke test. */
export interface WalkHooks {
  before?(frame: number): void
  frameCamera?(camera: T.PerspectiveCamera, offset: typeof origin): void
  after?(frame: number, pose: Pose): void
}

declare global {
  var WALK_TEST: WalkHooks | undefined
}

const renderer = new T.WebGPURenderer({ antialias: false })
document.body.appendChild(renderer.domElement)
await renderer.init()
renderer.toneMapping = T.AgXToneMapping
renderer.toneMappingExposure = 1.19
const camera = new T.PerspectiveCamera(50, 1, 0.16, 2200)
const scene = new T.Scene()

// AgX, fabric correction and bloom match the live viewer. The second attachment carries the dye mask.
const gate = uniform(new T.Vector2(1, 1))
const view = pass(scene, camera)
const swatch = Fn((builder) =>
  vec4(0, 0, builder.geometry?.hasAttribute('rainwear') ? attribute('rainwear', 'vec2').x : 0, 1),
)()
view.setMRT(mrt({ output, swatch }))
const mask = view.getTextureNode('swatch')
const color = view.getTextureNode()
const glow = bloom(color, 0.085, 0.2, 2.25)
const xy = uv().sub(0.5).mul(2).mul(gate)
const matte = step(max(xy.x.abs(), xy.y.abs()), 1)
const vignette = xy.dot(xy).mul(0.065).oneMinus()
const graded = color.rgb
  .add(glow.rgb)
  .max(0.0001)
  .pow(1.13)
  .mul(vec3(1.17, 1.11, 1.1))
const pipeline = new T.RenderPipeline(
  renderer,
  printColor(vec4(graded.mul(vignette).mul(matte), 1), mask),
)
pipeline.outputColorTransform = false

await buildScene(scene)
function size() {
  const width = document.documentElement.clientWidth || innerWidth
  const height = document.documentElement.clientHeight || innerHeight
  renderer.setSize(width, height)
  camera.aspect = width / height
  camera.near = 0.125
  camera.far = 790
  camera.fov = 66
  camera.updateProjectionMatrix()
}
size()
window.addEventListener('resize', size)

const { advanceWalker, pose, controls } = await installNavigation(camera, renderer.domElement)
const sticks = globalThis.WALK_TEST ? undefined : mountTwinStickControls(controls)
let lastInput: InputKind | undefined
function updateHints(input?: InputKind) {
  if (!input || input === lastInput) return
  lastInput = input
  document.documentElement.setAttribute('data-walk-input', input)
}
// The native smoke test and gallery captures use fixed time. Normal play uses the window clock.
const test = globalThis.WALK_TEST
document.title = 'EdinburghRT  |  WASD   Shift   F fly   C collision   R reset'
let last = 0,
  tick = 0
await renderer.setAnimationLoop(() => {
  const now = performance.now()
  const dt = last ? T.MathUtils.clamp((now - last) / 1000, 0.001, 0.085) : 0
  last = now
  test?.before?.(tick)
  advanceWalker(test ? 1 / 30 : dt, sticks?.sample())
  updateHints(sticks?.input())
  test?.frameCamera?.(camera, origin)
  pipeline.render()
  test?.after?.(tick, pose())
  tick++
})
