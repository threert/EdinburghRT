import * as T from 'three/webgpu'
import { bin, lamps, pavementSigns, phone } from './forecourt.ts'
import { Elevation, Stonework, type StreetMaterials } from './millwork.ts'
import { board, highStreet } from './tenements.ts'
import { sconces } from './close.ts'
import { lanternColour, lanternPower } from './lamps.ts'

const black = 0x232729,
  patina = 0x32433e,
  gold = 0xbd924b

function callBox(m: StreetMaterials) {
  const { x, y, half: r } = phone
  const red = 0x982120,
    bright = 0xbc2521,
    seal = 0x531919,
    z = highStreet(x) - 0.032
  const f = new Elevation(x, y)
  f.block(m.dress, 0x78716d, -0.545, 0.545, z - 0.417, z + 0.046, -0.545, 0.545, 1, true)
  f.block(m.timber, red, -r, r, z + 0.032, z + 0.208, -r, r, 1, true)
  f.block(m.timber, seal, -r, r, z + 2.124, z + 2.536, -r, r, 1, true)
  // Interior telephone, receiver and the instruction cards on the back.
  f.block(m.timber, 0x532722, -0.412, 0.412, z + 0.164, z + 2.17, -0.451, -0.387, 1, true)
  f.block(m.metal, black, -0.26, 0.26, z + 0.891, z + 1.515, -0.4, -0.192, 1, true)
  f.face(m.timber, 0xd4c4a7, -0.29, 0.24, z + 1.61, z + 1.989, -0.371)
  f.block(m.metal, black, -0.191, -0.119, z + 1.06, z + 1.397, -0.222, -0.108, 1, true)
  for (let j = 0; j < 4; j++) {
    const angle = (Math.PI * j) / 2
    const side = new Elevation(x, y, Math.cos(angle), Math.sin(angle))
    for (const d of [-1, 1]) {
      const u = d * (r - 0.058)
      side.block(m.timber, red, u - 0.064, u + 0.064, z + 0.191, z + 2.47, r - 0.12, r + 0.008, 1, true)
      side.face(m.timber, bright, u - 0.018, u + 0.018, z + 0.223, z + 2.14, r + 0.012)
    }
    side.face(m.glass, 0xe4eeff, -0.397, 0.397, z + 0.176, z + 2.132, r - 0.071)
    for (const u of [-0.298, 0.298])
      side.block(m.timber, bright, u - 0.018, u + 0.018, z + 0.204, z + 2.132, r - 0.086, r - 0.041)
    for (let k = 0; k <= 8; k++) {
      const h = z + 0.189 + 0.242 * k
      side.block(m.timber, bright, -0.396, 0.396, h, h + 0.034, r - 0.086, r - 0.027)
    }
    side.block(m.timber, bright, -r - 0.007, r + 0.007, z + 2.123, z + 2.37, r - 0.048, r + 0.027)
    side.face(m.sign, 0xffffff, -0.413, 0.413, z + 2.165, z + 2.328, r + 0.033, 1, board(15))
    side.block(m.timber, red, -r - 0.017, r + 0.017, z + 2.357, z + 2.413, r - 0.057, r + 0.067)
    for (let k = -5; k <= 5; k++) {
      const u = k * 0.09
      const v = 0.09 * (k + 1)
      const peak = (a: number) => z + 2.673 - 0.602 * a * a
      side.quad(
        m.timber,
        red,
        [u, z + 2.41, r + 0.009],
        [v, z + 2.41, r + 0.009],
        [v, peak(v), r + 0.009],
        [u, peak(u), r + 0.009],
      )
      side.quad(
        m.timber,
        bright,
        [u, peak(u), r + 0.009],
        [v, peak(v), r + 0.009],
        [v * 0.4, peak(v * 0.4) + 0.038, 0.213],
        [u * 0.4, peak(u * 0.4) + 0.038, 0.213],
      )
    }
    side.face(m.brass, gold, -0.104, 0.104, z + 2.474, z + 2.498, r + 0.017)
    for (const j of [-1, 0, 1]) {
      side.strip(m.brass, gold, 0.068 * j, z + 2.492, 0.101 * j, z + 2.564, 0.037, r + 0.018)
    }
  }
  f.block(m.timber, red, -0.212, 0.212, z + 2.645, z + 2.711, -0.212, 0.212)
  f.block(m.brass, gold, 0.324, 0.365, z + 0.878, z + 1.17, 0.435, 0.542)
}

// Give the survey's stepped plinth a continuous sandstone finish. Move
// whole faces into the masonry batch, including the bevels and back.
export function dressPlinth(city: T.Group, stone: Stonework) {
  const x = -47.237,
    y = 322.795
  for (const part of city.children) {
    if (
      !(part instanceof T.Mesh) ||
      part.geometry.index ||
      part.material.map ||
      part.material.roughness !== 0.6 ||
      part.material.metalness !== 0 ||
      !part.material.vertexColors
    )
      continue
    const g = part.geometry as T.BufferGeometry
    const p = g.getAttribute('position'),
      c = g.getAttribute('color')
    const mask = (i: number) =>
      Math.abs(p.getX(i) - x) < 1.11 && Math.abs(p.getY(i) - y) < 1.12 && p.getZ(i) > 85.3 && p.getZ(i) < 88.58
    const keep: number[] = []
    const face = new T.Triangle(),
      normal = new T.Vector3()
    for (let i = 0; i < p.count; i += 3) {
      if (!mask(i) || !mask(i + 1) || !mask(i + 2)) {
        keep.push(i, i + 1, i + 2)
        continue
      }
      face.a.fromBufferAttribute(p, i)
      face.b.fromBufferAttribute(p, i + 1)
      face.c.fromBufferAttribute(p, i + 2)
      face.getNormal(normal)
      const tread = Math.abs(normal.z) > 0.707
      const cross = !tread && Math.abs(normal.x) > Math.abs(normal.y)
      for (let j = i; j < i + 3; j++) {
        const u = p.getX(j) - x,
          v = p.getY(j) - y,
          z = p.getZ(j)
        stone.index.push(stone.p.length / 3)
        stone.p.push(p.getX(j), p.getY(j), z)
        const a = 0.999819 * u + 0.019 * v,
          b = 0.999819 * v - 0.019 * u
        stone.uv.push((cross ? b : a) / stone.repeat, (tread ? b : z) / stone.repeat)
        stone.rgb.push(c.getX(j), c.getY(j), c.getZ(j))
      }
    }
    if (keep.length !== p.count) g.setIndex(keep)
  }
}

function statue(m: StreetMaterials) {
  const side = new Elevation(-46.587, 322.807, -0.019, 0.999819)
  const front = new Elevation(-47.224, 322.114, 0.999819, 0.019)
  for (const f of [front, side]) {
    f.block(m.metal, 0x494237, -0.402, 0.402, 87.231, 87.857, -0.014, 0.057)
    f.block(m.metal, 0x2c2c29, -0.38, 0.38, 87.252, 87.836, 0.055, 0.068)
    f.arch(m.metal, patina, 0, 87.674, 0.014, 0.087, 0.062, 0.078, 18, Math.PI * 2)
    f.arch(m.brass, 0x806646, 0, 87.674, 0.094, 0.009, 0.079, 0.084, 18, Math.PI * 2)
    for (const k of [-1, 1])
      for (const z of [87.292, 87.796])
        f.face(m.brass, gold, k * 0.341 - 0.009, k * 0.341 + 0.009, z - 0.009, z + 0.009, 0.076)
    for (let j = 0; j < 4; j++) {
      const y = 87.514 - j * 0.055,
        w = [0.231, 0.139, 0.262, 0.171][j]!
      for (let x = -w; x <= w; x += 0.015)
        if (Math.cos(x * 84 + j) > -0.86) f.face(m.brass, 0x8f754d, x, x + 0.011, y, y + 0.017, 0.071)
    }
  }
}
function streetBoards(m: StreetMaterials) {
  for (const { x, y, angle, row } of pavementSigns) {
    const z = highStreet(x) - 0.025
    const f = new Elevation(x, y, Math.cos(angle), Math.sin(angle))
    for (const d of [-1, 1]) {
      const side = d > 0 ? f : new Elevation(x, y, -f.dx, -f.dy)
      for (const u of [-0.315, 0.315])
        side.turn(u, 0).strip(m.timber, 0x63422e, 0.306, z - 0.041, 0.014, z + 1.119, 0.068, 0.02)
      side.quad(
        m.timber,
        black,
        [-0.313, z + 0.191, 0.258],
        [0.313, z + 0.191, 0.258],
        [0.313, z + 1.059, 0.027],
        [-0.313, z + 1.059, 0.027],
      )
      side.quad(
        m.sign,
        0xffffff,
        [-0.295, z + 0.747, 0.128],
        [0.295, z + 0.747, 0.128],
        [0.295, z + 1.042, 0.041],
        [-0.295, z + 1.042, 0.041],
        1,
        board(row, true),
      )
      for (let i = 0; i < 5; i++) {
        const h = 0.317 + 0.073 * i,
          depth = 0.322 - 0.265 * h,
          w = 0.184 + 0.034 * Math.cos(i * 5.21)
        side.face(m.timber, 0xbbb49f, -w, w, z + h, z + h + 0.014, depth)
      }
    }
    f.block(m.brass, gold, -0.346, 0.346, z + 1.061, z + 1.092, -0.044, 0.044, 1, true)
  }
  const f = new Elevation(bin.x, bin.y),
    z = highStreet(bin.x)
  f.block(m.metal, black, -0.338, 0.338, z - 0.083, z + 0.898, -0.311, 0.311, 1, true)
  for (const y of [0.107, 0.683, 0.72, 0.887])
    f.block(m.brass, gold, -0.347, 0.347, z + y, z + y + 0.013, -0.319, 0.319, 1, true)
  f.block(m.metal, 0x151818, -0.281, 0.281, z + 0.894, z + 1.065, -0.254, 0.254, 1, true)
  f.block(m.metal, patina, -0.353, 0.353, z + 1.046, z + 1.121, -0.322, 0.322, 1, true)
}

export function streetFurniture(city: T.Group, m: StreetMaterials) {
  dressPlinth(city, m.dress)
  callBox(m)
  statue(m)
  streetBoards(m)
  for (const { x, y } of lamps) {
    const f = new Elevation(x, y),
      z = highStreet(x)
    f.turnPost(
      m.metal,
      black,
      0,
      0,
      [
        [z - 0.314, 0.202],
        [z + 0.18, 0.201],
        [z + 0.259, 0.164],
        [z + 0.819, 0.146],
        [z + 0.931, 0.209],
        [z + 1.02, 0.158],
        [z + 1.15, 0.104],
        [z + 3.587, 0.061],
        [z + 3.663, 0.098],
        [z + 3.746, 0.062],
        [z + 3.856, 0.184],
        [z + 3.915, 0.214],
      ],
      10,
    )
    f.turnPost(
      m.metal,
      patina,
      0,
      0,
      [
        [z + 4.479, 0.316],
        [z + 4.514, 0.334],
        [z + 4.583, 0.271],
        [z + 4.801, 0.064],
        [z + 4.85, 0.075],
        [z + 5.017, 0.011],
      ],
      6,
    )
    f.turnPost(
      m.brass,
      gold,
      0,
      0,
      [
        [z + 0.869, 0.186],
        [z + 0.898, 0.195],
      ],
      10,
    )
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3,
        g = new Elevation(x, y, Math.cos(a), Math.sin(a))
      g.quad(
        m.metal,
        black,
        [-0.011, z + 3.891, 0.17],
        [0.011, z + 3.891, 0.17],
        [0.014, z + 4.493, 0.284],
        [-0.014, z + 4.493, 0.284],
      )
    }
  }
}

// The glass shares the bulb's circuit. Opaque ironwork in the assembled
// lantern still casts a shadow. Keep the radiating envelope clear of the
// frame and model its finite range in metres.
export function lanterns(city: T.Group) {
  const warm = new Stonework(),
    cool = new Stonework()
  const bulbs = lamps.map(({ x, y, warm: amber }) => {
    const z = highStreet(x)
    const f = new Elevation(x, y)
    f.turnPost(
      amber ? warm : cool,
      0xfff6e0,
      0,
      0,
      [
        [z + 3.904, 0.156],
        [z + 4.462, 0.263],
      ],
      6,
    )
    const lamp = new T.PointLight(amber ? lanternColour.warm : lanternColour.cool, 0, 13.4, 2)
    lamp.position.set(x, y, z + 4.18)
    lamp.shadow.autoUpdate = false
    lamp.castShadow = true
    lamp.userData.radius = 0.111
    city.add(lamp)
    return lamp
  })
  const brackets = sconces.map(({ x, y, z }) => {
    new Elevation(x, y).turnPost(
      warm,
      0xfff6df,
      0,
      0,
      [
        [z - 0.215, 0.102],
        [z + 0.207, 0.186],
      ],
      6,
    )
    const bulb = new T.PointLight(lanternColour.warm, 0, 8.6, 2)
    bulb.position.set(x, y, z)
    bulb.shadow.autoUpdate = false
    bulb.castShadow = true
    bulb.userData.radius = 0.071
    city.add(bulb)
    return bulb
  })
  const diffusers = [warm, cool].map((mesh, i) => {
    const material = new T.MeshStandardMaterial({
      emissive: i ? lanternColour.cool : lanternColour.warm,
      emissiveIntensity: 0,
      color: 0x8a8474,
      roughness: 0.228,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
      side: T.DoubleSide,
    })
    mesh.mount(city, 'Lantern panes', material)
    return material
  })
  return (street: number) => {
    const on = lanternPower(street)
    for (const bulb of bulbs) bulb.intensity = on * 96
    for (const bulb of brackets) bulb.intensity = on * 38
    for (const mat of diffusers) mat.emissiveIntensity = on * 9.12
  }
}
