import * as T from 'three/webgpu'
import { origin } from './scene.ts'
import { shower } from './rain.ts'
import type { Movement } from './locomotion.ts'
import { play } from './play.ts'
import { mountTwinStickControls, type TwinStickControls } from '@threert/demo-kit'
import { walkControls } from './controls.ts'
import { mountHints } from './hints.ts'
import { neighbourhood } from './world.ts'
import { flat, layered } from './picture.ts'
import type { Runtime } from './shadows.ts'
import { adapt, room } from './quality.ts'
import { street as survey } from './light.ts'
import { read, textureLimit } from './assets.ts'
import { releaseGeometry } from './memory.ts'
import type { WalkHooks } from '../viewer/main.ts'
import type { Moment } from './relight.ts'

type Review = WalkHooks & {
  timestep?: number
  state?(frame: number, state: Moment): void
  stats?(frame: number, stats: unknown): void
  config?(): { body?: Partial<Movement>; pose?: number[]; pedestrians?: number }
  inspect?(frame: number, body: Movement, view: ReturnType<ReturnType<typeof play>['place']>, tour: number): void
}

type Browser = {
  /** After the street is built: its survey geometry will not change again. */
  built?(renderer: T.WebGPURenderer, statics: T.BufferGeometry[], scene: T.Scene): void
  /** Before the first frame, for instance to compile materials with progress. */
  prepare?(renderer: T.WebGPURenderer, view: T.PassNode): Promise<void>
}

// Below this frame rate the simulation runs slower than real time instead of
// skipping ahead. 4 fps, the same limit play.ts applies: ray tracing on a
// laptop GPU (6-10 fps) still walks in real time, and a stall (a tab switch,
// a shader compile) costs a quarter of a second at most. Every smoothing
// term is exponential and collision moves in 4.6 cm steps, so long frames
// need no substeps. Tests and captures pass a fixed timestep instead.
const longestStep = 0.25

/** The browser page passes hooks. The native clients call it without. */
export async function start({ built, prepare }: Browser = {}) {
  const test = globalThis.WALK_TEST as Review | undefined
  // What fits in this device's memory is decided before it is loaded.
  const fits = await room(() => read('light.json'))
  const renderer = new T.WebGPURenderer({ antialias: fits.street > 0 })
  document.body.appendChild(renderer.domElement)
  await renderer.init()
  const camera = new T.PerspectiveCamera(49, 1, 0.085, 790)
  const scene = new T.Scene()
  survey.light = fits.street > 0
  const { rayTracing } = renderer as T.WebGPURenderer & Runtime
  survey.meshes = rayTracing?.available !== false && 'getHybridStats' in renderer || !(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend
  survey.baked = survey.light && !survey.meshes
  if (fits.textures) {
    const side = fits.textures > 1 ? 512 : 1024
    Object.assign(textureLimit, { city: side, player: 1024, crowd: side })
  }
  const { street, field, lighting, advance, blocked, approach, vehicles, crowd, detail, visitor, damp } = await neighbourhood(scene)
  const statics = [...lighting.statics, ...(lighting.light?.statics ?? [])]
  built?.(renderer, statics, scene)
  if (survey.light && !built) releaseGeometry(renderer, statics, scene)
  const rain = shower(field, camera, lighting.lamps)
  const picture = survey.baked
    ? await flat(renderer, scene, camera, { rain, lighting, damp, movers: [
      { root: visitor, long: 0.42, wide: 0.42, dark: 0.62 }, ...crowd.roots.map((root) => ({ root, long: 0.4, wide: 0.4, dark: 0.55 })),
      ...vehicles.map(({ root, spec }) => ({ root, long: spec.halfLength + 0.35, wide: spec.halfWidth + 0.35, dark: 0.86 })),
    ] })
    : layered(renderer, scene, camera, { rain, lighting, vehicles })
  function size() {
    const width = document.documentElement.clientWidth || innerWidth
    const height = document.documentElement.clientHeight || innerHeight
    renderer.setSize(width, height)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }
  size()
  window.addEventListener('resize', size)
  document.title = 'Edinburgh Walk · After the Rain'
  // How each axis of quality.json is applied here. An axis without a hand is not one of this device.
  const allowed = { pixels: 1 }
  let traced: boolean | undefined
  let declared: ReturnType<typeof adapt>
  function declare() {
    const hands = picture.hands(!!traced)
    hands.crowd = (level) => { crowd.reach = [Infinity, 40, 15, 0][level]! }
    if (detail) hands.detail = (level) => { allowed.pixels = 2 ** level }
    declared = adapt(hands, declared?.level)
    // From here on the walk's plan sets the scale of the view, not the renderer's own target.
    if (declared) hands.resolution?.(declared.level.resolution ?? 0)
  }
  const game = play(street, camera, blocked, approach)
  game.bind(renderer.domElement)
  let sticks: TwinStickControls | undefined
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyZ' && !e.repeat) picture.regional?.()
  })
  let last = 0,
    tick = 0
  function update() {
    const now = performance.now()
    const dt = test ? (test.timestep ?? 1 / 30) : last ? T.MathUtils.clamp((now - last) / 1000, 0, longestStep) : 0
    last = now
    test?.before?.(tick)
    const { s: moment, body: movement, view: shot, tour, restart } = game.advance(dt, sticks?.sample())
    if (restart) picture.reset()
    test?.state?.(tick, moment)
    const setup = test?.config?.()
    if (setup?.body) Object.assign(movement, setup.body)
    advance(moment, movement, setup?.pedestrians)
    picture.follow(moment, dt)
    if (traced !== picture.traced) {
      traced = picture.traced
      if (!test) declare()
    }
    detail?.(camera, renderer.domElement.height * picture.scale, allowed.pixels, traced, ...picture.suns)
    if (setup?.pose) test?.frameCamera?.(camera, origin)
    return { moment, movement, shot, tour, dt }
  }
  function draw({ moment, movement, shot, tour, dt }: ReturnType<typeof update>) {
    picture.draw(moment, dt)
    test?.stats?.(tick, (renderer as Runtime).getHybridStats?.())
    test?.inspect?.(tick, movement, shot, tour)
    tick++
  }
  if (prepare && picture.view) {
    // Compile the materials in the player's first view before starting the
    // animation clock. No hidden simulation steps while the GPU is busy.
    const first = update()
    await prepare(renderer, picture.view)
    draw(first)
    last = 0
  }
  await renderer.setAnimationLoop(() => draw(update()))
  // Recordings and reference runs keep a clean frame.
  if (!test) {
    sticks = mountTwinStickControls(walkControls(game))
    try {
      mountHints(renderer, game, sticks)
    } catch (error) {
      console.warn('Hints unavailable: ' + String(error))
    }
  }
  return { renderer, game }
}
