import * as T from 'three/webgpu'
import { StillAir, StillLight, StillScene, stillLit, TRACED_LAYER, unite, type Plan } from '@threert/three/still'
import { read } from './assets.ts'
import { fixtures } from './arcade.ts'
import { FULL, street } from './light.ts'
import type { Moment } from './relight.ts'

// The street from the file that every device shares (tools/prepare.ts), drawn by ThreeRT's own code. The walk says only
// which of its materials belongs to which surface.

/** How a mesh that the walk builds while it loads is called there. */
export const builtKey = ({ name, geometry }: T.Mesh) => `built ${name}#${(geometry.index ?? geometry.getAttribute('position')).count}`

/** How far off, in metres, the street may be that rays meet, and the ground there: the sun is low, and a slab that stands
 * out of it has a long shadow. */
const CUT = 0.08, GROUND = 0.02
const ground = /^(road|paving|flags|water)\/|setts|road/

export type Still = { readonly scene: StillScene; readonly statics: T.BufferGeometry[]; built(): void; traced(lamps: T.PointLight[]): StillRays }
export type StillRays = ReturnType<typeof rays>
export async function stillStreet(city: T.Group, material: (tag: string, r: number, m: number, e: number, hue?: [number, number, number]) => Promise<T.Material>): Promise<Still | undefined> {
  const plan = (await read('still.json').catch(() => undefined)) as Plan | undefined
  if (!plan) return
  const materials = new Map<string, T.Material>()
  // What the walk draws apart from the street, because it changes (tools/street.ts).
  const apart = (key: string) => key.startsWith('lamp/') || key.startsWith('extra ')
  for (const { key } of plan.surfaces) if (!key.startsWith('built ') && !apart(key)) {
    const [tag, r, m, e, hue] = key.split('/') as [string, string, string, string, string?]
    materials.set(key, await material(tag, +r, +m, +e, hue?.split(',').map(Number) as [number, number, number] | undefined))
  }
  // What a byte of each channel stands for is the file's to say.
  plan.channels.forEach(({ full }, i) => { FULL[i] = full })
  const data = await read('still.bin')
  let scene!: StillScene
  return {
    get scene() { return scene }, get statics() { return scene.geometries },
    /** Once the shops, the tenements and the setts stand: what they look like, on the triangles of the file. */
    built() {
      const meshes = new Map((city.children as T.Mesh[]).filter((o) => o.isMesh && !(o as unknown as T.InstancedMesh).isInstancedMesh).map((o) => [builtKey(o), o]))
      const old = (key: string) => {
        const mesh = meshes.get(key)
        if (!mesh) throw new Error(`still.json is not of this walk (${key}). Run npm run walk:still`)
        return mesh
      }
      scene = new StillScene(plan, data, {
        material: ({ key }) => (apart(key) ? undefined : key.startsWith('built ') ? (old(key).material as T.Material) : materials.get(key)),
        mesh({ key }) {
          const { castShadow, receiveShadow, renderOrder } = key.startsWith('built ') ? old(key) : { castShadow: true, receiveShadow: true, renderOrder: 0 }
          return { castShadow, receiveShadow, renderOrder }
        },
        // With maps of the sun each surface is lit by a material of its own (baked.ts).
        unite: street.known,
        pieces: street.known,
      })
      for (const { key } of plan.surfaces) {
        if (!key.startsWith('built ') || apart(key)) continue
        const from = old(key), mesh = scene.mesh(key)
        if (mesh) for (const name of ['uv', 'color']) if (!from.geometry.getAttribute(name)) mesh.geometry.deleteAttribute(name)
        from.removeFromParent()
      }
      city.add(scene.group)
    },
    traced: (lamps) => rays(lamps, city, scene, plan, data),
  }
}

/** The street in the light that is known, for a renderer that traces rays: those are left for the sun and what shines. */
function rays(lamps: T.PointLight[], city: T.Group, scene: StillScene, plan: Plan, data: ArrayBuffer) {
  const light = new StillLight(plan), air = new StillAir(plan, data), made = new Map<T.Material, T.Material>()
  for (const mesh of scene.group.children as T.Mesh[]) {
    const from = mesh.material as T.MeshStandardMaterial
    let lit = made.get(from)
    if (!lit) made.set(from, (lit = from.transparent ? from : stillLit(from, light)))
    mesh.material = lit
  }
  scene.traced((name) => (ground.test(name) ? GROUND : CUT))
  // Lamps and signs are many small objects, each with a switch of its own.
  const small = unite((city.children as T.Mesh[]).filter((o) => o.isMesh), undefined, { shining: true })
  for (const one of small) one.mesh.userData.threeRTStill = true
  city.add(air.light(lamps))
  const sky = { zenith: new T.Color(), horizon: new T.Color() }, sun = new T.Color(), arcade = new T.Color(), street = new T.Color(), part = new T.Color()
  let clouds: ReturnType<typeof average> | undefined
  return {
    context: air.context(),
    /** Whether the renderer finds the triangles of the picture itself, in one index of the whole street. When rays are off it does not. */
    set found(on: boolean) { scene.pieces = on },
    /** Before a picture: what the sky, the sun and the lamps are worth now. */
    set(renderer: T.WebGPURenderer, root: T.Scene, moment: Moment, lamps: T.PointLight[]) {
      if (!clouds) {
        clouds = average(root.environment as T.DataTexture)
        root.traverse((o) => { (o as Partial<T.DirectionalLight>).shadow?.camera.layers.enable(TRACED_LAYER) })
      }
      for (const one of small) one.update?.()
      const strength = root.environmentIntensity, gradient = root.userData.threeRTEnvironmentGradient as { horizon: T.Color; direction: T.Vector3 }
      sky.zenith.copy(root.userData.threeRTEnvironmentTint as T.Color).multiply(clouds.zenith).multiplyScalar(strength)
      sky.horizon.copy(gradient.horizon).multiply(clouds.horizon).multiplyScalar(strength)
      const source = root.children.find((o): o is T.DirectionalLight => o instanceof T.DirectionalLight)!
      sun.copy(source.color).multiplyScalar(source.intensity / Math.PI)
      const [first, ...others] = lamps
      arcade.copy(first!.color).multiplyScalar(first!.intensity / fixtures[0]!.cd)
      street.setScalar(0)
      others.forEach((lamp, i) => street.add(part.copy(lamp.color).multiplyScalar(lamp.intensity / fixtures[i + 1]!.cd / others.length)))
      const now = { at: moment.hour, sky, sun, lamps: { arcade, street } }
      light.set(now, gradient.direction)
      air.set(renderer, now)
    },
  }
}
/** What the clouds are like on average over the horizon, in the two parts of the sky (tools/prepare.ts). */
export function average({ image }: Pick<T.DataTexture, 'image'>) {
  const { data, width, height } = image as { data: Uint16Array; width: number; height: number }, zenith = new T.Color(0, 0, 0), horizon = new T.Color(0, 0, 0), part = new T.Color(), cloud = new T.Color()
  let high = 0, low = 0
  for (let j = height / 2 + 4; j < height; j += 8) {
    // A row has less of the sky the higher it is.
    const angle = (1 - j / height) * Math.PI, band = Math.exp(-6.6 * Math.cos(angle)), wide = Math.sin(angle)
    for (let i = 4; i < width; i += 8) {
      const at = 4 * (j * width + i)
      part.setRGB(...([0, 1, 2].map((k) => T.DataUtils.fromHalfFloat(data[at + k]!)) as [number, number, number]))
      horizon.add(cloud.copy(part).multiplyScalar(wide * band))
      zenith.add(part.multiplyScalar(wide * (1 - band)))
      high += wide * (1 - band)
      low += wide * band
    }
  }
  return { zenith: zenith.multiplyScalar(1 / high), horizon: horizon.multiplyScalar(1 / low) }
}
