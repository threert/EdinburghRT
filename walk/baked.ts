// The walk for a GPU that cannot afford to build a picture up in layers. tools/bake.ts has worked out how the light
// gets around the street; here each surface adds it up for the hour, the clouds and the lamps, and is drawn once,
// tone mapped, onto the display itself, with its edges smoothed by the hardware. No pass covers the screen: on a phone
// those take longer than the street. Two maps for the sun: the street's is drawn again only when the sun or the player
// has moved, the other one has only what moves.
import * as T from 'three/webgpu'
import { BasicShadowFilter, If, Fn, cameraProjectionMatrix, cameraViewMatrix, float, instancedBufferAttribute, lightShadowMatrix, positionLocal, shadow, smoothstep, uv, vec4 } from 'three/tsl'
import { read } from './assets.ts'
import { FULL, FULL_AIR, HOURS, type LightScene } from './light.ts'
import type { Moment } from './relight.ts'
import { origin } from './scene.ts'
import { Baked, Stonework, conditions, film, grey, packer, plain, REACH, shared, type Damp, type Glow, type Map as Chart, type Pbr } from './surfaces.ts'

type Sky = { direction: T.Vector3; horizon: T.Color; forward: T.Color; falloff: number; exponent: number }

/** Layers: what the sun's two maps draw. */
const STREET = 1, MOVERS = 2
/** How far the player walks before the street's map is drawn again, in metres. */
const STRIDE = 6

/** The light at breast height anywhere on the ground (tools/bake.ts). */
async function air({ square, from: [x0, y0], size: [wide, high] }: LightScene['air']) {
  const data = new Uint8Array(await read('light-air.bin')), kinds = data.length / (2 * wide * high)
  // As baked: the sky's two colours, two circuits, the sun's shine at each hour.
  const full = [...FULL_AIR.slice(0, 4), ...FULL_AIR.slice(8)], out = new Float32Array(2 * kinds)
  const has = (cell: number) => !!(data[2 * kinds * cell] || data[2 * kinds * cell + 1] || data[2 * kinds * cell + kinds])
  // The nearest square with light, for places without: a car waits further down the street than anyone walks.
  const nearest = new Int32Array(wide * high).fill(-1), queue: number[] = []
  for (let cell = 0; cell < nearest.length; cell++) if (has(cell)) { nearest[cell] = cell; queue.push(cell) }
  for (let k = 0; k < queue.length; k++) {
    const cell = queue[k]!, a = cell % wide, b = Math.floor(cell / wide)
    for (const [i, j] of [[a - 1, b], [a + 1, b], [a, b - 1], [a, b + 1]] as const) {
      const next = i + j * wide
      if (i >= 0 && j >= 0 && i < wide && j < high && nearest[next]! < 0) { nearest[next] = nearest[cell]!; queue.push(next) }
    }
  }
  /** A place in the survey's metres. What is asked for lies next to a wall now and then: the squares that have light count. */
  return (x: number, y: number) => {
    const u = T.MathUtils.clamp((x - x0) / square - 0.5, 0, wide - 1), v = T.MathUtils.clamp((y - y0) / square - 0.5, 0, high - 1), i = Math.floor(u), j = Math.floor(v)
    let sum = 0
    out.fill(0)
    for (let k = 0; k < 4; k++) {
      const a = i + (k & 1), b = j + (k >> 1)
      if (a >= wide || b >= high || !has(a + b * wide)) continue
      const at = 2 * kinds * (a + b * wide), weight = (k & 1 ? u - i : 1 - u + i) * (k >> 1 ? v - j : 1 - v + j)
      sum += weight
      for (let c = 0; c < 2 * kinds; c++) out[c]! += weight * (data[at + c]! / 255) ** 2 * full[c % kinds]!
    }
    if (sum > 1e-3) for (let c = 0; c < 2 * kinds; c++) out[c]! /= sum
    else {
      const at = 2 * kinds * nearest[Math.round(u) + Math.round(v) * wide]!
      for (let c = 0; c < 2 * kinds; c++) out[c] = (data[at + c]! / 255) ** 2 * full[c % kinds]!
    }
    return out
  }
}
type Air = Awaited<ReturnType<typeof air>>

/** Light for the vertices of something small that stands in the street and was not baked: what the air there has. */
function lit(g: T.BufferGeometry, at: Air) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), light = new Uint8Array(12 * p.count)
  for (let i = 0; i < p.count; i++) {
    const [nx, ny, nz] = n ? [n.getX(i), n.getY(i), n.getZ(i)] : [0, 0, 1], got = at(p.getX(i) + 0.8 * nx, p.getY(i) + 0.8 * ny), up = 0.5 + 0.5 * nz
    const kinds = got.length / 2
    for (let c = 0; c < kinds; c++) {
      const k = c < 4 ? c : c + 4
      light[12 * i + k] = Math.round(255 * Math.sqrt(T.MathUtils.clamp((got[c]! * up + got[kinds + c]! * (1 - up)) / FULL[k]!, 0, 1)))
    }
  }
  const block = new T.InterleavedBuffer(light, 12)
  for (const [i, name] of ['light0', 'light1', 'light2'].entries()) g.setAttribute(name, new T.InterleavedBufferAttribute(block, 4, 4 * i, true))
}

export type Direct = Awaited<ReturnType<typeof direct>>
export async function direct(renderer: T.WebGPURenderer, scene: T.Scene, { city, lamps, movers, plan, damp }: {
  city: T.Group; lamps: T.PointLight[]
  /** Whoever and whatever walks and drives, and how large its shade on the ground is, in metres. */
  movers: { root: T.Object3D; long: number; wide: number; dark: number }[]
  plan: LightScene['air']
  damp: Damp | undefined
}) {
  const now = conditions(), at = await air(plan)
  // The materials do the last steps themselves.
  renderer.toneMapping = T.NoToneMapping
  renderer.outputColorSpace = T.LinearSRGBColorSpace
  renderer.shadowMap.enabled = true
  // The hardware blends four comparisons.
  renderer.shadowMap.type = T.PCFShadowMap

  const sun = scene.children.find((child): child is T.DirectionalLight => child instanceof T.DirectionalLight)!
  const sky = scene.userData.threeRTEnvironmentGradient as Sky
  sun.castShadow = false
  const map = (size: number, wide: number, layer: number) => {
    const light = new T.DirectionalLight(), { shadow: s } = light, half = wide / 2
    light.castShadow = true
    s.mapSize.setScalar(size)
    Object.assign(s.camera, { left: -half, right: half, top: half, bottom: -half, near: 0.5, far: 330 })
    s.camera.updateProjectionMatrix()
    s.camera.layers.set(layer)
    s.autoUpdate = false
    s.normalBias = 0.028
    s.bias = -0.0004
    ;(s as unknown as { filterNode: unknown }).filterNode = BasicShadowFilter
    return light
  }
  const street = map(2048, REACH, STREET), moving = map(1024, 32, MOVERS)
  const charts: Chart[] = [], maps = [street, moving].map((light) => {
    const node = shadow(light), { shadow: { mapSize: { x, y }, normalBias: lift, bias } } = light
    // Made here, not when three.js first needs it: Stonework reads it without this node.
    const depth = new T.DepthTexture(x, y), target = new T.RenderTarget(x, y, { depthTexture: depth })
    Object.assign(depth, { name: 'ShadowDepthTexture', compareFunction: T.LessEqualCompare, minFilter: T.LinearFilter, magFilter: T.LinearFilter })
    Object.assign(node, { setupRenderTarget: () => ({ shadowMap: target, depthTexture: depth }) })
    charts.push({ depth, matrix: lightShadowMatrix(light) as unknown as T.Node<'mat4'>, lift, bias })
    return node as unknown as T.Node<'float'>
  })
  const sunlight = () => Fn(() => {
    const lit = float(1).toVar()
    If(now.maps.greaterThan(0), () => {
      lit.assign(maps[0]!)
      If(now.maps.greaterThan(1), () => { lit.mulAssign(maps[1]!) })
    })
    return lit
  })() as unknown as T.Node<'float'>

  // Which mover something belongs to. What does not move with one is its own.
  const glows = new Map<T.Object3D, Glow & { still: boolean }>()
  for (const { root } of movers) glows.set(root, { up: new T.Color(), down: new T.Color(), open: 0.5, still: false })
  const owners = new WeakMap<T.Object3D, Glow>()
  const glow = (object: T.Object3D) => {
    let owner = owners.get(object)
    if (owner) return owner
    let o: T.Object3D | null = object
    while (o && !glows.has(o)) o = o.parent
    if (!o) glows.set((o = object), { up: new T.Color(), down: new T.Color(), open: 0.5, still: true })
    owners.set(object, (owner = glows.get(o)!))
    return owner
  }
  const twins = new Map<Pbr, T.Material>(), still = new T.Matrix4(), pack = packer(renderer), used = new Set<T.Texture>(), read = new Set<T.Texture>()
  scene.updateMatrixWorld()
  scene.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    const moves = movers.some(({ root }) => { for (let p: T.Object3D | null = o; p; p = p.parent) if (p === root) return true; return false })
    o.layers.enable(moves ? MOVERS : STREET)
    const g = o.geometry as T.BufferGeometry
    if (!moves && !(o instanceof T.InstancedMesh) && !g.getAttribute('light0') && still.copy(city.matrixWorld).equals(o.matrixWorld)) lit(g, at)
    const from = o.material as Pbr
    let twin = twins.get(from)
    if (!twin) {
      const own = [from.map, from.normalMap, from.roughnessMap].filter((t) => !!t)
      if (!moves && plain(from) && g.getAttribute('light0') && (from.map?.userData.shade || !from.map)) {
        twin = new Stonework(from, { detail: pack(from), damp: from.userData.weatherSurface ? damp : undefined, now, maps: charts })
        own.forEach((t) => read.add(t))
      } else {
        twin = new Baked(from, now, glow, sunlight)
        own.forEach((t) => used.add(t))
      }
      twins.set(from, twin)
    }
    o.material = twin
    o.receiveShadow = false
  })

  // What was packed is not needed any more.
  for (const t of read) if (!used.has(t)) t.dispose()

  // The sky last, where nothing stands in front of it.
  const dome = new T.Mesh(new T.SphereGeometry(1, 24, 12), new T.MeshBasicNodeMaterial({ side: T.BackSide, depthWrite: false, fog: false }))
  const cloud = scene.environment as T.DataTexture, bright = shared(1) as unknown as T.UniformNode<'float', number>
  dome.material.vertexNode = Fn(() => {
    const corner = cameraProjectionMatrix.mul(vec4(cameraViewMatrix.mul(vec4(positionLocal, 0)).xyz, 1))
    return vec4(corner.xy, corner.w.mul(0.999999), corner.w)
  })()
  const above = (scene.backgroundNode as T.Node<'vec3'>).mul(bright).toVar() as unknown as T.Node<'vec3'>
  dome.material.outputNode = vec4(film(above, above.dot(grey) as unknown as T.Node<'float'>, now), 1)
  dome.frustumCulled = false
  dome.renderOrder = 1
  scene.add(dome)
  const { data } = cloud.image as { data: Uint16Array }
  let mean = 0
  for (let i = 0; i < 4096; i++) mean += T.DataUtils.fromHalfFloat(data[4 * Math.floor((i / 4096) * (data.length / 8))]!) / 4096
  scene.background = scene.backgroundNode = scene.environment = null
  scene.environmentNode = null

  // Under a car, and where somebody stands, less of the sky arrives.
  const quad = new T.PlaneGeometry(2, 2), dark = new Float32Array(movers.map((m) => m.dark))
  const shade = new T.InstancedMesh(quad, new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, color: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }), movers.length)
  const edge = uv().mul(2).sub(1).abs(), soft = smoothstep(0.42, 1, edge.x).oneMinus().mul(smoothstep(0.3, 1, edge.y).oneMinus())
  // three.js draws the sun's maps for what reads them. This is always there, and does so in no pixel.
  shade.material.opacityNode = Fn(() => {
    const dim = soft.mul(instancedBufferAttribute(new T.InstancedBufferAttribute(dark, 1)) as unknown as T.Node<'float'>).toVar()
    If(now.maps.lessThan(0), () => { dim.mulAssign(maps[0]!.mul(maps[1]!)) })
    return dim
  })()
  shade.frustumCulled = false
  const place = new T.Matrix4(), size = new T.Matrix4()
  scene.add(shade)

  const position = new T.Vector3(), forward = new T.Vector3(), right = new T.Vector3(), up = new T.Vector3(), drawn = { towards: new T.Vector3(), centre: new T.Vector3(1e9) }
  const lift = new T.Color(), lamp = new T.Color(), part = new T.Color()
  let gain = 0, chosen = 0
  /** Where a map looks from: a place on the ground, on whole texels so that its shadows stay still. */
  function aim(light: T.DirectionalLight, x: number, y: number, z: number, towards = sky.direction) {
    const { camera, mapSize } = light.shadow, step = (camera.right - camera.left) / mapSize.x
    right.crossVectors(light.up, towards).normalize()
    up.crossVectors(towards, right)
    position.set(x, y, z)
    for (const axis of [right, up]) position.addScaledVector(axis, Math.round(position.dot(axis) / step) * step - position.dot(axis))
    light.target.position.copy(position)
    light.position.copy(position).addScaledVector(towards, 140)
    light.updateMatrixWorld()
    light.target.updateMatrixWorld()
    light.shadow.needsUpdate = true
  }
  const luminance = ({ r, g, b }: T.Color) => 0.2126 * r + 0.7152 * g + 0.0722 * b
  /** What the air has, in the light of this moment. */
  function add(to: T.Color, got: Float32Array, from: number) {
    to.copy(now.zenith.value).multiplyScalar(got[from]!)
    to.add(part.copy(now.horizon.value).multiplyScalar(got[from + 1]!))
    to.add(part.copy(now.arcade.value).multiplyScalar(got[from + 2]! / FULL[2]!)).add(part.copy(now.street.value).multiplyScalar(got[from + 3]! / FULL[3]!))
    const { x, y, z, w } = now.hours.value
    return to.add(part.copy(now.sun.value).multiplyScalar(got[from + 4]! * x + got[from + 5]! * y + got[from + 6]! * z + got[from + 7]! * w))
  }

  return {
    /** How the sun's shadows are drawn: both maps, only the street's, or none but those that were baked. */
    choose(level: number) { chosen = level; now.maps.value = [2, 2, 1, 0][level]!; drawn.centre.setScalar(1e9) },
    /** The lights whose maps are drawn in this frame, for levels() in light.ts. */
    get suns() { return { street: street.shadow.needsUpdate ? street : undefined, moving: moving.shadow.needsUpdate ? moving : undefined } },
    /** After the walk has moved everything, before its parts are chosen. */
    update(moment: Moment, camera: T.PerspectiveCamera, dt: number) {
      const strength = scene.environmentIntensity * mean
      now.zenith.value.copy(scene.userData.threeRTEnvironmentTint as T.Color).multiplyScalar(strength)
      now.horizon.value.copy(sky.horizon).multiplyScalar(strength)
      now.forward.value.copy(sky.forward).multiplyScalar(strength)
      bright.value = scene.environmentIntensity
      now.sun.value.copy(sun.color).multiplyScalar(sun.intensity / Math.PI)
      now.towards.value.copy(sky.direction)
      if (scene.fog instanceof T.FogExp2) { now.haze.value.copy(scene.fog.color); now.density.value = scene.fog.density }
      const weights = [0, 0, 0, 0], hour = T.MathUtils.clamp(moment.hour, HOURS[0], HOURS[3])
      const k = Math.min(2, HOURS.findLastIndex((h) => h <= hour)), t = (hour - HOURS[k]!) / (HOURS[k + 1]! - HOURS[k]!)
      weights[k] = 1 - t
      weights[k + 1] = t
      now.hours.value.fromArray(weights)
      // One lamp is switched by hand. The others are lit in turn; what they send around is that of all of them.
      const [first, ...others] = lamps
      now.arcade.value.copy(first!.color).multiplyScalar((first!.intensity / 49) * FULL[2]!)
      now.street.value.setScalar(0)
      for (const light of others) now.street.value.add(lamp.copy(light.color).multiplyScalar(light.intensity / 47 / others.length))
      now.street.value.multiplyScalar(FULL[3]!)

      camera.updateMatrixWorld()
      camera.getWorldDirection(forward)
      for (const [root, around] of glows) {
        const { up: above, down, still: stands } = around
        if (!root.visible) continue
        if (stands) root.updateWorldMatrix(true, false)
        const { x, z } = position.setFromMatrixPosition(root.matrixWorld), got = at(x + origin[0], origin[1] - z)
        add(above, got, 0)
        add(down, got, got.length / 2)
        around.open = got[0]! + got[1]!
      }
      for (const [i, { root, long, wide }] of movers.entries()) {
        root.updateWorldMatrix(true, false)
        shade.setMatrixAt(i, root.visible ? place.multiplyMatrices(root.matrixWorld, size.makeScale(long, wide, 1).setPosition(0, 0, 0.012)) : size.makeScale(0, 0, 0))
      }
      shade.instanceMatrix.needsUpdate = true

      // The street's map lies ahead of the camera, and stays until that has moved some way, or the sun has.
      const { x, y, z } = camera.position, flat = Math.hypot(forward.x, forward.z) || 1, ahead = REACH * 0.3
      const cx = x + (forward.x / flat) * ahead, cz = z + (forward.z / flat) * ahead
      if (chosen < 3 && sun.intensity > 0.01) {
        if (Math.hypot(cx - drawn.centre.x, cz - drawn.centre.z) > STRIDE || drawn.towards.dot(sky.direction) < 0.999996) {
          drawn.centre.set(cx, y, cz)
          drawn.towards.copy(sky.direction)
          aim(street, cx, y - 1.5, cz)
          now.centre.value.copy(street.target.position)
        }
        if (chosen < 2) {
          aim(moving, x + (forward.x / flat) * 12, y - 1.5, z + (forward.z / flat) * 12, drawn.towards)
          // Both look the same way: from a place in one follows that in the other.
          const { camera: { left, right: end, near, far } } = moving.shadow, ratio = REACH / (end - left)
          position.subVectors(street.target.position, moving.target.position)
          now.beside.value.set(
            position.dot(right) / (end - left) + 0.5 - ratio / 2, 0.5 - ratio / 2 - position.dot(up) / (end - left), -position.dot(drawn.towards) / (far - near), ratio,
          )
        }
      }

      // The light of a picture from here, on average, and how far an eye opens for it. Nothing is read back from the
      // GPU: what is ahead is known.
      let sum = 0
      const above = luminance(now.zenith.value) * 0.55 + luminance(now.horizon.value) * 0.45, high = Math.max(0, sky.direction.y)
      // Where the sun reaches the ground is not known here. Against it, what is wet blinds.
      const against = Math.max(0, forward.x * sky.direction.x + forward.z * sky.direction.z) / flat, lit = 0.05 + 0.7 * moment.wet * against * against
      for (const far of [2, 5, 10, 18, 30]) {
        const got = at(x + (forward.x / flat) * far + origin[0], origin[1] - z - (forward.z / flat) * far)
        const ground = luminance(add(lift, got, 0)) + luminance(now.sun.value) * high * got[0]! * lit, wall = luminance(add(lift, got, got.length / 2)) + ground * 0.35
        sum += Math.log2(Math.max(1 / 1024, ground * 0.16)) * 0.5 + Math.log2(Math.max(1 / 1024, wall * 0.12)) * 0.5
      }
      const middle = 2 ** (sum / 5 * 0.8 + Math.log2(above) * 0.2)
      const wanted = T.MathUtils.clamp(0.103 / middle, 0.75, 3.16)
      gain = gain ? gain * (wanted / gain) ** (1 - 2 ** (-dt / (wanted > gain ? 0.42 : 0.16))) : wanted
      now.exposure.value = 1.065 * gain
      now.level.value = gain / 0.103
    },
    /** A cut: the eye starts anew. */
    reset() { gain = 0 },
    get gain() { return gain },
    exposure: now.exposure as T.Node<'float'>,
  }
}
