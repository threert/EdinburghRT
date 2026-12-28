import * as T from 'three/webgpu'
import type { MeshGroup, RGB } from '../viewer/assets.ts'
import { read } from './assets.ts'
import { unite } from '@threert/three/still'

// The street for a device without room for the survey (tools/light-scene.ts): cells of 14 m that a camera can leave
// out, each with up to four levels of detail over the same vertices and the error of each in metres.
export const street = {
  light: false,
  /** One draw for each cell, where a renderer that traces rays wants meshes. Else one three.js object per material:
   * a phone spends more time on 800 objects than on what they draw. */
  meshes: false,
  /** With the light that was worked out for every vertex (baked.ts), in the attributes light0 to light2. */
  baked: false,
  /** From the prepared scene, for a renderer that traces rays (still.ts): what is known ahead is not looked for again. */
  known: false,
}

/** tools/bake.ts: the hours at which the sun's light was worked out, */
export const HOURS = [9.5, 13, 15.4, 17.3] as const
/** the most light of each kind that a byte can stand for: the sky's two colours, two circuits of lamps, the sun at each
 * hour and its shine from other surfaces, */
export const FULL = [1, 1, 16, 16, ...HOURS.map(() => 1), ...HOURS.map(() => 0.5)]
/** and the side of a square of air, in metres. */
export const AIR = 1
/** What the light in the air was written with, whatever a street brings of its own (still.ts). */
export const FULL_AIR = [...FULL]

type Header = [tag: string, roughness: number, metalness: number, emission: number, tint?: RGB]
type Block = [vertices: number, position: number, normal: number, color: number, uv: number, bytes: 2 | 4, index: number, indices: number, light?: number]
/** Its levels of detail: where the indices of each start, how many they are, and what it is off by. */
type Piece = [vertex: number, vertices: number, starts: number[], counts: number[], errors: number[], sphere: [number, number, number, number]]
export type LightScene = {
  glass: MeshGroup[]
  street: [header: Header, block: Block, pieces: Piece[]][]
  /** What the walk builds itself: the place offline, the name and the corners by which it is found again. */
  built: [place: number, name: string, corners: number, block: Block, pieces: Piece[]][]
  car: { names: string[]; block: Block; pieces: Piece[] }
  /** The models of whoever walks, by their files: coarser triangles, which vertex of the model each corner of theirs is,
   * and which way it looks. */
  people: Record<string, { bytes: 2 | 4; index: number; indices: number; corners: number; normals: number; piece: Piece }>
  /** tools/sight.ts: squares of the ground, from a corner in the survey's metres. */
  sight: { square: number; from: [number, number]; size: [number, number]; parts: number; smallest: number }
  /** tools/bake.ts: the light at breast height, over the same ground. */
  air: { square: number; from: [number, number]; size: [number, number] }
}
/** A run of indices: where it starts and how many. */
type Run = readonly [start: number, count: number]
const nothing: Run = [0, 0]
type Part = { id: number; piece: Piece; centre: T.Vector3; radius: number; view: Run; sun: Run; runs?: Run[]; world?: T.Vector3 }

function arrays(data: ArrayBuffer, [count, p, n, c, u, bytes, at, indices, light]: Block) {
  return {
    ...(light !== undefined && street.baked && { light: new T.InterleavedBuffer(new Uint8Array(data, light, 12 * count), 12) }),
    position: new T.BufferAttribute(new Float32Array(data, p, 3 * count), 3),
    normal: new T.BufferAttribute(new Int8Array(data, n, 4 * count), 4, true),
    color: new T.BufferAttribute(new Uint16Array(data, c, 4 * count), 4, true),
    uv: new T.BufferAttribute(new Float32Array(data, u, 2 * count), 2),
    index: bytes === 4 ? new Uint32Array(data, at, indices) : new Uint16Array(data, at, indices),
  }
}
type Arrays = ReturnType<typeof arrays>
const keys = ['position', 'normal', 'color', 'uv'] as const

/** One piece as a geometry of its own, and the piece in that. */
function alone(all: Arrays, [from, count, starts, counts, errors, sphere]: Piece) {
  const g = new T.BufferGeometry()
  for (const key of keys) {
    const { array, itemSize, normalized } = all[key]
    g.setAttribute(key, new T.BufferAttribute((array as Float32Array).subarray(from * itemSize, (from + count) * itemSize), itemSize, normalized))
  }
  let total = 0
  const own: Piece = [0, count, counts.map((n) => (total += n) - n), counts, errors, sphere], index = new (all.index.constructor as Uint32ArrayConstructor)(total)
  counts.forEach((n, k) => index.set(all.index.subarray(starts[k]!, starts[k]! + n).map((v) => v - from), own[2][k]!))
  g.setIndex(new T.BufferAttribute(index, 1))
  g.setDrawRange(0, counts[0]!)
  bound(g, sphere)
  return { g, own }
}
function bound(g: T.BufferGeometry, [x, y, z, radius]: Piece[5]) {
  g.boundingSphere = new T.Sphere(new T.Vector3(x, y, z), radius)
  g.boundingBox = new T.Box3().setFromCenterAndSize(g.boundingSphere.center, new T.Vector3().setScalar(2 * radius))
}
const part = (piece: Piece, id = -1): Part =>
  ({ id, piece, centre: new T.Vector3(...(piece[5].slice(0, 3) as [number, number, number])), radius: piece[5][3], view: nothing, sun: nothing })

/** Indices that are drawn along rather than left out: what lies in one run takes the renderer one draw. */
const GAP = 1200

/** All cells of one material: one mesh whose draws levels() chooses. three.js calls these indirect draws and gives
 * each of them five numbers; a BatchedMesh would also look up a matrix for every vertex of a street that stands still. */
class Cells extends T.Mesh {
  readonly parts: Part[]
  private readonly calls: T.IndirectStorageBufferAttribute
  private readonly lists = { view: [] as number[], sun: [] as number[] }
  private readonly triangles = { view: 0, sun: 0 }
  constructor(all: Arrays, material: T.Material, parts: Part[]) {
    const g = new T.BufferGeometry()
    for (const key of keys) g.setAttribute(key, all[key])
    if (all.light) for (let i = 0; i < 3; i++) g.setAttribute('light' + i, new T.InterleavedBufferAttribute(all.light, 4, 4 * i, true))
    // A copy: the block goes back to the system once its vertices are on the GPU (memory.ts).
    g.setIndex(new T.BufferAttribute(all.index.slice(), 1))
    const box = new T.Box3()
    for (const { centre, radius } of parts) box.union(new T.Box3().setFromCenterAndSize(centre, new T.Vector3().setScalar(2 * radius)))
    const { x, y, z } = box.getCenter(new T.Vector3())
    bound(g, [x, y, z, box.getSize(new T.Vector3()).length() / 2])
    super(g, material)
    this.parts = parts
    // The camera's draws, then the sun's: indices, instances, first index, two that stay zero.
    this.calls = new T.IndirectStorageBufferAttribute(new Uint32Array(2 * parts.length * 5), 5)
    // The renderer has nothing to leave out: levels() did.
    this.frustumCulled = false
  }
  chosen() {
    const { parts, calls, lists, triangles } = this, data = calls.array as Uint32Array
    let changed = false
    for (const who of ['view', 'sun'] as const) {
      const list = lists[who], runs = parts.map((part) => part[who]).filter(([, count]) => count).sort(([a], [b]) => a - b)
      list.length = triangles[who] = 0
      for (let i = 0; i < runs.length; ) {
        const start = runs[i]![0]
        let end = start
        // A few triangles too many between two of them cost less than a draw.
        while (i < runs.length && runs[i]![0] - end <= GAP) { end = runs[i]![0] + runs[i]![1]; i++ }
        const at = 5 * (who === 'view' ? list.length : parts.length + list.length)
        if (data[at] !== end - start || data[at + 2] !== start) {
          data[at] = end - start
          data[at + 1] = 1
          data[at + 2] = start
          changed = true
        }
        list.push(4 * at)
        triangles[who] += (end - start) / 3
      }
    }
    if (changed) calls.needsUpdate = true
  }
  /** three.js asks for each camera, the sun's too. It cannot count what an indirect draw draws. */
  override onBeforeRender(renderer: { info: { render: { triangles: number } } }, _: unknown, camera: T.Camera) {
    const who = camera instanceof T.OrthographicCamera ? 'sun' : 'view'
    this.geometry.setIndirect(this.calls, this.lists[who])
    renderer.info.render.triangles += this.triangles[who]
  }
  override raycast() {}
}

export async function lightCells(city: T.Group, plan: LightScene, material: (header: Header) => Promise<T.Material>) {
  const data = await read('light.bin')
  const statics: T.BufferGeometry[] = [], draws: Draw[] = []
  // The parts in the order of the file, as tools/sight.ts numbers them.
  let count = 0
  const numbered = (piece: Piece) => part(piece, count++)
  function put(mesh: Cells) {
    draws.push({ mesh, parts: mesh.parts })
    mesh.matrixAutoUpdate = false
    city.add(mesh)
    statics.push(mesh.geometry)
  }
  for (const [header, block, pieces] of plan.street) {
    const all = arrays(data, block), surface = await material(header)
    if (!street.meshes) {
      const mesh = new Cells(all, surface, pieces.map(numbered))
      mesh.castShadow = mesh.receiveShadow = true
      put(mesh)
    } else for (const piece of pieces) {
      const { g, own: here } = alone(all, piece), mesh = new T.Mesh(g, surface), own = numbered(here)
      draws.push({ mesh, parts: [own] })
      ranged(mesh, own)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.matrixAutoUpdate = false
      city.add(mesh)
      statics.push(mesh.geometry)
    }
  }
  /** Once the shops, the tenements and the setts stand: the same for them. */
  function built() {
    if (street.meshes) return
    count = plan.street.reduce((sum, [, , pieces]) => sum + pieces.length, 0)
    const meshes = new Set(city.children.filter((o): o is T.Mesh => o instanceof T.Mesh && !(o instanceof Cells)))
    for (const [, name, corners, block, pieces] of plan.built) {
      const old = [...meshes].find(({ name: called, geometry: g }) => called === name && (g.index ?? g.getAttribute('position')).count === corners)
      if (!old) throw new Error(`light.json is not of this walk (${name}, ${corners}). Run npm run walk:light`)
      meshes.delete(old)
      const mesh = new Cells(arrays(data, block), old.material as T.Material, pieces.map(numbered))
      for (const key of keys) if (!old.geometry.getAttribute(key)) mesh.geometry.deleteAttribute(key)
      Object.assign(mesh, { name, castShadow: old.castShadow, receiveShadow: old.receiveShadow, renderOrder: old.renderOrder })
      old.removeFromParent()
      put(mesh)
    }
  }
  return { statics, draws, built, seen: await sight(plan.sight) }
}

/** Which parts a camera near a place can see, and which throw a shadow on those: not those smaller than so many radians.
 * Undefined where no camera was expected: then everything counts. */
async function sight({ square, from: [x0, y0], size: [wide, high], parts, smallest }: LightScene['sight']) {
  const data = await read('light-sight.bin'), table = new Uint16Array(data, 0, wide * high)
  const codes = new Uint8Array(data, table.byteLength), views = new Uint8Array(parts), shades = new Uint8Array(parts)
  let known = '', any = false
  return (x: number, y: number, radians: number) => {
    // The square the camera is in and the nearest three, so that what comes into sight is there before.
    const u = (x - x0) / square - 0.5, v = (y - y0) / square - 0.5, i = Math.floor(u), j = Math.floor(v)
    if (known !== (known = `${i},${j}`)) {
      views.fill(0)
      shades.fill(0)
      any = false
      for (const [a, b] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]] as const) {
        const row = a >= 0 && b >= 0 && a < wide && b < high ? table[a + b * wide]! : 0
        // The camera's own square has to be there. A wall stands in the others.
        if (!row && a === Math.round(u) && b === Math.round(v)) { any = false; break }
        if (!row) continue
        any = true
        for (let k = 0, at = (row - 1) * parts; k < parts; k++) {
          const code = codes[at + k]!
          views[k] = Math.max(views[k]!, code & 15)
          shades[k] = Math.max(shades[k]!, code >> 4)
        }
      }
    }
    if (!any) return
    const least = Math.max(1, 1 + 2 * Math.log2(radians / smallest))
    // A level of detail may be off by as much as what goes here is large. A shadow may be twice as large.
    return { sees: (id: number) => id < 0 || views[id]! >= least + 1, shades: (id: number) => id < 0 || shades[id]! >= least + 2 }
  }
}

/** Puts the cars' levels of detail in the place of the model's triangles. */
export async function lightCar(cars: T.Object3D[], { names, block, pieces }: LightScene['car']) {
  const all = arrays(await read('light-car.bin'), block), draws: Draw[] = []
  for (const car of cars) {
    const found = new Map<string, T.Mesh>()
    car.traverse((o) => { if (o instanceof T.Mesh) found.set(o.name, o) })
    for (const [i, name] of names.entries()) {
      const mesh = found.get(name)
      if (!mesh) continue // The other car's registration.
      const { g, own: here } = alone(all, pieces[i]!), own = part(here), had = mesh.geometry as T.BufferGeometry
      for (const key of keys) if (!had.getAttribute(key)) g.deleteAttribute(key)
      mesh.geometry = g
      ranged(mesh, own)
      draws.push({ mesh, parts: [own], moves: true })
    }
  }
  if (!street.known) return draws
  // The camera, the depth before it and the rays each take a car's body for one object, and a wheel for another.
  const of = new Map(draws.map((draw) => [draw.mesh, draw]))
  const levels = (mesh: T.Mesh) => { const [, , starts, counts, errors] = of.get(mesh)!.parts[0]!.piece; return starts.map((start, k) => ({ start, count: counts[k]!, error: errors[k]! })) }
  for (const { mesh, levels: all, from, update } of unite(of.keys(), levels, { shining: true, together: true })) {
    for (const old of from) of.delete(old)
    const g = mesh.geometry, { center: { x, y, z }, radius } = g.boundingSphere!
    of.set(mesh, { mesh, moves: true, ...(update && { update }), parts: [part([0, g.getAttribute('position').count, all.map((l) => l.start), all.map((l) => l.count), all.map((l) => l.error), [x, y, z, radius]])] })
  }
  return [...of.values()]
}

/** The same for whoever walks. Several share a model: vertices and triangles stay shared, what is drawn of them not. */
export async function lightPeople(city: T.Object3D, people: LightScene['people']) {
  const data = await read('light-people.bin'), draws: Draw[] = [], shared = new Map<string, T.BufferGeometry>()
  city.traverse((mesh) => {
    const model = people[mesh.userData.model as string]
    if (!(mesh instanceof T.SkinnedMesh) || !model) return
    const own = part(model.piece), g = new T.BufferGeometry()
    let all = shared.get(mesh.userData.model)
    if (!all) shared.set(mesh.userData.model, (all = cornersOf(mesh.geometry as T.BufferGeometry, data, model)))
    for (const [name, attribute] of Object.entries(all.attributes)) g.setAttribute(name, attribute)
    g.setIndex(all.index)
    g.setDrawRange(0, model.piece[3][0]!)
    bound(g, model.piece[5])
    mesh.geometry = g
    ranged(mesh, own)
    draws.push({ mesh, parts: [own], moves: true })
  })
  // A driver keeps still in the seat, and one without bones is not posed anew in every picture.
  if (street.known) for (const draw of draws) if (draw.mesh.userData.seated) draw.mesh = stiff(draw.mesh as T.SkinnedMesh)
  return draws
}

/** A mesh in the pose that this one has now, in its place. The bones go. */
function stiff(mesh: T.SkinnedMesh) {
  mesh.updateWorldMatrix(true, true)
  mesh.skeleton.bones[0]!.updateWorldMatrix(true, true)
  mesh.updateMatrixWorld(true)
  const g = mesh.geometry.clone(), from = mesh.geometry.getAttribute('position'), n = mesh.geometry.getAttribute('normal')
  const position = new Float32Array(3 * from.count), normal = new Float32Array(3 * from.count), a = new T.Vector3(), b = new T.Vector3()
  for (let i = 0; i < from.count; i++) {
    mesh.applyBoneTransform(i, a.fromBufferAttribute(from, i)).toArray(position, 3 * i)
    // Weights and bones only turn it: a step along the normal shows where that goes.
    b.fromBufferAttribute(n, i).normalize().multiplyScalar(1e-2).add(new T.Vector3().fromBufferAttribute(from, i))
    mesh.applyBoneTransform(i, b).sub(a).normalize().toArray(normal, 3 * i)
  }
  g.setAttribute('position', new T.BufferAttribute(position, 3)).setAttribute('normal', new T.BufferAttribute(normal, 3))
  g.deleteAttribute('skinIndex').deleteAttribute('skinWeight')
  const to = new T.Mesh(g, mesh.material), { name, castShadow, receiveShadow, frustumCulled, renderOrder, position: at, quaternion, scale, parent, userData } = mesh
  Object.assign(to, { name, castShadow, receiveShadow, frustumCulled, renderOrder, userData })
  to.position.copy(at); to.quaternion.copy(quaternion); to.scale.copy(scale)
  mesh.skeleton.bones.filter((o) => !(o.parent as Partial<T.Bone>)?.isBone).forEach((o) => o.removeFromParent())
  mesh.removeFromParent()
  parent!.add(to)
  return to
}

/** The vertices of the levels: everything that a model has at each, but for the normal. */
function cornersOf(model: T.BufferGeometry, data: ArrayBuffer, { bytes, index, indices, corners, normals, piece }: LightScene['people'][string]) {
  const g = new T.BufferGeometry(), count = piece[1], from = new Uint32Array(data, corners, count)
  for (const [name, attribute] of Object.entries(model.attributes)) {
    if (name === 'normal') continue
    const { itemSize: wide, normalized } = attribute, inside = attribute instanceof T.InterleavedBufferAttribute
    const [array, step, first] = inside ? [attribute.data.array, attribute.data.stride, attribute.offset] : [attribute.array, wide, 0]
    const to = new (array.constructor as new (size: number) => T.TypedArray)(wide * count)
    for (let i = 0; i < count; i++) for (let k = 0; k < wide; k++) to[wide * i + k] = array[step * from[i]! + first + k]!
    g.setAttribute(name, new T.BufferAttribute(to, wide, normalized))
  }
  g.setAttribute('normal', new T.BufferAttribute(new Int16Array(data, normals, 4 * count), 4, true))
  g.setIndex(new T.BufferAttribute(bytes === 4 ? new Uint32Array(data, index, indices) : new Uint16Array(data, index, indices), 1))
  return g
}

function ranged(mesh: T.Mesh, own: Part) {
  // Without a map of the sun there is one range, and levels() sets it. A callback could change anything in what is drawn, so
  // the renderer would trace every lamp for it.
  if (street.known) return
  mesh.onBeforeRender = (_, __, camera) => {
    const [start, count] = camera instanceof T.OrthographicCamera ? own.sun : own.view
    mesh.geometry.setDrawRange(start, count)
  }
}

/** `update`: before each picture, of a mesh with lamps in it that are switched. */
export type Draw = { mesh: T.Mesh; parts: Part[]; moves?: boolean; update?: () => void }

/** Chooses what of each part is drawn: the coarsest level whose error stays below so many pixels, a coarser one for
 * the sun's map. Parts out of the camera's sight, behind others, or smaller than a few pixels, go. Rays find what the
 * camera does not see: for them (`traced`) everything stays. */
export function levels(draws: Draw[], sight: (at: T.Vector3, radians: number) => ReturnType<Awaited<ReturnType<typeof lightCells>>['seen']>) {
  const matrix = new T.Matrix4(), frustum = new T.Frustum(), eye = new T.Vector3(), moved = new T.Vector3(), sphere = new T.Sphere()
  const choose = (part: Part, error: number): Run => {
    const [, , starts, counts, errors] = part.piece, runs = (part.runs ??= starts.map((start, k) => [start, counts[k]!]))
    let k = 0
    while (k + 1 < errors.length && errors[k + 1]! <= error) k++
    return runs[k]!
  }
  const single = street.known
  return (camera: T.PerspectiveCamera, height: number, pixels: number, traced: boolean, sun?: T.DirectionalLight, moving = sun) => {
    const focal = height / (2 * Math.tan((camera.fov * Math.PI) / 360))
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth)
    eye.setFromMatrixPosition(camera.matrixWorld)
    // How far the sun's map reaches, if it is drawn in this frame. What moves can have one of its own.
    const [street, movers] = [sun, moving].map((light) => {
      const map = light?.castShadow && (light.shadow.autoUpdate || light.shadow.needsUpdate) ? light.shadow.camera : undefined
      return map && map.far > 1 ? map.right * Math.SQRT2 : 0
    }) as [number, number]
    // More than this and walls open: the parts behind a window are small, and are seen.
    const sliver = Math.min(pixels, 4)
    const seen = traced ? undefined : sight(eye, sliver / focal)
    for (const { mesh, parts, moves, update } of draws) {
      update?.()
      if (moves || !parts[0]?.world) mesh.updateWorldMatrix(true, false)
      const reach = moves ? movers : street
      let any = false, changed = false
      for (const part of parts) {
        const { id, centre, radius } = part, sees = !seen || seen.sees(id), shades = reach > 0 && (!seen || seen.shades(id))
        let view = nothing, cast = nothing
        if (sees || shades) {
          // The street stands still.
          const at = moves ? moved.copy(centre).applyMatrix4(mesh.matrixWorld) : (part.world ??= centre.clone().applyMatrix4(mesh.matrixWorld)), away = eye.distanceTo(at)
          if ((traced && !single) || (radius * focal) / Math.max(0.5, away - radius) > 2.5 * sliver) {
            // Measured from halfway to its middle: the camera stands inside the part it walks on.
            // A car's coat mirrors the street, and a face is known: an error shows there long before the same in a wall.
            const error = ((moves ? Math.min(pixels, 1.5) : pixels) * Math.max(1.5, away - radius / 2)) / focal
            // Someone who leans or reaches out leaves the sphere around the model at rest.
            sphere.set(at, moves ? radius * 1.5 : radius)
            if (sees && (traced || frustum.intersectsSphere(sphere))) view = choose(part, error)
            // The map lies around the camera. What stands beyond its edge casts nothing into it, unless it is much higher.
            if (shades && Math.hypot(at.x - eye.x, at.z - eye.z) < 2 * reach + radius) cast = choose(part, Math.max(error * 3, moves ? 0.03 : 0.15))
          }
        }
        changed ||= part.view !== view || part.sun !== cast
        part.view = view
        part.sun = cast
        any ||= view[1] > 0 || cast[1] > 0
      }
      mesh.visible = any
      if (single && any) mesh.geometry.setDrawRange(...parts[0]!.view)
      if (changed && any && mesh instanceof Cells) mesh.chosen()
    }
  }
}
