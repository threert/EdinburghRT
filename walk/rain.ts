import * as T from 'three/webgpu'
import { courtSamples } from './close-grade.ts'
import {
  Fn,
  If,
  Discard,
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  float,
  perspectiveDepthToViewZ,
  positionLocal,
  smoothstep,
  texture,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { read, shelterGrid } from './assets.ts'
import { origin } from './scene.ts'
import { ripples } from './ripples.ts'
import type { Moment } from './relight.ts'

function drops(count: number) {
  let state = 317
  const data = new Float32Array(count * 4)
  for (let i = 0; i < data.length; i++) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    data[i] = state / 4294967296
  }
  return new T.InstancedBufferAttribute(data, 4)
}

// A roof outside the frustum still shelters the observer. The height
// field comes entirely from the city's geometry, with no lighting baked in.
export async function rainField() {
  const { width, height, scale, ox, oy } = shelterGrid
  const heights = new Uint16Array(await read('shelter.bin'))
  if (heights.length !== width * height) throw Error('Invalid roof height field')
  courtSamples(shelterGrid, 0.5, (i, z) => {
    if (T.DataUtils.fromHalfFloat(heights[i]!) < 86.85) heights[i] = T.DataUtils.toHalfFloat(z)
  })
  const roof = new T.DataTexture(heights, width, height, T.RedFormat, T.HalfFloatType)
  roof.needsUpdate = true
  function ceiling(world: T.Node<'vec3'>) {
    const grid = vec2(world.x.add(origin[0] - ox), world.z.negate().add(origin[1] - oy)).mul(
      vec2(scale / width, scale / height),
    )
    const edge = grid.min(grid.oneMinus())
    return edge.x
      .min(edge.y)
      .greaterThanEqual(0)
      .select(texture(roof, grid).level(float(0)).r, float(0))
  }
  return { heights, ceiling, waves: ripples(ceiling) }
}

export type RainField = Awaited<ReturnType<typeof rainField>>

// Free-falling drops are depth tested against the current camera after
// reconstruction. A fast streak cannot poison the static stone's history.
export function shower(field: RainField, camera: T.PerspectiveCamera, fixtures: T.PointLight[]) {
  const time = uniform(0)
  const strength = uniform(0)
  const sky = uniform(new T.Color())
  const lamps = fixtures.map(() => uniform(new T.Vector4()))
  const clip = uniform(new T.Vector2())
  const plane = new T.PlaneGeometry(2, 2)
  const geometry = new T.InstancedBufferGeometry()
  geometry.setIndex(plane.index)
  geometry.setAttribute('position', plane.getAttribute('position'))
  geometry.setAttribute('uv', plane.getAttribute('uv'))
  geometry.setAttribute('seed', drops(17500))
  geometry.instanceCount = 17500
  const material = new T.MeshBasicNodeMaterial()
  const seed = attribute('seed', 'vec4')
  const box = vec3(30, 19, 30)
  const drift = vec3(1.6, seed.w.mul(-3.7).sub(7.5), 0.71).mul(time)
  const world = seed.xyz.add(drift.sub(cameraPosition).div(box)).fract().sub(0.5).mul(box).add(cameraPosition)
  const hidden = world.y.add(origin[2]).lessThan(field.ceiling(world))
  const centre = cameraViewMatrix.mul(vec4(world, 1))
  const depth = centre.z.negate()
  const d = varying(depth)
  const intensity = varying(smoothstep(seed.w.mul(0.7), seed.w.mul(0.7).add(0.3), strength))
  const pool = varying(
    lamps.reduce<T.Node<'float'>>((sum, lamp) => {
      const delta = lamp.xyz.sub(world)
      const d2 = delta.dot(delta)
      return sum.add(smoothstep(8, 55, d2).oneMinus().mul(lamp.w).div(d2.add(0.48)))
    }, float(0)),
  )
  const size = depth.mul(0.00135).max(0.002)
  const streak = cameraViewMatrix.mul(vec4(-0.014, 0.08, -0.006, 0)).xyz
  const offset = vec3(positionLocal.x.mul(size), 0, 0).add(streak.mul(positionLocal.y).mul(seed.w.add(0.6)))
  material.vertexNode = hidden.select(vec4(2, 2, 2, 1), cameraProjectionMatrix.mul(centre.add(vec4(offset, 0))))
  material.fragmentNode = Fn(() => {
    const v = uv().mul(2).sub(1)
    const r2 = v.dot(v)
    If(r2.greaterThan(1), () => {
      Discard()
    })
    const fade = smoothstep(0.7, 2.6, d).mul(smoothstep(9, 15, d).oneMinus())
    return vec4(r2.oneMinus().pow(1.6).mul(fade).mul(intensity), d, pool, 1)
  })()
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  const tint = sky.mul(0.36)
  const target = new T.RenderTarget(1, 1, {
    type: T.HalfFloatType,
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
  })
  const image = texture(target.texture, uv())
  const pos = new T.Vector3()
  let ready = false
  function fall(state: Moment, environment: T.Color) {
    const rain = state.rain > 0.005 ? state.rain : 0
    strength.value = rain
    field.waves.update(state.seconds, rain)
    sky.value.copy(environment)
    time.value = state.seconds
    clip.value.set(camera.near, camera.far)
    fixtures.forEach((light, i) => {
      light.getWorldPosition(pos)
      lamps[i]!.value.set(pos.x, pos.y, pos.z, light.intensity / 39)
    })
    return rain > 0
  }
  function draw(renderer: T.WebGPURenderer, state: Moment, environment: T.Color) {
    // Create the pipeline and its attachments alongside the first frame.
    if (!fall(state, environment) && ready) return
    target.setSize(innerWidth, innerHeight)
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    try {
      renderer.render(mesh, camera)
      ready = true
    } finally {
      renderer.setRenderTarget(before)
    }
  }
  function combine(beauty: T.Node<'vec4'>, depth: T.Node<'float'>) {
    const eye = perspectiveDepthToViewZ(depth, clip.x, clip.y).negate()
    const visible = smoothstep(0, 0.2, eye.sub(image.g)).mul(image.r).mul(strength)
    return vec4(beauty.rgb.add(tint.add(vec3(1.2, 0.6, 0.29).mul(image.b)).mul(visible)), beauty.a)
  }
  /** The same drops as part of the scene, for a picture without layers: fewer, onto what the display shows already. */
  function within(exposure: T.Node<'float'>) {
    const drawn = material.clone()
    Object.assign(drawn, { transparent: true, depthWrite: false, fog: false, blending: T.AdditiveBlending, vertexNode: material.vertexNode })
    drawn.fragmentNode = Fn(() => {
      const v = uv().mul(2).sub(1)
      const fade = smoothstep(0.7, 2.6, d).mul(smoothstep(9, 15, d).oneMinus())
      const seen = v.dot(v).oneMinus().max(0).pow(1.6).mul(fade).mul(intensity).mul(strength)
      return vec4(tint.add(vec3(1.2, 0.6, 0.29).mul(pool)).mul(seen).mul(exposure), 1)
    })()
    const few = geometry.clone()
    few.instanceCount = 6000
    const shown = new T.Mesh(few, drawn)
    shown.frustumCulled = false
    shown.renderOrder = 2
    return { mesh: shown, update(state: Moment, environment: T.Color) { shown.visible = fall(state, environment) } }
  }
  clip.value.set(camera.near, camera.far)
  return { draw, combine, within }
}
