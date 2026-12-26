import * as T from 'three/webgpu'

// The original cast street plate crosses a glazed opening. Its curved
// lettering is incomplete in the surveyed triangle soup. Keep the enamel,
// backing and iron rim, refit the plate to the lintel, and recast the type.
const centre = new T.Vector3(-13.912235, 303.203385, 89.217)
const up = new T.Vector3(0, 0, 1)
const out = new T.Vector3(0.05401112, 0.99854034, 0).normalize()
const across = new T.Vector3().crossVectors(up, out)
const offset = new T.Vector3(-0.08, -0.015, 0.927)
const inscription = 'HIGH STREET'
type Outline = readonly [number, number][]
const H: Outline = [
  [0, 0],
  [0, 1],
  [0.18, 1],
  [0.18, 0.6],
  [0.62, 0.6],
  [0.62, 1],
  [0.8, 1],
  [0.8, 0],
  [0.62, 0],
  [0.62, 0.43],
  [0.18, 0.43],
  [0.18, 0],
]
const G: Outline = [
  [0.81, 0.864],
  [0.66, 0.985],
  [0.46, 1.02],
  [0.26, 0.984],
  [0.105, 0.866],
  [0.024, 0.702],
  [0, 0.51],
  [0.025, 0.305],
  [0.111, 0.141],
  [0.254, 0.03],
  [0.461, -0.016],
  [0.689, 0.021],
  [0.839, 0.12],
  [0.839, 0.553],
  [0.436, 0.553],
  [0.436, 0.391],
  [0.664, 0.391],
  [0.664, 0.203],
  [0.558, 0.152],
  [0.407, 0.15],
  [0.281, 0.211],
  [0.211, 0.327],
  [0.186, 0.513],
  [0.215, 0.689],
  [0.293, 0.795],
  [0.453, 0.855],
  [0.59, 0.829],
  [0.698, 0.748],
]
const S: Outline = [
  [0.744, 0.89],
  [0.61, 0.985],
  [0.409, 1.023],
  [0.226, 0.999],
  [0.084, 0.914],
  [0.019, 0.769],
  [0.038, 0.627],
  [0.126, 0.526],
  [0.278, 0.457],
  [0.454, 0.41],
  [0.569, 0.342],
  [0.576, 0.261],
  [0.52, 0.183],
  [0.389, 0.153],
  [0.228, 0.178],
  [0.098, 0.269],
  [0, 0.125],
  [0.184, 0.015],
  [0.388, -0.019],
  [0.588, 0.016],
  [0.721, 0.122],
  [0.767, 0.275],
  [0.736, 0.421],
  [0.637, 0.518],
  [0.483, 0.58],
  [0.307, 0.63],
  [0.219, 0.675],
  [0.205, 0.758],
  [0.275, 0.83],
  [0.4, 0.851],
  [0.538, 0.824],
  [0.647, 0.754],
]
const R: Outline = [
  [0, 0],
  [0, 1],
  [0.449, 1],
  [0.604, 0.972],
  [0.724, 0.874],
  [0.759, 0.712],
  [0.73, 0.546],
  [0.643, 0.449],
  [0.537, 0.398],
  [0.796, 0],
  [0.58, 0],
  [0.349, 0.374],
  [0.18, 0.374],
  [0.18, 0],
]
const letters: Record<string, Outline> = {
  H,
  G,
  R,
  S,
  I: [
    [0, 0],
    [0, 1],
    [0.177, 1],
    [0.177, 0],
  ],
  E: [
    [0, 0],
    [0, 1],
    [0.735, 1],
    [0.735, 0.835],
    [0.177, 0.835],
    [0.177, 0.596],
    [0.663, 0.596],
    [0.663, 0.432],
    [0.177, 0.432],
    [0.177, 0.165],
    [0.75, 0.165],
    [0.75, 0],
  ],
  T: [
    [0, 1],
    [0.818, 1],
    [0.818, 0.835],
    [0.499, 0.835],
    [0.499, 0],
    [0.319, 0],
    [0.319, 0.835],
    [0, 0.835],
  ],
}
function casting() {
  const glyphs: T.Shape[] = []
  let pen = 0
  for (const ch of inscription) {
    const path = letters[ch]
    if (!path) {
      pen += 0.35
      continue
    }
    const points = (p: Outline) => p.map(([x, y]) => new T.Vector2(pen + x, y))
    const shape = new T.Shape(points(path))
    if (ch === 'R')
      shape.holes.push(
        new T.Path(
          points([
            [0.18, 0.54],
            [0.413, 0.54],
            [0.533, 0.578],
            [0.574, 0.69],
            [0.548, 0.785],
            [0.441, 0.832],
            [0.18, 0.832],
          ]),
        ),
      )
    glyphs.push(shape)
    pen += Math.max(...path.map((p) => p[0])) + 0.236
  }
  const geometry = new T.ExtrudeGeometry(glyphs, { bevelEnabled: false, depth: 0.047 })
  geometry.center()
  geometry.scale(1.349 / (pen - 0.236), 0.112, 0.112)
  const base = centre.clone().add(offset).addScaledVector(out, 0.0036)
  geometry.applyMatrix4(new T.Matrix4().makeBasis(across, up, out).setPosition(base))
  const ink = new T.MeshStandardMaterial({ color: 0x0b1520, roughness: 0.56, metalness: 0.26 })
  const mesh = new T.Mesh(geometry, ink)
  mesh.name = 'Cast enamel street plate'
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

/** Takes the printed letters off the survey's street plate and sets its panel where the cast one goes. */
export function clearPlate(g: T.BufferGeometry) {
  let removed = 0,
    panels = 0
  const p = g.getAttribute('position')
  const omit = new Set<number>()
  for (let i = 0; i < p.count; i += 3) {
    if (
      Math.abs(p.getZ(i) - centre.z) > 0.111 ||
      Math.abs(p.getY(i) - centre.y) > 0.192 ||
      Math.abs(p.getX(i) - centre.x) > 0.81
    )
      continue
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3 - centre.x
    const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3 - centre.y
    const z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3 - centre.z
    const d = x * out.x + y * out.y
    if (Math.abs(z) > 0.109 || Math.abs(x * across.x + y * across.y) > 0.781 || d < -0.128 || d > 0.011) continue
    if (d > 0.002) {
      omit.add(i)
      removed++
      continue
    }
    panels++
    for (let j = i; j < i + 3; j++)
      p.setXYZ(j, p.getX(j) + offset.x, p.getY(j) + offset.y, centre.z + offset.z + (p.getZ(j) - centre.z) * 0.93)
  }
  if (omit.size) {
    const keep: number[] = []
    for (let i = 0; i < p.count; i += 3) if (!omit.has(i)) keep.push(i, i + 1, i + 2)
    g.setIndex(keep)
  }
  return { removed, panels }
}
export function checkPlate(removed: number, panels: number) {
  if (removed !== 146 || panels !== 24) throw new Error('Unrecognized street plate geometry ' + removed + '/' + panels)
}

/** `cleared`: tools/light-scene.ts has done the survey's part. */
export function refitPlate(city: T.Group, cleared = false) {
  let removed = 0,
    panels = 0
  for (const mesh of cleared ? [] : city.children) {
    if (
      !(mesh instanceof T.Mesh) ||
      mesh.geometry.index ||
      mesh.material.map ||
      !mesh.material.vertexColors ||
      mesh.material.roughness !== 0.4
    )
      continue
    const found = clearPlate(mesh.geometry)
    removed += found.removed
    panels += found.panels
  }
  if (!cleared) checkPlate(removed, panels)
  city.add(casting())
}
