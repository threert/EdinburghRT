import * as T from 'three/webgpu'
import { luminance, pass, mrt, mix, output, uniform, velocity, vec4 } from 'three/tsl'
import { taau } from 'three/addons/tsl/display/TAAUNode.js'
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { origin } from './scene.ts'
import { shower } from './rain.ts'
import type { Movement } from './locomotion.ts'
import { play } from './play.ts'
import { mountTwinStickControls, type TwinStickControls } from '@threert/demo-kit'
import { walkControls } from './controls.ts'
import { mountHints } from './hints.ts'
import { neighbourhood } from './world.ts'
import { shadowMode } from './shadows.ts'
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
  prepare?(renderer: T.WebGPURenderer, view: ReturnType<typeof pass>): Promise<void>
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
  const renderer = new T.WebGPURenderer({ antialias: false })
  document.body.appendChild(renderer.domElement)
  await renderer.init()
  renderer.toneMapping = T.AgXToneMapping
  renderer.toneMappingExposure = 1.065
  const camera = new T.PerspectiveCamera(49, 1, 0.085, 790)
  const scene = new T.Scene()
  const { street, field, lighting, advance, blocked, approach, vehicles } = await neighbourhood(scene)
  built?.(renderer, lighting.statics, scene)
  const shadows = shadowMode(renderer, scene, vehicles)
  const rain = shower(field, camera, lighting.lamps)
  const active = renderer as T.WebGPURenderer & {
    setIndirectDiffuseVisible?(show: boolean): void
    setIndirectSpecularVisible?(show: boolean): void
    getHybridStats?(): unknown
    createMotionResolve?(
      image: T.TextureNode,
      depth: T.TextureNode,
      velocity: T.TextureNode,
      camera: T.PerspectiveCamera,
    ): { getTextureNode(): T.TextureNode; reset(): void }
    createExposureMeter?(
      input: T.TextureNode,
      options: { middleGrey: number; minimum: number; maximum: number; brighten: number; dim: number },
    ): {
      gain: T.Node<'float'>
      localGain?(options: { strength: number; shadows: number; highlights: number }): T.Node<'float'>
      advance(dt: number): void
      reset(): void
    }
  }
  const view = pass(scene, camera)
  view.setResolutionScale(0.75)
  view.setMRT(mrt({ output, velocity }))
  const inputs = [view.getTextureNode(), view.getTextureNode('depth'), view.getTextureNode('velocity'), camera] as const
  const resolve = active.createMotionResolve?.(...inputs)
  const temporal = resolve ?? taau(...inputs)
  const source = temporal.getTextureNode()
  const eye = active.createExposureMeter?.(source, {
    middleGrey: 0.103,
    minimum: 0.75,
    maximum: 3.16,
    brighten: 0.42,
    dim: 0.16,
  })
  const local = uniform(1)
  const adapted = eye?.localGain?.({ strength: 0.258, shadows: 1.29, highlights: 1.55 })
  const gain = eye && adapted ? mix(eye.gain, adapted, local) : eye?.gain
  // Limit the energy scattered into the lens by a handful of intense hits.
  // Keep the original HDR source for metering and the beauty pass.
  const lens = source.rgb.div(luminance(source.rgb).div(41).add(1))
  const glow = bloom(vec4(lens, 1), 0.021, 0.394, 3.66)
  const colour = sharpen(source, 0.732, true)
  const frame = rain.combine(colour, view.getTextureNode('depth').r)
  // Veiling glare is shared by the entire lens. Apply the regional response
  // only to the sharp image so a dark silhouette never amplifies stray light.
  const sharp = gain ? frame.rgb.mul(gain) : frame.rgb
  const pipeline = new T.RenderPipeline(renderer, vec4(sharp.add(eye ? glow.rgb.mul(eye.gain) : glow.rgb), 1))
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
  const game = play(street, camera, blocked, approach)
  game.bind(renderer.domElement)
  let sticks: TwinStickControls | undefined
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyZ' && !e.repeat) local.value = 1 - local.value
  })
  let last = 0,
    tick = 0
  function update() {
    const now = performance.now()
    const dt = test ? (test.timestep ?? 1 / 30) : last ? T.MathUtils.clamp((now - last) / 1000, 0, longestStep) : 0
    last = now
    test?.before?.(tick)
    const { s: moment, body: movement, view: shot, tour, restart } = game.advance(dt, sticks?.sample())
    if (restart) {
      eye?.reset()
      resolve?.reset()
    }
    test?.state?.(tick, moment)
    const setup = test?.config?.()
    if (setup?.body) Object.assign(movement, setup.body)
    advance(moment, movement, setup?.pedestrians)
    shadows(camera)
    active.setIndirectSpecularVisible?.(moment.reflections)
    active.setIndirectDiffuseVisible?.(moment.gi)
    if (setup?.pose) test?.frameCamera?.(camera, origin)
    return { moment, movement, shot, tour, dt }
  }
  function draw({ moment, movement, shot, tour, dt }: ReturnType<typeof update>) {
    rain.draw(renderer, moment, lighting.ambient)
    eye?.advance(dt)
    pipeline.render()
    test?.stats?.(tick, active.getHybridStats?.())
    test?.inspect?.(tick, movement, shot, tour)
    tick++
  }
  if (prepare) {
    // Compile the materials in the player's first view before starting the
    // animation clock. No hidden simulation steps while the GPU is busy.
    const first = update()
    await prepare(renderer, view)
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
