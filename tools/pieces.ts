// Levels of detail in one block of vertices and one of indices, as walk/light.ts reads them.
export type Piece = {
  position: Float32Array; normal: Int8Array; color: Uint16Array; uv: Float32Array; light?: Uint8Array
  /** From fine to coarse, with what each is off by in metres. */
  lods: Uint32Array[]; errors: number[]; sphere: [number, number, number, number]
}

type Numbers = Float32Array | Int8Array | Int16Array | Uint8Array | Uint16Array | Uint32Array
/** A file that grows, in steps of four bytes. */
export class Store {
  size = 0
  private readonly parts: Uint8Array[] = []
  put(...arrays: Numbers[]) {
    const at = this.size
    for (const array of arrays) {
      this.parts.push(new Uint8Array(array.buffer, array.byteOffset, array.byteLength))
      this.size += array.byteLength
    }
    const pad = -this.size & 3
    if (pad) { this.parts.push(new Uint8Array(pad)); this.size += pad }
    return at
  }
  get bytes() { return Buffer.concat(this.parts) }
}

/** One block of vertices and one of indices, and which part of them each piece is. All that is as coarse lies together,
 * neighbours next to each other: pieces that are drawn alike become one draw. */
export function write(store: Store, all: Piece[]) {
  const count = all.reduce((s, p) => s + p.normal.length / 4, 0), wide = count > 65535
  const indices: (Uint32Array | Uint16Array)[] = [], starts = all.map((): number[] => []), first: number[] = []
  let vertex = 0, total = 0
  for (const piece of all) { first.push(vertex); vertex += piece.normal.length / 4 }
  for (const error of [...new Set(all.flatMap((p) => p.errors))].sort((a, b) => a - b)) for (const [i, piece] of all.entries()) {
    const lod = piece.lods[piece.errors.indexOf(error)]
    if (!lod) continue
    starts[i]!.push(total)
    total += lod.length
    indices.push(wide ? lod.map((v) => v + first[i]!) : Uint16Array.from(lod, (v) => v + first[i]!))
  }
  const block = [
    count, store.put(...all.map((p) => p.position)), store.put(...all.map((p) => p.normal)), store.put(...all.map((p) => p.color)), store.put(...all.map((p) => p.uv)),
    wide ? 4 : 2, store.put(...indices), total, ...(all.every((p) => p.light) ? [store.put(...all.map((p) => p.light!))] : []),
  ]
  return { block, pieces: all.map((p, i) => [first[i], p.normal.length / 4, starts[i], p.lods.map((lod) => lod.length), p.errors, p.sphere]) }
}
