// Keep the walk's two fictional registrations. Bake the faces and lettering
// into one vertex-coloured mesh per car, with no font or image dependency.
import { BoxGeometry, Color, MeshStandardMaterial, PlaneGeometry, Uint8BufferAttribute } from 'three'

const glyphs = {
  B: [6, 5, 6, 5, 6], D: [6, 5, 5, 5, 6], F: [7, 4, 6, 4, 4],
  G: [7, 4, 5, 5, 7], K: [5, 5, 6, 5, 5], L: [4, 4, 4, 4, 7],
  R: [6, 5, 6, 5, 5], S: [7, 4, 7, 1, 7], T: [7, 2, 2, 2, 2],
  1: [2, 6, 2, 2, 7], 2: [7, 1, 7, 4, 7], 4: [5, 5, 7, 1, 1], 7: [7, 1, 2, 2, 2],
}

export function plates(roadster) {
  const geometries = []
  const text = roadster ? 'SF24RGT' : 'SL17KBD'
  const dark = 0x111317
  function mount(forward, up, tilt, scale = 1) {
    const rear = forward < 0
    function place(g, hex) {
      const c = new Color(hex)
      const n = g.attributes.position.count
      const colors = new Uint8BufferAttribute(new Uint8Array(n * 4), 4, true)
      for (let j = 0; j < n; j++) colors.setXYZW(j, c.r, c.g, c.b, 1)
      g.setAttribute('color', colors)
      g.deleteAttribute('uv')
      g.scale(scale, scale, 1).rotateX(tilt).rotateY(rear ? Math.PI : 0).translate(0, up, forward)
      geometries.push(g)
    }
    place(new BoxGeometry(0.46, 0.102, 0.026).translate(0, 0, -0.014), dark)
    place(new PlaneGeometry(0.45, 0.092), rear ? 0xe7b524 : 0xe4e5d8)
    for (const [i, letter] of Array.from(text).entries()) {
      const x = (i - 3) * 0.056 + (i >= 4 ? 0.009 : -0.009)
      for (const [row, bits] of glyphs[letter].entries()) {
        for (let j = 0; j < 3; j++) {
          if (bits & (4 >> j))
            place(new PlaneGeometry(0.0125, 0.013).translate(x + (j - 1) * 0.0124, (2 - row) * 0.0129, 0.001), dark)
        }
      }
    }
  }
  if (roadster) {
    mount(2.481, 0.279, 0.035, 0.94)
    mount(-2.357, 0.599, -0.14, 0.9)
  } else {
    mount(2.362, 0.322, 0.214)
    mount(-2.254, 0.613, -0.21)
  }
  const finish = new MeshStandardMaterial({ name: 'plates', roughness: 0.41, vertexColors: true })
  return { part: 'body', finish, geometries }
}
