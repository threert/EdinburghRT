import * as T from 'three/webgpu'
import { Elevation, type StreetMaterials } from './millwork.ts'
import { highStreet } from './tenements.ts'

const wall = 0x806f59,
  coping = 0xbda98c,
  slate = 0x454239,
  gilt = 0xd0a357
const iron = 0x232328

// Stages of the steeple from the NT27SE surface model. The automatic
// percentile roof fit suppresses thin pinnacles and most of the spire.
const centerX = -190.2,
  centerY = 331.9
export const crest = 128.9
export const clockHeight = 101.1
const here = new Elevation(centerX, centerY)
function spire(m: StreetMaterials) {
  here.turnPost(
    m.dress,
    wall,
    0,
    0,
    [
      [109.22, 3.163],
      [110.1, 3.231],
      [110.35, 3.374],
      [110.57, 3.296],
      [110.68, 2.982],
      [112.21, 2.73],
      [112.33, 2.838],
      [112.54, 2.731],
    ],
    8,
  )
  here.turnPost(
    m.slate,
    slate,
    0,
    0,
    [
      [112.49, 2.732],
      [119.65, 1.615],
      [125.38, 0.576],
      [127.73, 0.166],
      [crest, 0.091],
    ],
    8,
  )
  for (let i = 0; i < 8; i++) {
    const angle = ((i + 0.5) * Math.PI) / 4,
      x = Math.sin(angle),
      y = Math.cos(angle)
    const rib = new Elevation(centerX, centerY, -y, -x)
    for (const [z, t, a, b] of [
      [112.42, 119.65, 2.763, 1.649],
      [119.65, 125.38, 1.649, 0.613],
      [125.38, 127.78, 0.613, 0.194],
    ] as const) {
      rib.quad(m.dress, coping, [-0.064, z, -a], [0.064, z, -a], [0.044, t, -b], [-0.044, t, -b])
    }
  }
  here.turnPost(
    m.brass,
    gilt,
    0,
    0,
    [
      [127.67, 0.129],
      [128.12, 0.133],
      [128.286, 0.388],
      [128.56, 0.347],
      [128.825, 0.11],
      [130.723, 0.049],
    ],
    10,
  )
  here.strip(m.brass, gilt, -0.82, 130.128, 0.821, 130.128, 0.125, 0)
}

function belfry(m: StreetMaterials) {
  // Each elevation has two dark lancets and a raised dial ring.
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2,
      f = new Elevation(centerX, centerY, Math.cos(a), Math.sin(a))
    f.face(m.wall, wall, -3.213, 3.213, 77.2, 97.993, 3.213)
    f.face(m.wall, wall, -2.858, 2.858, 97.24, 109.454, 2.858)
    for (const u of [-2.56, 2.56]) {
      f.block(m.dress, 0x9a8669, u - 0.41, u + 0.41, 79.15, 97.337, 2.813, 3.596)
      f.block(m.dress, 0xab9472, u - 0.291, u + 0.291, 97.15, 109.64, 2.538, 3.149)
      for (const z of [84.61, 87.112, 90.464, 94.737, 96.661, 100.58, 103.86, 107.132]) {
        const d = z < 97 ? 3.658 : 3.27
        f.block(m.dress, coping, u - 0.403, u + 0.403, z, z + 0.146, 2.74, d)
      }
    }
    for (const [z, w, h] of [
      [84.2, 3.477, 0.33],
      [89.93, 3.463, 0.218],
      [96.665, 3.569, 0.477],
      [97.26, 3.826, 0.381],
      [97.6, 3.462, 0.53],
      [98.151, 3.651, 0.211],
      [98.826, 3.076, 0.286],
      [103.04, 3.064, 0.187],
      [108.91, 3.171, 0.33],
      [109.33, 3.38, 0.327],
      [109.72, 3.185, 0.186],
    ] as const)
      f.block(m.dress, coping, -w, w, z, z + h, 2.673, w)
    for (const x of [-0.696, 0.696]) {
      for (const [z, h, d] of [
        [91.064, 94.336, 3.235],
        [103.682, 107.364, 2.883],
      ] as const) {
        f.face(m.timber, 0x262522, x - 0.482, x + 0.482, z, h + 0.424, d)
        for (let j = 0; j < 11; j++)
          f.face(m.metal, 0x53483b, x - 0.481, x + 0.481, z + 0.255 * j, z + 0.255 * j + 0.067, d + 0.043)
        for (const u of [x - 0.547, x + 0.547])
          f.block(m.dress, coping, u - 0.082, u + 0.082, z, h, d - 0.123, d + 0.224)
        f.arch(m.dress, coping, x, h, 0.469, 0.165, d - 0.084, d + 0.219, 9)
        f.strip(m.dress, coping, x - 0.659, h, x, h + 1.021, 0.157, d + 0.09)
        f.strip(m.dress, coping, x + 0.659, h, x, h + 1.021, 0.157, d + 0.09)
      }
    }
    const z = clockHeight
    f.arch(m.dress, coping, 0, z, 1.671, 0.213, 2.843, 3.217, 32, 2 * Math.PI)
    f.arch(m.metal, iron, 0, z, 1.495, 0.186, 3.073, 3.374, 32, 2 * Math.PI)
    f.arch(m.timber, 0xede5c7, 0, z, 0.088, 1.433, 3.072, 3.247, 32, 2 * Math.PI)
    f.arch(m.brass, gilt, 0, z, 1.426, 0.067, 3.183, 3.318, 32, 2 * Math.PI)
    for (let j = 0; j < 12; j++) {
      const a = (j * Math.PI) / 6,
        x = Math.sin(a),
        y = Math.cos(a)
      f.strip(m.metal, iron, x * 1.069, z + 1.069 * y, x * 1.4, z + 1.4 * y, 0.093, 3.341)
    }
  }
  for (const x of [-1, 1])
    for (const y of [-1, 1]) {
      for (const [z, r, h] of [
        [96.66, 3.047, 4.764],
        [109.043, 2.739, 5.093],
      ] as const) {
        here.turnPost(
          m.dress,
          0x998469,
          x * r,
          y * r,
          [
            [z, 0.47],
            [z + 1.08, 0.523],
            [z + 1.37, 0.655],
            [z + 1.614, 0.444],
            [z + 2.531, 0.319],
            [z + 2.683, 0.46],
            [z + h - 0.474, 0.061],
            [z + h - 0.32, 0.157],
            [z + h, 0.036],
          ],
          8,
        )
      }
    }
}

// Separate moving hands use the same apparent time as the sun.
export function clockwork(city: T.Group) {
  const material = new T.MeshStandardMaterial({ color: 0x191716, roughness: 0.42, metalness: 0.675 })
  // One mesh: a renderer spends as long on each of eight as on all the triangles of the tower's crown.
  const arms = [0.912, 1.218].map((length, j) => new T.BoxGeometry(j ? 0.094 : 0.15, 0.07, length + 0.235).translate(0, 0, (length - 0.235) / 2))
  const each = arms[0]!.getAttribute('position').count, geometry = new T.BufferGeometry(), index: number[] = []
  const [position, normal] = [0, 1].map(() => new T.BufferAttribute(new Float32Array(3 * 8 * each), 3)) as [T.BufferAttribute, T.BufferAttribute]
  for (let k = 0; k < 8; k++) for (const v of arms[k >> 2]!.index!.array) index.push(k * each + v)
  geometry.setAttribute('position', position).setAttribute('normal', normal).setIndex(index)
  const hands = new T.Mesh(geometry, material), pivot = new T.Matrix4(), turn = new T.Matrix4(), point = new T.Vector3()
  hands.name = 'Hands'
  hands.position.set(centerX, centerY, clockHeight)
  hands.castShadow = hands.receiveShadow = true
  city.add(hands)
  let shown = NaN
  return (hour: number) => {
    // A degree of the long hand, two centimetres at its tip.
    if (Math.abs(hour - shown) < 1 / 360) return
    shown = hour
    for (let k = 0; k < 8; k++) {
      const long = k >> 2, arm = arms[long]!
      // Around the axis of its face, one of four.
      pivot.makeRotationZ((k & 3) * Math.PI * 0.5).multiply(turn.makeRotationY(hour * (long ? 2 * Math.PI : Math.PI / 6)).setPosition(0, -3.408 - long * 0.085, 0))
      for (let i = 0; i < each; i++) {
        point.fromBufferAttribute(arm.getAttribute('position'), i).applyMatrix4(pivot).toArray(position.array, 3 * (k * each + i))
        point.fromBufferAttribute(arm.getAttribute('normal'), i).transformDirection(pivot).toArray(normal.array, 3 * (k * each + i))
      }
    }
    position.needsUpdate = normal.needsUpdate = true
    geometry.computeBoundingSphere()
  }
}

function bartizan(m: StreetMaterials) {
  const x = -153.197,
    y = 307.932
  const f = new Elevation(x, y)
  f.turnPost(
    m.wall,
    0x988063,
    0,
    0,
    [
      [80, 3.386],
      [84.714, 3.39],
      [84.873, 3.578],
      [85.316, 3.48],
      [85.436, 3.249],
      [98.27, 3.249],
    ],
    12,
  )
  for (const z of [85.17, 88.548, 91.584, 94.783, 97.942]) {
    f.turnPost(
      m.dress,
      0xc1a37c,
      0,
      0,
      [
        [z, 3.217],
        [z + 0.06, 3.418],
        [z + 0.244, 3.478],
        [z + 0.287, 3.218],
      ],
      12,
    )
  }
  for (let i = 3; i <= 8; i++) {
    const a = (i * Math.PI) / 6,
      g = new Elevation(x, y, Math.cos(a), Math.sin(a))
    for (let j = 0; j < 4; j++) {
      const z = 85.793 + j * 3.17
      g.face(j === 1 ? m.rooms[0]! : m.shade, 0x534334, -0.476, 0.476, z, z + 1.983, 3.185, 1, i * j + 548)
      g.face(m.glass, 0xdddddf, -0.477, 0.477, z, z + 1.994, 3.205)
      for (const u of [-0.55, 0.55]) g.block(m.dress, coping, u - 0.082, u + 0.082, z, z + 2.17, 3.113, 3.347)
      g.block(m.dress, coping, -0.68, 0.68, z + 1.97, z + 2.24, 3.111, 3.397)
      g.face(m.timber, iron, -0.037, 0.036, z, z + 2, 3.242)
      g.face(m.timber, iron, -0.492, 0.492, z + 0.932, z + 1.01, 3.246)
    }
  }
  f.turnPost(
    m.dress,
    0xb79570,
    0,
    0,
    [
      [98.061, 3.279],
      [98.385, 3.527],
      [98.637, 3.522],
      [98.72, 3.049],
      [99.018, 3.042],
      [99.176, 3.285],
    ],
    12,
  )
  f.turnPost(
    m.slate,
    0x435350,
    0,
    0,
    [
      [99.1, 3.35],
      [100.397, 2.341],
      [101.554, 1.754],
      [104.863, 0.191],
      [105.69, 0.078],
    ],
    12,
  )
  f.turnPost(
    m.brass,
    gilt,
    0,
    0,
    [
      [104.791, 0.112],
      [105.1, 0.258],
      [105.49, 0.11],
      [106.138, 0.057],
    ],
    8,
  )
}

function downhill(m: StreetMaterials) {
  // Join the surveyed paving underneath the end of the source mesh.
  const f = new Elevation(0, 0)
  // Centreline of OSM ways 4684282, 1103529518, 4791806 and 355968075.
  const knots = [
    [-423.7, 322.3],
    [-391.6, 323.6],
    [-373.2, 324.3],
    [-349.5, 322.9],
    [-330.3, 322.2],
    [-296, 321.7],
    [-264.5, 321.1],
    [-228, 320.6],
    [-218, 320.4],
    [-206.9, 320.1],
    [-200.2, 320],
    [-190, 319.8],
    [-163.5, 319.3],
    [-147.8, 318.9],
    [-143.6, 318.8],
    [-136, 318.6],
  ] as const
  for (let i = 1; i < knots.length; i++) {
    const [a, l] = knots[i - 1]!,
      [b, r] = knots[i]!
    const z = (x: number) => highStreet(x) - 0.141 - 0.91 * Math.max(0, (x + 156) / 20)
    const crossing = a >= -218 && b <= -200.2
    for (const [u, v, h] of [
      [-21, -4.821, 0.14],
      [-4.821, -4.352, 0.134],
      [-4.352, 4.352, 0],
      [4.352, 4.821, 0.134],
      [4.821, 22, 0.14],
    ] as const) {
      const ledge = crossing ? 0 : h
      const batch = ledge ? m.flags : m.road
      f.quad(
        batch,
        ledge ? 0x948979 : 0x726e67,
        [a, z(a) + ledge, -l - u],
        [b, z(b) + ledge, -r - u],
        [b, z(b) + ledge, -r - v],
        [a, z(a) + ledge, -l - v],
      )
    }
    if (!crossing)
      for (const k of [-4.352, 4.352])
        f.quad(
          m.dress,
          0x77695b,
          [a, z(a), -l - k],
          [b, z(b), -r - k],
          [b, z(b) + 0.134, -r - k],
          [a, z(a) + 0.134, -l - k],
        )
  }
}

export function landmarks(m: StreetMaterials) {
  spire(m)
  belfry(m)
  bartizan(m)
  downhill(m)
}
