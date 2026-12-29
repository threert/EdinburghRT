// The two ways the walk is drawn. In layers: the scene, traced or with a sun map, then the frames before, the eye that
// adapts, the lens and the rain, each a pass over the screen. And flat: everything at once onto the display, with the
// light that tools/bake.ts worked out, for a GPU that has no time for passes (baked.ts).
import * as T from 'three/webgpu'
import { luminance, pass, mrt, mix, output, uniform, velocity, vec4, rtt } from 'three/tsl'
import { taau } from 'three/addons/tsl/display/TAAUNode.js'
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { direct } from './baked.ts'
import type { Hands } from './quality.ts'
import type { shower } from './rain.ts'
import type { Moment } from './relight.ts'
import type { buildScene } from './scene.ts'
import { shadowMode } from './shadows.ts'
import { glow as scattered, local as nearby, metering } from './sky.ts'
import type { StillRays } from './still.ts'

type Rain = ReturnType<typeof shower>
type Lighting = Awaited<ReturnType<typeof buildScene>>
const shares = [1, 0.85, 0.72, 0.6, 0.5]
/** Pixels of the scene to one of the picture, along a side. Where the light is known the pixels have little noise, and the
 * frames before fill in what fewer of them leave out. */
export const scales = { fine: 0.75, known: 0.75 }

export function layered(renderer: T.WebGPURenderer, scene: T.Scene, camera: T.PerspectiveCamera, { rain, lighting, vehicles, still }: { rain: Rain; lighting: Lighting; vehicles: Parameters<typeof shadowMode>[2]; still?: StillRays | undefined }) {
  renderer.toneMapping = T.AgXToneMapping
  renderer.toneMappingExposure = 1.065
  const shadows = shadowMode(renderer, scene, vehicles)
  const active = renderer as T.WebGPURenderer & {
    readonly hybridSettings?: { renderScale?: number }
    setIndirectDiffuseVisible?(show: boolean): void
    setIndirectSpecularVisible?(show: boolean): void
    setViewScale?(share: number | null): void
    setRayShare?(share: number): void
    setPlainMaterials?(on: boolean): void
    getHybridStats?(): unknown
    createMotionResolve?(
      image: T.TextureNode,
      depth: T.TextureNode,
      velocity: T.TextureNode,
      camera: T.PerspectiveCamera,
    ): { getTextureNode(): T.TextureNode; reset(): void; setResolutionScale?(share: number): unknown }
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
  const compared = (globalThis as { WALK_TEST?: { metering?: object; linear?: number } }).WALK_TEST
  const view = pass(scene, camera)
  const whole = (still && active.hybridSettings?.renderScale) || (still ? scales.known : scales.fine)
  view.setResolutionScale(whole)
  view.setMRT(mrt({ output, velocity }))
  if (still) {
    view.contextNode = still.context as never
    // Their light is in the street already.
    for (const lamp of lighting.lamps) lamp.visible = false
  }
  const inputs = [view.getTextureNode(), view.getTextureNode('depth'), view.getTextureNode('velocity'), camera] as const
  const resolve = active.createMotionResolve?.(...inputs)
  const temporal = resolve ?? taau(...inputs)
  const source = temporal.getTextureNode()
  const adapting = { ...metering, ...compared?.metering }
  const eye = active.createExposureMeter?.(source, adapting)
  const local = uniform(1)
  const adapted = eye?.localGain?.(nearby)
  const gain = eye && adapted ? mix(eye.gain, adapted, local) : eye?.gain
  // Limit the energy scattered into the lens by a handful of intense hits.
  // Keep the original HDR source for metering and the beauty pass.
  const lens = source.rgb.div(luminance(source.rgb).div(41).add(1))
  const glow = bloom(vec4(lens, 1), scattered.strength, scattered.radius, scattered.threshold)
  // A veil this faint and wide looks the same from fewer pixels.
  if (still) glow.setResolutionScale(0.35)
  const colour = sharpen(source, 0.732, true)
  const frame = rain.combine(colour, view.getTextureNode('depth').r)
  // Veiling glare is shared by the entire lens. Apply the regional response
  // only to the sharp image so a dark silhouette never amplifies stray light.
  const sharp = gain ? frame.rgb.mul(gain) : frame.rgb
  const film = vec4(sharp.add(eye ? glow.rgb.mul(eye.gain) : glow.rgb), 1)
  // The same view with less of a lens: without its glow, and as the scene is drawn, enlarged without the frames before.
  // Only what the picture is made of runs.
  const bare = inputs[0]
  const exposure = active.createExposureMeter?.(bare, adapting)
  const plain = rain.combine(bare, inputs[1].r)
  // All but the last step at two thirds of the display's width: a phone fills those pixels in half the time.
  const small = rtt(vec4(rain.combine(source, inputs[1].r).rgb.mul(gain ?? 1), 1)).setResolutionScale(2 / 3)
  const lenses = [film, vec4(sharp, 1), small, vec4(exposure ? plain.rgb.mul(exposure.gain) : plain.rgb, 1)]
  const pipeline = new T.RenderPipeline(renderer, lenses[0]!)
  // For comparisons: so many times the light itself, without an eye, a lens or a film.
  if (compared?.linear) {
    renderer.toneMapping = T.NoToneMapping
    pipeline.outputNode = vec4(source.rgb.mul(compared.linear), 1)
  }
  /** Pixels of the scene to one of the picture. */
  let scale: number = whole
  return {
    view,
    get scale() { return scale },
    get traced() { return !shadows.raster },
    /** The lights whose maps are drawn. */
    get suns(): (T.DirectionalLight | undefined)[] { return [shadows.sun] },
    hands(traced: boolean) {
      const hands: Hands = {
        resolution(level) {
          scale = whole * shares[level]!
          if (traced) active.setViewScale?.(shares[level]!)
          else view.setResolutionScale(whole * shares[level]!)
        },
      }
      if (!traced) hands.lens = (level) => {
        pipeline.outputNode = lenses[level]!
        resolve?.setResolutionScale?.(level === 2 ? 2 / 3 : 1)
        pipeline.needsUpdate = true
      }
      if (!traced && active.setPlainMaterials) hands.materials = (level) => active.setPlainMaterials!(level > 0)
      if (!traced) hands['sun shadows'] = (level) => shadows.choose(level)
      else if (active.setRayShare) hands.rays = (level) => active.setRayShare!([1, 0.5, 0.25][level]!)
      return hands
    },
    /** Once everything stands where it will be in this frame. */
    follow(moment: Moment, _dt: number) {
      shadows.follow(camera)
      active.setIndirectSpecularVisible?.(moment.reflections)
      active.setIndirectDiffuseVisible?.(moment.gi)
    },
    draw(moment: Moment, dt: number) {
      still?.set(renderer, scene, moment, lighting.lamps)
      rain.draw(renderer, moment, lighting.ambient)
      if (pipeline.outputNode === lenses[3]) exposure?.advance(dt)
      else eye?.advance(dt)
      pipeline.render()
    },
    /** A cut: nothing of the frames before counts. */
    reset() {
      eye?.reset()
      exposure?.reset()
      resolve?.reset()
    },
    /** The eye's response to each part of the picture by itself, on and off. */
    regional() { local.value = 1 - local.value },
  }
}

export async function flat(renderer: T.WebGPURenderer, scene: T.Scene, camera: T.PerspectiveCamera, { rain, lighting, movers, damp }: { rain: Rain; lighting: Lighting } & Pick<Parameters<typeof direct>[2], 'movers' | 'damp'>) {
  const picture = await direct(renderer, scene, { city: lighting.city, lamps: lighting.lamps, plan: lighting.light!.air, movers, damp })
  const drops = rain.within(picture.exposure)
  scene.add(drops.mesh)
  return {
    view: undefined,
    scale: 1,
    traced: false,
    get suns() { return [picture.suns.street, picture.suns.moving] },
    hands(): Hands {
      return {
        pixels(level) { renderer.setPixelRatio([1, 0.92, 0.85, 0.72, 0.6][level]!) },
        // three.js reads this for every frame, and has no other way to set it after the first.
        edges(level) { (renderer as unknown as { _samples: number })._samples = level ? 0 : 4 },
        'sun shadows'(level) { picture.choose(level) },
      }
    },
    follow(moment: Moment, dt: number) {
      picture.update(moment, camera, dt)
      drops.update(moment, lighting.ambient)
    },
    draw() { renderer.render(scene, camera) },
    reset() { picture.reset() },
    regional: undefined,
  }
}
