// The materials of the walk for a GPU that draws it once, straight onto the display (baked.ts): each adds up the light
// that was worked out for its corners (tools/bake.ts), and does its own tone mapping.
import * as T from 'three/webgpu'
import {
  Discard, If, attribute, cameraPosition, diffuseColor, diffuseContribution, dot, exp, float, mat3, materialEmissive, mix,
  modelWorldMatrix, normalLocal, normalView, normalWorld, normalWorldGeometry, positionViewDirection, positionWorld, pow, reflectVector, renderGroup,
  roughness, smoothstep, specularColor, texture, uniform, uv, varying, vec2, vec3, vec4, vertexColor,
} from 'three/tsl'
import { FULL } from './light.ts'
import { local } from './sky.ts'

export type Pbr = T.MeshStandardMaterial | T.MeshStandardNodeMaterial
/** The light around something that moves: from above, from below, and how much of the sky is open there. */
export type Glow = { up: T.Color; down: T.Color; open: number }
/** Where water stands and where rain falls (pavement.ts): a map over the ground, and the way to it. */
export type Damp = { map: T.Texture; at(world: T.Node<'vec3'>): T.Node<'vec2'>; wet: T.Node<'float'>; rain: T.Node<'vec2'> }
type Scalar = T.Node<'float'>
type Vector = T.Node<'vec3'>
/** Metres the sun's map of the street covers. */
export const REACH = 64

export const shared = <V extends T.Color | T.Vector3 | T.Vector4 | number>(value: V) => uniform(value as never).setGroup(renderGroup) as unknown as T.UniformNode<never, V> & T.Node<never>

/** The light of the moment, for every material alike. */
export function conditions() {
  return {
    zenith: shared(new T.Color()) as unknown as T.UniformNode<'color', T.Color>,
    horizon: shared(new T.Color()) as unknown as T.UniformNode<'color', T.Color>,
    forward: shared(new T.Color()) as unknown as T.UniformNode<'color', T.Color>,
    arcade: shared(new T.Color()) as unknown as T.UniformNode<'color', T.Color>,
    street: shared(new T.Color()) as unknown as T.UniformNode<'color', T.Color>,
    /** What a white surface that faces the sun sends back. */
    sun: shared(new T.Color()) as unknown as T.UniformNode<'color', T.Color>,
    towards: shared(new T.Vector3()) as unknown as T.UniformNode<'vec3', T.Vector3>,
    /** How much of each of HOURS there is in this one. */
    hours: shared(new T.Vector4()) as unknown as T.UniformNode<'vec4', T.Vector4>,
    /** Where the street's map is, and how much of the sun comes from maps: 2, both; 1, the street's; 0, what was baked. */
    centre: shared(new T.Vector3()) as unknown as T.UniformNode<'vec3', T.Vector3>,
    maps: shared(2) as unknown as T.UniformNode<'float', number>,
    /** The way from a place in the street's map to that in the other: they lie alike. A shift, and by how much larger. */
    beside: shared(new T.Vector4()) as unknown as T.UniformNode<'vec4', T.Vector4>,
    exposure: shared(1) as unknown as T.UniformNode<'float', number>,
    haze: shared(new T.Color()) as unknown as T.UniformNode<'color', T.Color>,
    density: shared(0) as unknown as T.UniformNode<'float', number>,
    /** One over the light that the eye takes for the middle. */
    level: shared(1) as unknown as T.UniformNode<'float', number>,
  }
}
export type Conditions = ReturnType<typeof conditions>

export const grey = vec3(0.2126, 0.7152, 0.0722)
/** AgX as three.js has it (agxToneMapping) and the step to sRGB in one, for a phone: a polynomial of its logarithm, two
 * powers and four matrices become a fraction and two. On 20 000 colours it is off by 2 of 255 on average, by 7 at most. */
const display = (light: Vector) => {
  const x = mat3(0.5448, 0.3738, 0.0814, 0.1404, 0.7541, 0.1054, 0.0888, 0.1789, 0.7323).mul(light).toVar() as unknown as Vector
  const y = x.mul(x.mul(12.7313).add(9.1986)).sub(0.0131).div(x.mul(x.mul(12.3313).add(14.6495)).add(1)).max(0) as unknown as Vector
  return mat3(1.9649, -0.8559, -0.1088, -0.2994, 1.3264, -0.027, -0.1644, -0.2382, 1.4025).mul(y).clamp(0, 1) as unknown as Vector
}
/** How far the eye opens for a part of the picture that is this bright without its texture: a little further for a dark
 * one, by as much as in the layered picture (picture.ts, localGain). */
const opened = (around: Scalar, { exposure, level }: Conditions) => pow(around.mul(level).max(1e-4), -local.strength).clamp(2 ** -local.highlights, 2 ** local.shadows).mul(exposure) as unknown as Scalar
/** From light to what the display shows. */
export const film = (light: Vector, around: Scalar, now: Conditions) => display(light.mul(opened(around, now)) as unknown as Vector)

const squared = (name: string) => { const a = attribute(name, 'vec4') as unknown as T.Node<'vec4'>; return a.mul(a) }

/** A material of the walk, lit by what is known already. Everything the walk changes on the one it stands for, it
 * changes here. */
export class Baked extends T.MeshStandardNodeMaterial {
  private readonly now: Conditions
  private readonly glow: (object: T.Object3D) => Glow
  private readonly sunlight: () => T.Node<'float'>
  private readonly ground: boolean
  private bright: T.Node<'float'> = float(0.1)
  /** three.js sends the draws that light.ts chose only for materials in which it finds a node. */
  readonly moment: T.Node
  constructor(from: Pbr, now: Conditions, glow: (object: T.Object3D) => Glow, sunlight: () => T.Node<'float'>) {
    super()
    const { map, normalMap, roughnessMap, metalnessMap, emissiveMap, vertexColors, side, transparent, depthWrite, polygonOffset, polygonOffsetFactor, polygonOffsetUnits, name } = from
    Object.assign(this, { map, normalMap, roughnessMap, metalnessMap, emissiveMap, vertexColors, side, transparent, depthWrite, polygonOffset, polygonOffsetFactor, polygonOffsetUnits, name })
    this.color = from.color
    this.emissive = from.emissive
    this.normalScale = from.normalScale
    for (const key of ['roughness', 'metalness', 'opacity', 'emissiveIntensity', 'visible'] as const) Object.defineProperty(this, key, { get: () => from[key], set() {} })
    if (from instanceof T.MeshStandardNodeMaterial) for (const key of ['colorNode', 'normalNode', 'roughnessNode', 'maskNode'] as const) this[key] = from[key] as never
    this.lights = false
    this.now = now
    this.moment = now.exposure as T.Node
    this.glow = glow
    this.sunlight = sunlight
    this.ground = !!from.userData.weatherSurface
  }
  override setupLighting(builder: T.NodeBuilder) {
    const { now, ground } = this
    const baked = builder.geometry!.hasAttribute('light0')
    let around: T.Node<'vec3'>, sunny: T.Node<'float'>, open: T.Node<'float'>, beside: T.Node<'vec3'> | undefined
    if (baked) {
      const [sky, direct, shine] = ['light0', 'light1', 'light2'].map(squared) as [T.Node<'vec4'>, T.Node<'vec4'>, T.Node<'vec4'>]
      const sum = now.zenith.mul(sky.x).add(now.horizon.mul(sky.y)).add(now.arcade.mul(sky.z)).add(now.street.mul(sky.w)).add(now.sun.mul(dot(shine, now.hours).mul(FULL[8]!)))
      const got = varying(vec4(sum as unknown as T.Node<'vec3'>, dot(direct, now.hours)))
      around = got.xyz
      sunny = got.w
      open = varying(sky.x.add(sky.y))
      // The relief of a stone is not in the light of its corners: what is turned to the sky gets more of it.
      if (this.normalMap || this.normalNode) around = around.mul(normalWorld.y.sub(normalWorldGeometry.y).mul(0.7).add(1).clamp(0.3, 1.6)) as T.Node<'vec3'>
    } else {
      const up = uniform(new T.Color()).onObjectUpdate(({ object }) => this.glow(object!).up), down = uniform(new T.Color()).onObjectUpdate(({ object }) => this.glow(object!).down)
      around = mix(down, up, normalWorld.y.mul(0.5).add(0.5)) as unknown as T.Node<'vec3'>
      sunny = normalWorld.dot(now.towards).max(0) as unknown as T.Node<'float'>
      open = uniform(0.5).onObjectUpdate(({ object }) => this.glow(object!).open)
      beside = down as unknown as T.Node<'vec3'>
    }
    const facing = normalWorld.dot(now.towards).max(0)
    const near = smoothstep(REACH * 0.38, REACH * 0.47, positionWorld.sub(now.centre).length()).oneMinus().mul(now.maps.min(1))
    const direct = mix(sunny, facing.mul(this.sunlight()), near).toVar()
    const received = around.add(now.sun.mul(direct)).toVar() as unknown as T.Node<'vec3'>
    // Of a surface that is neither bright nor dark.
    this.bright = received.dot(grey).mul(0.18) as unknown as T.Node<'float'>
    let light = (diffuseContribution as unknown as T.Node<'vec3'>).mul(received) as unknown as T.Node<'vec3'>
    // What shines: wet stone, metal, glass. It mirrors the sky where that is open, and what stands around elsewhere.
    if (ground || this.transparent || this.metalness > 0.1 || this.metalnessMap || this.roughness < 0.5) {
      const r = reflectVector as unknown as T.Node<'vec3'>, facingEye = normalView.dot(positionViewDirection).clamp(0, 1)
      const band = mix(exp(r.y.abs().mul(-6.6)), 0.3, roughness.mul(roughness))
      const above = mix(now.zenith, now.horizon, band) as unknown as T.Node<'vec3'>
      const seen = open.mul(1.7).clamp(0, 1).mul(smoothstep(0.02, 0.45, r.y))
      const p = float(0.5).div(pow(roughness.max(0.12), 4)).min(700)
      const glint = now.sun.mul(pow(r.dot(now.towards).max(0), p)).mul(p.add(1).mul(0.5)).mul(direct.div(facing.max(0.08)).min(1))
      // Walls send about as much light as the ground does. Right below, a car keeps the light from it.
      const below = beside ? beside.mul(smoothstep(0, 0.7, r.y.negate()).mul(-0.6).add(1)) : around.mul(0.42)
      const mirrored = mix(below, above, seen).add(glint) as unknown as T.Node<'vec3'>
      const edge = pow(facingEye.oneMinus(), 5)
      if (this.transparent) {
        diffuseColor.a.assign(mix(diffuseColor.a, 0.85, edge))
        light = light.mul(0.3).add(mirrored) as unknown as T.Node<'vec3'>
      } else {
        const least = specularColor as unknown as T.Node<'vec3'>, share = least.add(vec3(roughness.oneMinus()).max(least).sub(least).mul(edge))
        light = light.add(mirrored.mul(share)) as unknown as T.Node<'vec3'>
      }
    }
    return light.add(vec3(materialEmissive as unknown as T.Node<'vec3'>)) as never
  }
  override setupOutput(builder: T.NodeBuilder, output: T.Node<'vec4'>) {
    const seen = vec4(super.setupOutput(builder, output) as T.Node<'vec4'>)
    return vec4(film(seen.rgb as unknown as T.Node<'vec3'>, this.bright, this.now), seen.a) as never
  }
}

/** The textures of a kind of stone in one: its relief to the right and up, how rough it is, and its shade as a root. The
 * survey has the ground without colour. For a wall, which has no map of its roughness, how red it is instead: the more,
 * the less blue. A phone waits for textures longer than for anything it works out. */
export function packer(renderer: T.WebGPURenderer) {
  const made = new Map<string, T.Texture>()
  return ({ map, normalMap, roughnessMap }: Pbr) => {
    // Water has a relief and nothing else.
    if (!normalMap) return
    const id = [map?.id, normalMap.id, roughnessMap?.id].join()
    let packed = made.get(id)
    if (!packed) {
      const { width, height } = normalMap.image as { width: number; height: number }
      const target = new T.RenderTarget(width, height, { depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter })
      packed = target.texture
      Object.assign(packed, { wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, anisotropy: 4 })
      const copy = new T.NodeMaterial(), bump = texture(normalMap).xy
      copy.fragmentNode = map ? vec4(bump, roughnessMap ? texture(roughnessMap).g : texture(map).r.div(texture(map).g.max(0.004)).mul(0.5), texture(map).g.sqrt()) : vec4(bump, 0.5, 1)
      copy.blending = T.NoBlending
      renderer.setRenderTarget(target)
      new T.QuadMesh(copy).render(renderer)
      renderer.setRenderTarget(null)
      copy.dispose()
      made.set(id, packed)
    }
    return packed
  }
}

/** A stone's or a metal's surface with nothing of its own but colour. */
export const plain = (m: Pbr) => !m.transparent && !m.emissiveMap && m.emissive.getHex() === 0 && !m.metalnessMap && !m.alphaTest

/** The sun's maps of the street and of what moves, as pictures: `shadow()` in three.js finds the place in a map for
 * every pixel, and here the corners know it. */
export type Map = { depth: T.DepthTexture; matrix: T.Node<'mat4'>; lift: number; bias: number }

/** What the street is built of, close to all of the picture. A phone has few steps for a pixel, so all that changes
 * slowly is worked out at the corners: the light, how far the eye opens for it, the haze, the way into the sun's maps.
 * The textures lie along the axes of the city: their directions are known. */
export class Stonework extends T.NodeMaterial {
  readonly moment: T.Node
  private readonly from: Pbr
  private readonly look: { detail: T.Texture | undefined; damp: Damp | undefined; now: Conditions; maps: Map[] }
  constructor(from: Pbr, look: Stonework['look']) {
    super()
    this.name = from.name
    this.side = from.side
    this.polygonOffset = from.polygonOffset
    this.polygonOffsetFactor = from.polygonOffsetFactor
    this.polygonOffsetUnits = from.polygonOffsetUnits
    Object.defineProperty(this, 'visible', { get: () => from.visible, set() {} })
    this.lights = this.fog = false
    this.from = from
    this.look = look
    this.moment = look.now.exposure as T.Node
  }
  private get shines() { return !!this.look.damp || this.from.metalness > 0.1 || this.from.roughness < 0.45 }
  override customProgramCacheKey() {
    const { from, look: { detail, damp } } = this
    return [super.customProgramCacheKey(), detail?.id, !!damp, !!from.roughnessMap, from.vertexColors, this.shines].join()
  }
  override setupDiffuseColor() { diffuseColor.assign(vec4(1)) }
  override setupLighting(builder: T.NodeBuilder) {
    const { from, shines, look: { detail, damp, now, maps } } = this
    // At the corners.
    const colour = uniform(from.color) as unknown as Vector, world = positionWorld as unknown as Vector
    const [sky, straight, shine] = ['light0', 'light1', 'light2'].map(squared) as [T.Node<'vec4'>, T.Node<'vec4'>, T.Node<'vec4'>]
    const sum = now.zenith.mul(sky.x).add(now.horizon.mul(sky.y)).add(now.arcade.mul(sky.z)).add(now.street.mul(sky.w)).add(now.sun.mul(dot(shine, now.hours).mul(FULL[8]!)))
    // Light goes further around corners than two surfaces, which is as far as it was followed.
    const around = (sum as unknown as Vector).add((now.zenith as unknown as Vector).add(now.horizon as unknown as Vector).mul(0.045)) as unknown as Vector
    const sunny = dot(straight, now.hours) as unknown as Scalar
    const eye = cameraPosition.sub(world) as unknown as Vector, far = eye.length().mul(now.density)
    // Sheets are seen from both sides.
    const normal = modelWorldMatrix.mul(vec4(normalLocal, 0)).xyz.normalize() as unknown as Vector
    const face = normal.mul(normal.dot(eye.normalize()).lessThan(-0.2).select(float(-1), float(1))) as unknown as Vector
    const facing = face.dot(now.towards) as unknown as Scalar
    const clear = exp(far.mul(far).negate()) as unknown as Scalar
    // The maps know better than the corners where the sun ends: near them it counts for less here.
    const near = smoothstep(REACH * 0.38, REACH * 0.47, world.sub(now.centre).length()).oneMinus().mul(now.maps.min(1)) as unknown as Scalar
    const gain = opened(around.add(now.sun.mul(sunny).mul(near.mul(-0.7).add(1))).dot(grey).mul(0.18) as unknown as Scalar, now)
    const strength = uniform(0.3).onRenderUpdate(() => from.normalScale.x) as unknown as Scalar
    // The way that the relief of a wall leans: to the sky, and to the sun along the texture's two directions.
    const lies = face.y.abs().greaterThan(0.72), side = face.x.abs().greaterThan(face.z.abs()).and(lies.not())
    const lean = vec3(lies.select(float(0), float(0.7)), side.select(now.towards.z.negate(), now.towards.x), lies.select(now.towards.z.negate(), now.towards.y)).mul(strength)

    // For the pixels between them. Of the sun: how much of what faces it gets, which shadows cut; how much it is faced.
    const light = varying(vec4(around.mul(gain).mul(clear), gain.mul(clear)))
    const tint = varying(vec4((from.vertexColors && builder.geometry!.hasAttribute('color') ? vertexColor().rgb.mul(colour) : colour) as Vector, gain.mul(clear.oneMinus())))
    const sun = varying(vec2(sunny.div(facing.max(0.08)).min(1), facing))
    const lit = sun.x.toVar()
    If(now.maps.greaterThan(0), () => {
      // One place for both: what goes from the corners to the pixels costs a phone more than what is worked out there.
      const [street, moving] = maps as [Map, Map], { matrix, lift, bias } = street
      const place = varying(matrix.mul(vec4(world.add(face.mul(lift)), 1)).xyz.mul(vec3(1, -1, 1)).add(vec3(0, 1, bias))) as unknown as Vector
      // What faces away has no use for the map. Reading one place of it again and again takes a phone no time.
      const cast = texture(street.depth, sun.y.greaterThan(0).select(place.xy, vec2(0))).compare(place.z).toVar() as unknown as Scalar
      If(now.maps.greaterThan(1), () => { cast.mulAssign(texture(moving.depth, place.xy.mul(now.beside.w).add(now.beside.xy)).compare(place.z.add(now.beside.z)) as unknown as Scalar) })
      lit.assign(mix(lit, cast, varying(near)))
    })

    let shade = tint.rgb as unknown as Vector, rough: Scalar = uniform(0.7).onRenderUpdate(() => from.roughness) as unknown as Scalar
    let received = light.rgb as unknown as Vector, faced: Scalar = sun.y.max(0) as unknown as Scalar, n: Vector | undefined
    if (detail) {
      const seen = texture(detail, varying(uv())).toVar(), bump = seen.xy.mul(2).sub(1).toVar()
      shade = shade.mul(seen.a.mul(seen.a)) as unknown as Vector
      if (damp) {
        // As pavement.ts has it: a film of water in the hollows, damp stone around, joints that drain.
        const up = varying(face), place = texture(damp.map, varying(damp.at(world))).xy.toVar(), falling = damp.wet.mul(place.y)
        const flood = smoothstep(0.185, 1.23, falling.mul(0.79).add(place.x.add(bump.x.mul(0.35)).clamp(0, 1).mul(0.67))).mul(falling).toVar()
        const standing = smoothstep(0.77, 0.965, up.y), own = up.toVar()
        if (from.roughnessMap) {
          const grain = seen.z
          rough = mix(grain.mul(0.21).add(0.675), mix(grain.mul(0.965).max(0.493), grain.mul(0.246).add(0.038), flood), standing) as unknown as Scalar
          shade = shade.mul(flood.mul(-0.428).add(1)) as unknown as Vector
          const tilt = bump.mul(strength.mul(1.6)).mul(flood.mul(-0.6).add(1)).mul(standing.mul(0.75).add(0.25))
          own.addAssign(vec3(tilt.x, 0, tilt.y.negate()))
        } else {
          Discard(falling.add(place.x.mul(0.58)).lessThan(0.985))
          rough = mix(0.245, 0.087, flood) as unknown as Scalar
          own.addAssign(vec3(bump.x, 0, bump.y.negate()).mul(0.05))
        }
        If(damp.rain.y.greaterThan(0), () => {
          const ring = rings(world.xz as unknown as T.Node<'vec2'>, damp.rain.x), near = varying(smoothstep(4, 15, eye.length()).oneMinus())
          own.addAssign(vec3(ring.x, 0, ring.y).mul(near).mul(damp.rain.y).mul(place.y).mul(standing))
        })
        // One step towards a length of one: it is close to that.
        n = own.mul(own.dot(own).mul(-0.5).add(1.5)).toVar() as unknown as Vector
        faced = n.dot(now.towards).max(0).toVar() as unknown as Scalar
      } else {
        shade = shade.mul(vec3(seen.z.mul(2), 1, seen.z.mul(-2).add(2))) as unknown as Vector
        const leaning = varying(lean)
        received = received.mul(bump.y.mul(leaning.x).add(1)) as unknown as Vector
        faced = sun.y.add(bump.dot(leaning.yz)).max(0) as unknown as Scalar
      }
    }
    const direct = faced.mul(lit).mul(light.a)
    let seen = shade.mul(received.add(now.sun.mul(direct))) as unknown as Vector
    if (shines) {
      // It mirrors the sky where that is open, and what stands around elsewhere.
      const own = n ?? (varying(face).normalize().toVar() as unknown as Vector), towards = varying(eye.normalize()).toVar() as unknown as Vector
      const open = varying(sky.x.add(sky.y).mul(1.7).clamp(0, 1))
      const across = own.dot(towards).toVar(), r = own.mul(across.mul(2)).sub(towards).toVar(), metal = from.metalness
      const square = rough.mul(rough).toVar()
      // Close to exp(-6.6 y).
      const low = r.y.abs().mul(-0.825).add(1).max(0).toVar(), low2 = low.mul(low).toVar(), low4 = low2.mul(low2).toVar()
      const above = mix(now.zenith, now.horizon, mix(low4.mul(low4), 0.3, square)) as unknown as Vector
      const p = float(0.5).div(square.mul(square).max(0.0007)).min(700).toVar()
      const spot = float(0).toVar(), straightOn = r.dot(now.towards).toVar()
      If(straightOn.greaterThan(0).and(sun.y.greaterThan(0)).and(lit.greaterThan(0)), () => { spot.assign(pow(straightOn, p).mul(p.add(1).mul(0.5)).mul(lit)) })
      const glint = now.sun.mul(spot)
      const least = metal ? mix(vec3(0.04), shade, metal) : float(0.04), slant = across.clamp(0, 1).oneMinus().toVar(), slant2 = slant.mul(slant)
      const share = least.add((rough.oneMinus() as unknown as Vector).max(least as unknown as Vector).sub(least).mul(slant2.mul(slant2).mul(slant)))
      const mirrored = mix(light.rgb.mul(0.42), above.mul(light.a), open.mul(smoothstep(0.02, 0.45, r.y))).add(glint.mul(light.a)).mul(share)
      seen = seen.mul(1 - metal).add(mirrored) as unknown as Vector
    }
    return display(seen.add(now.haze.mul(tint.a)) as unknown as Vector) as never
  }
}

/** Rings where drops meet the water, from one look into a small texture that repeats: for every place the way from the
 * nearest drop, how far that is, and when it falls. */
let drops: T.DataTexture | undefined
function rings(place: T.Node<'vec2'>, time: Scalar) {
  const side = 128, metres = 1.9, reach = 0.24
  if (!drops) {
    const data = new Uint8Array(4 * side * side)
    let state = 9
    const random = () => (state = (state * 48271) % 2147483647) / 2147483647
    // One in each square of four by four, as ripples.ts has them.
    const centres = Array.from({ length: 16 }, (_, i) => [((i % 4) + 0.2 + 0.6 * random()) / 4, (Math.floor(i / 4) + 0.2 + 0.6 * random()) / 4, random()] as const)
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      let best = [0, 0, 9, 0] as const as readonly [number, number, number, number]
      for (const [cx, cy, when] of centres) {
        const dx = ((x + 0.5) / side - cx + 1.5) % 1 - 0.5, dy = ((y + 0.5) / side - cy + 1.5) % 1 - 0.5, d = Math.hypot(dx, dy)
        if (d < best[2]) best = [dx / d, dy / d, d, when]
      }
      data.set([127.5 + 127.5 * best[0], 127.5 + 127.5 * best[1], Math.min(255, (255 * best[2] * metres) / reach), 255 * best[3]].map(Math.round), 4 * (x + y * side))
    }
    drops = new T.DataTexture(data, side, side, T.RGBAFormat, T.UnsignedByteType)
    Object.assign(drops, { wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, minFilter: T.LinearFilter, magFilter: T.LinearFilter, needsUpdate: true })
  }
  const got = texture(drops, place.div(metres)).level(float(0)).toVar(), age = time.mul(1.28).add(got.w).fract()
  const distance = got.z.sub(age).mul(reach)
  const crest = smoothstep(-0.095, -0.026, distance).mul(smoothstep(0.006, 0.038, distance).oneMinus())
  const fade = smoothstep(0, 0.07, age).mul(smoothstep(0.15, 1, age).oneMinus())
  return got.xy.mul(2).sub(1).mul(distance.mul(122).sin().mul(crest).mul(fade).mul(0.118)) as unknown as T.Node<'vec2'>
}
