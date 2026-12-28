import * as T from 'three/webgpu'
import { BasicShadowFilter, Fn, If, PCFShadowFilter, float, mix, normalWorld, pmremTexture, positionWorld, renderGroup, smoothstep, uniform, vec2, vec4 } from 'three/tsl'
import type { Vehicle } from './vehicle-spec.ts'

export type Runtime = {
  readonly rayTracingEnabled?: boolean
  rayTracing?: { readonly enabled: boolean; readonly available: boolean }
  getHybridStats?(): unknown
}

type Car = { root: T.Group; spec: Vehicle }

// The raster sun map cannot occlude sky light. Approximate the solid angle
// blocked by the floor pan and tyres on the paving, in each car's local
// frame. This only enters the raster environment, leaving direct light alone.
function skylightBelow({ root, spec }: Car) {
  const inverse = new T.Matrix4()
  const local = uniform(inverse).onRenderUpdate(() => inverse.copy(root.matrixWorld).invert())
  const p = local.mul(vec4(positionWorld, 1))
  const x = p.x, y = p.y.abs()
  const edge = vec2(x.abs().sub(spec.halfLength - 0.68), y.sub(0.56)).max(0).length()
  const pan = smoothstep(0.04, 0.98, edge).mul(0.91).add(0.09)
  const axle = x.sub(spec.front.x).abs().min(x.sub(spec.rear.x).abs())
  const contact = vec2(axle, y.sub((spec.front.track + spec.rear.track) / 4)).length()
  return pan.mul(smoothstep(0.06, 0.36, contact).mul(0.85).add(0.15))
}

/** The HDR cloud texture is neutral. In raster mode filter the daylight gradient
 * along with it so that a blue night sky also illuminates blue surfaces.
 * Three supplies the normal for irradiance and the reflection for radiance. */
function filteredSky(scene: T.Scene, vehicles: Car[]) {
  const sky = scene.userData.threeRTEnvironmentGradient
  if (!sky || !scene.environment) return null
  const tint = uniform(scene.userData.threeRTEnvironmentTint as T.Color)
  const band = uniform(sky.horizon as T.Color)
  const forward = uniform(sky.forward as T.Color)
  const sun = uniform(sky.direction as T.Vector3)
  const cloud = pmremTexture(scene.environment)
  const ground = vehicles.reduce<T.Node<'float'>>((factor, car) => factor.mul(skylightBelow(car)), float(1))
  const k = sky.falloff as number, p = sky.exponent as number
  // Cosine-weighted horizon fraction on a horizontal surface, and the
  // narrow-band approximation on a vertical one.
  const horizontal = (2 * (1 - (k + 1) * Math.exp(-k))) / (k * k)
  const vertical = Math.min(1, 4 / (Math.PI * k))
  return Fn((builder: T.NodeBuilder) => {
    const context = builder.context as {
      getUV?: () => T.Node<'vec3'>
      getTextureLevel?: () => T.Node<'float'>
    }
    const d = context.getUV?.() ?? normalWorld
    const rough = context.getTextureLevel?.() ?? float(1)
    const blur = rough.mul(rough)
    const level = d.y.abs()
    const horizon = mix(level.mul(-k).exp(), mix(vertical, horizontal, level), blur)
    const exponent = float(p).div(blur.mul(blur).mul(p - 1).add(1))
    // Broaden the forward lobe without increasing its integrated energy.
    const lobe = d.dot(sun).saturate().pow(exponent).mul(exponent.add(1)).div(p + 1)
    const light = cloud.rgb.mul(mix(tint, band, horizon).add(forward.mul(lobe)))
    return builder.material?.userData.weatherSurface ? light.mul(ground) : light
  })()
}

/** The same sun and fixtures drive a hardware trace or a conventional sun map.
 * Constrain the raster sampler budget to a single directional map. */
export function shadowMode(renderer: T.WebGPURenderer & Runtime, scene: T.Scene, vehicles: Car[] = []) {
  const found = scene.children.find((child): child is T.DirectionalLight => child instanceof T.DirectionalLight)
  if (!found) throw new Error('Missing daylight source')
  const sun = found
  const local: T.Light[] = []
  scene.traverse((object) => {
    if (object !== sun && object instanceof T.Light && object.castShadow) local.push(object)
  })
  const centre = new T.Vector3()
  const right = new T.Vector3()
  const up = new T.Vector3()
  const direction = new T.Vector3()
  const environment = scene.environmentNode
  let filtered: ReturnType<typeof filteredSky> | undefined
  let width = 84, resolution = 3072, step = width / resolution
  const snap = (x: number) => Math.round(x / step) * step - x
  let maps: boolean | undefined
  // From the authored map down (quality.json, "sun shadows"). The last one casts nothing: the map stays bound, since
  // materials would be compiled again without it, and nothing lies within its depth.
  const sizes = [[3072, 84], [2048, 84], [1024, 40], [64, 40]] as const
  let chosen = 0
  // How often a pixel looks into the map: five times for a soft edge, once, not at all. A phone spends as long on the
  // five as on everything else a surface does. The materials stay the ones that are compiled.
  const looks = uniform(5).setGroup(renderGroup)
  type Filter = (inputs: unknown) => T.Node<'float'>
  const [soft, hard] = [PCFShadowFilter, BasicShadowFilter] as unknown as [Filter, Filter]
  // Each input by its name: three.js hands them over in an object that cannot be passed on.
  const filter = ({ depthTexture, shadowCoord, shadow, depthLayer }: Record<string, unknown>) => {
    const lit = float(1).toVar()
    If(looks.greaterThan(1), () => { lit.assign(soft({ depthTexture, shadowCoord, shadow, depthLayer })) })
      .ElseIf(looks.greaterThan(0), () => { lit.assign(hard({ depthTexture, shadowCoord, shadow, depthLayer })) })
    return lit
  }
  // The declarations of three.js do not have it yet.
  ;(sun.shadow as unknown as { filterNode: Filter }).filterNode = Fn(filter as never) as unknown as Filter
  function choose(level: number) {
    chosen = level
    ;[resolution, width] = sizes[level]!
    looks.value = [5, 5, 1, 0][level]!
    step = width / resolution
    if (!maps) return
    sun.shadow.mapSize.setScalar(resolution)
    const extent = width * 0.5
    Object.assign(sun.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, far: level === 3 ? 0.51 : 330 })
    sun.shadow.camera.updateProjectionMatrix()
    // An empty map is drawn once.
    sun.shadow.autoUpdate = level < 3
    sun.shadow.needsUpdate = true
  }
  function follow(camera: T.Camera) {
    const rt = renderer.rayTracing
    const enabled = renderer.rayTracingEnabled ?? rt?.enabled ?? !!renderer.getHybridStats
    const raster = !enabled || rt?.available === false
    if (maps !== raster) {
      maps = raster
      renderer.shadowMap.enabled = maps
      if (maps && filtered === undefined) filtered = filteredSky(scene, vehicles)
      scene.environmentNode = maps ? filtered : environment
      for (const light of local) light.castShadow = !maps
      sun.shadow.autoUpdate = maps
      if (maps) {
        renderer.shadowMap.type = T.PCFShadowMap
        sun.shadow.normalBias = 0.028
        sun.shadow.bias = -0.000042
        sun.shadow.radius = 1.55
        sun.shadow.camera.near = 0.5
        choose(chosen)
      } else {
        sun.target.position.setScalar(0)
        sun.target.updateMatrixWorld()
      }
    }
    if (!maps) return
    // Snap the view centre in light space so the shadow texels stay still while walking.
    direction.copy(sun.position).normalize()
    right.crossVectors(sun.up, direction).normalize()
    up.crossVectors(direction, right)
    centre.copy(camera.position)
    centre.addScaledVector(right, snap(centre.dot(right))).addScaledVector(up, snap(centre.dot(up)))
    sun.target.position.copy(centre)
    sun.target.updateMatrixWorld()
    sun.position.add(centre)
  }
  return { sun, follow, choose, get raster() { return !!maps } }
}
