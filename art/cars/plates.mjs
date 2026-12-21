// Project the two fictional registrations onto Showroom's curved number plates.
// Outlines in a 5 x 8 grid. No canvas or font lookup at runtime.
import { Mesh, MeshStandardMaterial, Raycaster, Shape, ShapeGeometry, Vector2, Vector3 } from 'three'

const glyphs = {
  S: '01 10 40 51 53 44 14 17 47 46 56 57 48 18 07 04 13 43 41 11 12 02',
  L: '00 50 51 11 18 08',
  1: '10 40 41 31 38 28 16 15 26 21 11',
  7: '10 20 56 58 08 06 16 17 47 46',
  K: '00 10 13 24 40 50 25 58 38 14 18 08',
  B: '00 40 51 53 44 55 57 48 08/11 13 43 41/14 17 47 44',
  D: '00 30 52 56 38 08/11 17 37 46 42 31',
  F: '00 10 14 44 45 15 17 57 58 08',
  2: '00 50 51 11 12 55 57 48 18 07 06 16 17 47 45 02',
  4: '30 40 42 52 53 43 48 38 03 02 32/13 36 33',
  R: '00 10 13 23 40 50 33 43 54 57 48 08/14 17 47 44',
  G: '10 40 51 54 24 23 43 41 11 17 47 46 56 57 48 18 07 01',
  T: '20 30 37 57 58 08 07 27',
}
function outline(path, x) {
  return path.split(' ').map(([a, b]) => new Vector2(x + (Number(a) - 2.5) * 0.0082, (Number(b) - 4) * 0.0086))
}

export function lettering(plate, registration) {
  const shapes = Array.from(registration, (letter, i) => {
    const x = (i - 3) * 0.055 + (i > 3 ? 0.008 : -0.008)
    const [outer, ...holes] = glyphs[letter].split('/').map((path) => outline(path, x))
    const shape = new Shape(outer)
    shape.holes = holes.map((hole) => new Shape(hole))
    return shape
  })
  const finish = new MeshStandardMaterial({ name: 'ink', color: 0x101116, roughness: 0.49 })
  const panels = new Mesh(plate)
  const faces = [1, -1].map((side) => {
    const g = new ShapeGeometry(shapes)
    const p = g.attributes.position
    const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -side))
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) * side + (side > 0 ? -0.003 : -0.001)
      const y = p.getY(i) + (side > 0 ? 0.544 : 0.53)
      ray.ray.origin.set(x, y, 3 * side)
      const hit = ray.intersectObject(panels)[0]
      if (!hit) throw Error('Letter outside mounting surface')
      p.setXYZ(i, x, y, hit.point.z + 0.0014 * side)
    }
    // Mirroring X also reverses the winding on the rear plate.
    g.computeVertexNormals()
    return g
  })
  return { finish, geometries: faces }
}
