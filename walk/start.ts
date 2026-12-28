import * as T from 'three/webgpu'
import { origin } from './site.ts'
import { shower } from './rain.ts'
import type { Movement, Player } from './locomotion.ts'
import { simulate, type State } from './simulation.ts'
import { both } from './actions.ts'
import { aim } from './camera.ts'
import { keyboard } from './keyboard.ts'
import { mountTwinStickControls, type TwinStickControls } from '@threert/demo-kit'
import { padInput, walkControls } from './controls.ts'
import { mountHints } from './hints.ts'
import { neighbourhood } from './world.ts'
import { crowds } from './walkers.ts'
import { flat, layered, scales } from './picture.ts'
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
  config?(): { body?: Partial<Player>; pose?: number[]; pedestrians?: number }
  inspect?(frame: number, body: Movement, view: State['camera'], tour: number): void
  /** For comparisons: ray settings on top of the walk's own, how the eye measures, a picture of so many times the light
   * itself, and a street without walkers and cars. */
  hybrid?: object
  metering?: object
  linear?: number
  /** Just before a frame is drawn. */
  change?(scene: T.Scene, lamps: T.PointLight[]): void
  empty?: boolean
}

type Browser = {
  /** After the street is built: its survey geometry will not change again. */
  built?(renderer: T.WebGPURenderer, statics: T.BufferGeometry[], scene: T.Scene): void
  /** Before the first frame, for instance to compile materials with progress. */
  prepare?(renderer: T.WebGPURenderer, view: T.PassNode): Promise<void>
  /** Bytes the page may take. It has begun to load the survey, so there is no choice of streets. */
  budget?: number
}

// Below this frame rate the simulation runs slower than real time instead of
// skipping ahead. 4 fps, the same limit play.ts applies: ray tracing on a
// laptop GPU (6-10 fps) still walks in real time, and a stall (a tab switch,
// a shader compile) costs a quarter of a second at most. Every smoothing
// term is exponential and collision moves in 4.6 cm steps, so long frames
// need no substeps. Tests and captures pass a fixed timestep instead.
const longestStep = 0.25

/** Where the light that stands still is known from the file (still.ts), rays are left for the sun, for what shines and for
 * those who move. This takes the place of the settings in threert.json, which look for all of the light. */
const knownLight = {
  quality: 'high', effects: 'world', raySampling: 'sobol', denoiser: 'temporal', renderScale: scales.known, targetFps: 60,
  // Whoever walks or drives there hides some of that light: rays that meet nobody else find how much.
  ambientOcclusion: true, stillOcclusion: true, aoSamples: 6, aoRadius: 5, aoStrength: 1.1,
  // Less than all of this is the quality controller's to choose (quality.json), and it lets the frame rate go first.
  // Rays for each pixel, instead of for four, or more of them, cannot be told from this in the picture.
  shadowSamples: 2, maxShadowLights: 2, reflectionSamples: 2, reflectionBounces: 1, reflectionRoughness: 0.67,
  // Twigs and panes are not missed in a wet street, and testing for them slows every ray down.
  solidReflections: true,
  globalIllumination: false, radianceCache: false,
  // The street that rays meet is up to 8 cm beside the one in the picture (still.ts).
  proxyTolerance: 0.1, closedProxies: true,
  // A figure's shadow on the other side of the street may be a frame late.
  distantRefits: 8,
  nearLights: true, leanVaryings: true, visibleTriangles: 'covered', tintedShadows: false, raySpread: 1,
}

/** The browser page passes hooks. The native clients call it without. */
export async function start({ built, prepare, budget }: Browser = {}) {
  const test = globalThis.WALK_TEST as Review | undefined
  // What fits in this device's memory is decided before it is loaded.
  const fits = await room(() => (budget ? Promise.reject() : read('light.json')), budget)
  const still = fits.street > 0 && await read('still.json').then(() => true, () => false)
  const renderer = new T.WebGPURenderer({ antialias: fits.street > 0, ...(still && { hybrid: { ...knownLight, ...test?.hybrid } }) } as ConstructorParameters<typeof T.WebGPURenderer>[0])
  document.body.appendChild(renderer.domElement)
  await renderer.init()
  const camera = new T.PerspectiveCamera(49, 1, 0.085, 790)
  const scene = new T.Scene()
  survey.light = fits.street > 0
  const { rayTracing } = renderer as T.WebGPURenderer & Runtime
  survey.meshes = rayTracing?.available !== false && 'getHybridStats' in renderer || !(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend
  survey.baked = survey.light && !survey.meshes
  // A client that does not take the walk's own settings traces the light of the simplified street as before.
  survey.known = still && survey.meshes && (renderer as { hybridSettings?: { diffuseSamples?: number } }).hybridSettings?.diffuseSamples === 0
  if (survey.known) {
    survey.meshes = false
    // The upscaler smooths the edges. three.js reads this for every frame, and has no other way to set it after the first.
    ;(renderer as unknown as { _samples: number })._samples = 0
  }
  if (fits.textures) {
    const side = fits.textures > 1 ? 512 : 1024
    Object.assign(textureLimit, { city: side, player: 1024, crowd: side })
  }
  const { street, field, lighting, show, vehicles, crowd, detail, known, visitor, damp } = await neighbourhood(scene)
  if (test?.empty) for (const root of [...crowd.roots, ...vehicles.map((car) => car.root)]) Object.defineProperty(root, 'visible', { get: () => false, set() {} })
  const people = (level: number) => {
    Object.assign(crowd, crowds[level]!)
    if (survey.known) crowd.unhurried = Math.min(crowd.unhurried, 25)
  }
  people(0)
  const statics = [...lighting.statics, ...(lighting.light?.statics ?? [])]
  built?.(renderer, statics, scene)
  // The records of what rays meet are made from the arrays: only the street that they never see can go.
  if (survey.light && !built) releaseGeometry(renderer, survey.known ? lighting.light!.statics : statics, scene)
  const rain = shower(field, camera, lighting.lamps)
  const picture = survey.baked
    ? await flat(renderer, scene, camera, { rain, lighting, damp, movers: [
      { root: visitor, long: 0.42, wide: 0.42, dark: 0.62 }, ...crowd.roots.map((root) => ({ root, long: 0.4, wide: 0.4, dark: 0.55 })),
      ...vehicles.map(({ root, spec }) => ({ root, long: spec.halfLength + 0.35, wide: spec.halfWidth + 0.35, dark: 0.86 })),
    ] })
    : layered(renderer, scene, camera, { rain, lighting, vehicles, still: known })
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
  // With rays and without, each with the levels it had when it was last on.
  const settled: Record<string, Readonly<Record<string, number>> | undefined> = {}
  let declared: ReturnType<typeof adapt>, was = ''
  function declare() {
    const hands = picture.hands(!!traced)
    hands.crowd = people
    if (detail) hands.detail = (level) => { allowed.pixels = 2 ** level }
    if (declared) settled[was] = declared.level
    declared = adapt(hands, settled[(was = String(traced))], !!traced)
    // From here on the walk's plan sets the scale of the view, not the renderer's own target.
    if (declared) for (const name of ['resolution', 'crowd', 'detail']) hands[name]?.(declared.level[name] ?? 0)
  }
  const walk = simulate(street, camera), { state, game } = walk
  const keys = keyboard(game)
  keys.bind(renderer.domElement)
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
    const setup = test?.config?.()
    if (walk.advance(dt, both(keys.sample(), padInput(sticks?.sample())), setup)) picture.reset()
    aim(camera, state.camera)
    test?.state?.(tick, state.weather)
    show(state, setup?.pedestrians)
    picture.follow(state.weather, dt)
    if (traced !== picture.traced) {
      traced = picture.traced
      if (!test) declare()
    }
    // As in the last picture: with rays switched on, the renderer first draws without them while it compiles.
    const drawn = known && ((renderer as Runtime).getHybridStats?.() as { active?: boolean; visibleTriangles?: boolean } | null)
    if (known) known.found = traced && !!drawn?.active && !!drawn.visibleTriangles
    detail?.(camera, renderer.domElement.height * picture.scale, allowed.pixels, traced, ...picture.suns)
    if (setup?.pose) test?.frameCamera?.(camera, origin)
    return dt
  }
  function draw(dt: number) {
    test?.change?.(scene, lighting.lamps)
    picture.draw(state.weather, dt)
    test?.stats?.(tick, (renderer as Runtime).getHybridStats?.())
    test?.inspect?.(tick, state.player, state.camera, state.tour)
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
