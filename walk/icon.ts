// Pictures for hud.tsx, as r, g, b and a. The buttons' icons are SVG paths
// (controls.ts), which a page draws by itself. A HUD of components takes pixels.

type Colour = readonly [number, number, number]
type Line = (x: number, y: number) => void

/** The path's lines in short straight pieces: x and y of both ends. */
export function outline(d: string): number[] {
  const out: number[] = []
  const words = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? []
  let n = 0, x = 0, y = 0, sx = 0, sy = 0, code = ''
  const num = () => Number(words[n++])
  // The flags of an arc may touch what follows them: "a4 4 0 01.5.5".
  const flag = () => {
    const word = words[n]!
    if (word.length === 1) n++
    else words[n] = word.slice(1)
    return word[0] === '1'
  }
  const line: Line = (tx, ty) => {
    out.push(x, y, tx, ty)
    x = tx
    y = ty
  }
  while (n < words.length) {
    if (/[a-zA-Z]/.test(words[n]!)) code = words[n++]!
    const up = code.toUpperCase(), rx = code === up ? 0 : x, ry = code === up ? 0 : y
    if (up === 'M') {
      x = sx = num() + rx
      y = sy = num() + ry
      code = code === up ? 'L' : 'l'
    } else if (up === 'L') line(num() + rx, num() + ry)
    else if (up === 'H') line(num() + rx, y)
    else if (up === 'V') line(x, num() + ry)
    else if (up === 'Z') line(sx, sy)
    else if (up === 'C') {
      const fx = x, fy = y, p = Array.from({ length: 6 }, (_, i) => num() + (i % 2 ? ry : rx))
      for (let i = 1; i <= 10; i++) {
        const t = i / 10, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t
        line(a * fx + b * p[0]! + c * p[2]! + e * p[4]!, a * fy + b * p[1]! + c * p[3]! + e * p[5]!)
      }
    } else if (up === 'A') {
      const a = num(), b = num(), turn = (num() * Math.PI) / 180, large = flag(), sweep = flag()
      arc(x, y, a, b, turn, large, sweep, num() + rx, num() + ry, line)
    } else throw new Error(`icon.ts does not draw the path command ${code}`)
  }
  return out
}

/** SVG 2, B.2.4: from both ends to the middle and the angles. */
function arc(x: number, y: number, a: number, b: number, turn: number, large: boolean, sweep: boolean, tx: number, ty: number, line: Line) {
  const cos = Math.cos(turn), sin = Math.sin(turn), hx = (x - tx) / 2, hy = (y - ty) / 2
  const px = cos * hx + sin * hy, py = cos * hy - sin * hx
  if (!a || !b || (!px && !py)) return line(tx, ty)
  const over = Math.hypot(px / a, py / b)
  if (over > 1) {
    a *= over
    b *= over
  }
  const spread = a * a * py * py + b * b * px * px
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (a * a * b * b - spread) / spread))
  const mx = (k * a * py) / b, my = (-k * b * px) / a
  const ox = cos * mx - sin * my + (x + tx) / 2, oy = sin * mx + cos * my + (y + ty) / 2
  const from = Math.atan2((py - my) / b, (px - mx) / a)
  let by = Math.atan2((-py - my) / b, (-px - mx) / a) - from
  if (sweep && by < 0) by += 2 * Math.PI
  else if (!sweep && by > 0) by -= 2 * Math.PI
  const steps = Math.max(2, Math.ceil(Math.abs(by) / 0.3))
  for (let i = 1; i <= steps; i++) {
    const t = from + (by * i) / steps, u = a * Math.cos(t), v = b * Math.sin(t)
    line(ox + cos * u - sin * v, oy + sin * u + cos * v)
  }
}

/** A path in a box of 24 as `size` × `size` pixels. Its line is `stroke` of the box wide. */
export function iconPixels(d: string, size: number, stroke: number, [r, g, b]: Colour): Uint8Array {
  const out = new Uint8Array(size * size * 4), near = new Float32Array(size * size).fill(Infinity)
  const scale = size / 24, lines = outline(d).map(v => v * scale), half = (stroke * scale) / 2, reach = half + 1
  const begin = (v: number) => Math.max(0, Math.floor(v - reach)), end = (v: number) => Math.min(size - 1, Math.ceil(v + reach))
  for (let n = 0; n < lines.length; n += 4) {
    const x0 = lines[n]!, y0 = lines[n + 1]!, x1 = lines[n + 2]!, y1 = lines[n + 3]!
    const dx = x1 - x0, dy = y1 - y0, long = dx * dx + dy * dy
    for (let y = begin(Math.min(y0, y1)); y <= end(Math.max(y0, y1)); y++) {
      for (let x = begin(Math.min(x0, x1)); x <= end(Math.max(x0, x1)); x++) {
        const px = x + 0.5 - x0, py = y + 0.5 - y0
        const t = long ? Math.min(1, Math.max(0, (px * dx + py * dy) / long)) : 0
        near[y * size + x] = Math.min(near[y * size + x]!, Math.hypot(px - t * dx, py - t * dy))
      }
    }
  }
  for (let n = 0; n < near.length; n++) {
    out[n * 4] = r
    out[n * 4 + 1] = g
    out[n * 4 + 2] = b
    out[n * 4 + 3] = 255 * Math.min(1, Math.max(0, half + 0.5 - near[n]!))
  }
  return out
}

/** A disc with a ring along its edge, `line` pixels wide. The last of each colour is its opacity. */
export function discPixels(size: number, fill: readonly [...Colour, number], ring: readonly [...Colour, number], line: number): Uint8Array {
  const out = new Uint8Array(size * size * 4), words = new Uint32Array(out.buffer)
  const middle = size / 2, radius = middle - 1, inner = radius - line
  const cover = (v: number) => Math.min(1, Math.max(0, v + 0.5))
  const plain = new Uint32Array(Uint8Array.of(fill[0], fill[1], fill[2], 255 * fill[3]).buffer)[0]!
  for (let y = 0; y < size; y++) {
    const dy = y + 0.5 - middle, reach = (r: number) => Math.sqrt(Math.max(0, r * r - dy * dy))
    // Colours mix at the edge only, the same on both sides. One fill does the rest of the row.
    const inside = Math.ceil(middle - reach(inner - 1))
    let x = Math.max(0, Math.floor(middle - reach(radius + 1)))
    for (; x < inside; x++) {
      const away = Math.hypot(x + 0.5 - middle, dy), edge = line ? cover(away - inner) : 0, n = (y * size + x) * 4
      for (let c = 0; c < 3; c++) out[n + c] = fill[c]! + (ring[c]! - fill[c]!) * edge
      out[n + 3] = 255 * (fill[3] + (ring[3] - fill[3]) * edge) * cover(radius - away)
      words[(y + 1) * size - 1 - x] = words[y * size + x]!
    }
    words.fill(plain, y * size + x, (y + 1) * size - x)
  }
  return out
}
