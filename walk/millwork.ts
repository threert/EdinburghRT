import * as T from 'three/webgpu'
import type { Practical } from './arcade.ts'
import { sashUV } from './drapery.ts'

// The authored elevations are in metres. u follows an anticlockwise footprint,
// z is height above survey datum and d increases towards the street.
type Corner = [u: number, z: number, d: number]
type UV = [number, number, number, number]
const tint = new T.Color()
export class Stonework {
  readonly p: number[] = []
  readonly rgb: number[] = []
  readonly uv: number[] = []
  readonly index: number[] = []
  readonly repeat: number
  constructor(repeat = 1) {
    this.repeat = repeat
  }
  mount(root: T.Group, name: string, material: T.MeshStandardMaterial | T.MeshStandardNodeMaterial) {
    if (!this.index.length) return
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    g.setIndex(this.index)
    g.computeVertexNormals()
    const m = new T.Mesh(g, material)
    m.castShadow = !material.transparent
    m.receiveShadow = true
    m.name = name
    root.add(m)
  }
}

export class Elevation {
  readonly x: number
  readonly y: number
  readonly dx: number
  readonly dy: number
  constructor(x: number, y: number, dx = 1, dy = 0) {
    this.x = x
    this.y = y
    this.dx = dx
    this.dy = dy
  }
  // Build adjoining faces at right angles, e.g. the return of a shop window.
  turn(u: number, d: number, sign = 1) {
    return new Elevation(
      this.x + u * this.dx + d * this.dy,
      this.y + u * this.dy - d * this.dx,
      sign * this.dy,
      -sign * this.dx,
    )
  }
  quad(batch: Stonework, colour: number, a: Corner, b: Corner, c: Corner, e: Corner, k = 1, rect?: UV | number) {
    const n = batch.p.length / 3
    const t = tint.setHex(colour).multiplyScalar(k)
    // Project the masonry in its local plane, preserving mortar courses
    // across piers and aprons on either side of an opening.
    const horizontal = Math.abs(b[0] - a[0]) >= Math.abs(b[2] - a[2])
    const upright = Math.abs(e[1] - a[1]) >= Math.max(Math.abs(e[0] - a[0]), Math.abs(e[2] - a[2]))
    let i = 0
    for (const [u, z, d] of [a, b, c, e]) {
      batch.p.push(this.x + this.dx * u + this.dy * d, this.y + this.dy * u - this.dx * d, z)
      batch.rgb.push(t.r, t.g, t.b)
      const right = i === 1 || i === 2,
        top = i >= 2
      if (typeof rect === 'number') sashUV(batch.uv, rect, right, top)
      else if (rect) batch.uv.push(rect[right ? 2 : 0], rect[top ? 3 : 1])
      else batch.uv.push((horizontal ? u : d) / batch.repeat, (upright ? z : horizontal ? d : u) / batch.repeat)
      i++
    }
    batch.index.push(n, n + 1, n + 2, n, n + 2, n + 3)
  }
  face(b: Stonework, c: number, l: number, r: number, z: number, h: number, d: number, k = 1, uv?: UV | number) {
    this.quad(b, c, [l, z, d], [r, z, d], [r, h, d], [l, h, d], k, uv)
  }
  block(
    b: Stonework,
    c: number,
    l: number,
    r: number,
    z: number,
    h: number,
    back: number,
    d: number,
    k = 1,
    closed = false,
  ) {
    const a: Corner = [l, z, d],
      e: Corner = [r, z, d],
      f: Corner = [r, h, d],
      g: Corner = [l, h, d]
    const A: Corner = [l, z, back],
      E: Corner = [r, z, back],
      F: Corner = [r, h, back],
      G: Corner = [l, h, back]
    this.quad(b, c, a, e, f, g, k)
    this.quad(b, c, e, E, F, f, k)
    this.quad(b, c, A, a, g, G, k)
    this.quad(b, c, g, f, F, G, k)
    this.quad(b, c, A, E, e, a, k)
    if (closed) this.quad(b, c, E, A, G, F, k)
  }
  // Flat strip following a sloping rake, clock hand or fanlight.
  strip(b: Stonework, c: number, a: number, z: number, e: number, t: number, w: number, d: number) {
    const s = (0.5 * w) / Math.hypot(t - z, e - a),
      x = (t - z) * s,
      y = (a - e) * s
    this.quad(b, c, [a + x, z + y, d], [e + x, t + y, d], [e - x, t - y, d], [a - x, z - y, d])
  }
  // Radius at each height. Closed mouldings can be turned in one pass.
  turnPost(
    batch: Stonework,
    colour: number,
    u: number,
    d: number,
    profile: [z: number, r: number][],
    sides = 8,
    k = 1,
  ) {
    for (let j = 0; j < sides; j++) {
      const a = ((j - 0.5) * 2 * Math.PI) / sides,
        b = ((j + 0.5) * 2 * Math.PI) / sides
      function vertex(i: number, angle: number): Corner {
        const [z, r] = profile[i]!
        return [u + r * Math.sin(angle), z, d + r * Math.cos(angle)]
      }
      for (let i = 1; i < profile.length; i++)
        this.quad(batch, colour, vertex(i - 1, a), vertex(i - 1, b), vertex(i, b), vertex(i, a), k, [
          (j / sides) * 2,
          profile[i - 1]![0] / batch.repeat,
          ((j + 1) / sides) * 2,
          profile[i]![0] / batch.repeat,
        ])
    }
  }
  // Intrados, facing blocks and outer reveal of an arch.
  arch(
    batch: Stonework,
    colour: number,
    u: number,
    z: number,
    r: number,
    w: number,
    back: number,
    d: number,
    n = 13,
    arc = Math.PI,
  ) {
    for (let i = 0; i < n; i++) {
      const a = (i * arc) / n,
        b = ((i + 1) * arc) / n
      const p = (t: number, radius: number, depth: number): Corner => [
        u + Math.cos(t) * radius,
        z + Math.sin(t) * radius,
        depth,
      ]
      const f = d + (i % 2 ? 0 : 0.009)
      const k = 1 + 0.094 * Math.sin(i * 23 + u)
      const uv: UV = [0, 0, w / batch.repeat, ((r + w) * arc) / n / batch.repeat]
      this.quad(batch, colour, p(a, r, f), p(a, r + w, f), p(b, r + w, f), p(b, r, f), k, uv)
      this.quad(batch, colour, p(a, r, back), p(a, r, f), p(b, r, f), p(b, r, back), k, uv)
      this.quad(batch, colour, p(a, r + w, f), p(a, r + w, back), p(b, r + w, back), p(b, r + w, f), k, uv)
    }
  }
}

export function furnishings() {
  return {
    wall: new Stonework(2.84),
    dress: new Stonework(1.74),
    slate: new Stonework(3.15),
    timber: new Stonework(),
    metal: new Stonework(),
    brass: new Stonework(),
    glass: new Stonework(),
    shade: new Stonework(),
    sign: new Stonework(),
    shop: new Stonework(),
    rooms: [new Stonework(), new Stonework(), new Stonework()],
    flags: new Stonework(3.11),
    road: new Stonework(3.56),
  }
}
export type StreetMaterials = ReturnType<typeof furnishings>
export type TextureSource = (name: string) => Promise<T.Texture>

export async function installFrontages(
  city: T.Group,
  signs: Practical[],
  map: TextureSource,
  fabric: T.Texture,
  m: StreetMaterials,
) {
  const common = { side: T.DoubleSide, vertexColors: true }
  const std = (opts: T.MeshStandardMaterialParameters) => new T.MeshStandardMaterial({ ...common, ...opts })
  async function stone(batch: Stonework, name: string, avg: number, roughness: number, depth: number) {
    const opts = { ...common, map: await map(name), normalMap: await map(name + '-n'), roughness }
    const mat = name === 'road' || name === 'flags' ? new T.MeshStandardNodeMaterial(opts) : std(opts)
    mat.color.setScalar(1 / avg)
    mat.normalScale.setScalar(depth)
    if (name === 'road' || name === 'flags') {
      mat.roughnessMap = await map(name + '-r')
      mat.userData.weatherSurface = true
    }
    batch.mount(city, 'High Street ' + name, mat)
  }
  await stone(m.wall, 'blocks', 0.414, 0.867, 0.52)
  await stone(m.dress, 'stone', 0.305, 0.804, 0.43)
  await stone(m.slate, 'roof', 0.425, 0.702, 0.39)
  await stone(m.flags, 'flags', 0.414, 0.76, 0.22)
  await stone(m.road, 'road', 0.417, 0.81, 0.25)
  m.timber.mount(city, 'Painted timber', std({ roughness: 0.58 }))
  m.metal.mount(city, 'Ironwork', std({ metalness: 0.638, roughness: 0.39 }))
  m.brass.mount(city, 'Brass', std({ metalness: 0.825, roughness: 0.304 }))
  const glass = std({ transparent: true, opacity: 0.15, metalness: 0.86, roughness: 0.114, depthWrite: false })
  m.glass.mount(city, 'Crown glass', glass)
  m.shade.mount(city, 'Curtains', std({ map: fabric, roughness: 0.831 }))
  const lamps = [0xffbd7b, 0xffdbad, 0xffa564]
  for (const [i, b] of m.rooms.entries()) {
    const material = std({
      map: fabric,
      emissive: lamps[i]!,
      emissiveMap: fabric,
      emissiveIntensity: 0,
      roughness: 0.798,
    })
    b.mount(city, 'Apartments ' + i, material)
    signs.push({ material, start: 0.103 + i * 0.176, intensity: [2.12, 1.53, 2.77][i]! })
  }
  const shop = std({ emissive: 0xffc27e, emissiveMap: fabric, map: fabric, emissiveIntensity: 0, roughness: 0.75 })
  m.shop.mount(city, 'Shop interiors', shop)
  signs.push({ material: shop, start: 0.025, intensity: 4.2 })
  if (m.sign.index.length)
    m.sign.mount(city, 'Enamel signs', std({ map: await map('fronts'), roughness: 0.48, metalness: 0.13 }))
}
