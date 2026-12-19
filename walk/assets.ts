import type { Texture } from 'three/webgpu'
import { read as original, type HeightGrid } from '../viewer/assets.ts'
export * from '../viewer/assets.ts'

// Highest surface at the centre of each weather cell, in source metres.
export const shelterGrid: HeightGrid = { ox: -80, oy: 278, width: 1280, height: 832, scale: 8 }

type Data = `${string}.bin`
type Index = 'city.json' | 'ground.json' | 'paving-height.json'
let stream: ((name: Data) => Promise<ArrayBuffer>) | undefined
/** Browser-only prefetch. Native entry points keep their own pinned asset loader. */
export function installStream(reader: (name: Data) => Promise<ArrayBuffer>) {
  stream = reader
}
export function read(name: Data): Promise<ArrayBuffer>
export function read(name: Index): Promise<unknown>
export function read(name: Data | Index) {
  if (name.endsWith('.bin')) return (stream ?? original)(name as Data)
  return original(name as Index)
}

/** Browser only: the largest side kept for each kind of texture. The native
 * clients and desktop browsers keep the authored sizes (no limit). */
export const textureLimit = { city: Infinity, player: Infinity, crowd: Infinity }
export type TextureKind = keyof typeof textureLimit

type Picture = CanvasImageSource & { width: number; height: number; close?(): void }
type Fitted = { bitmap: ImageBitmap; width: number; height: number; waiting: Set<Texture> }
const fitted = new WeakMap<object, Fitted>()
/** Redraw a texture at no more than `textureLimit[kind]` pixels a side. The GPU copy
 * becomes the only one: the bitmap closes once three.js has uploaded every texture
 * that shares it. */
export function fitTexture(texture: Texture, kind: TextureKind) {
  let entry = fitted.get(texture.source)
  if (!entry) {
    const limit = textureLimit[kind]
    const image = texture.image as Picture | undefined
    if (!image || !Number.isFinite(limit) || typeof OffscreenCanvas === 'undefined') return
    const side = Math.max(image.width, image.height)
    if (!(side > limit)) return
    const width = Math.max(1, Math.round((image.width * limit) / side))
    const height = Math.max(1, Math.round((image.height * limit) / side))
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    if (!context) return
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, width, height)
    // Let go of the full-size decode now rather than at the next collection.
    if (typeof image.close === 'function') image.close()
    else if (typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement) image.src = ''
    entry = { bitmap: canvas.transferToImageBitmap(), width, height, waiting: new Set() }
    fitted.set(texture.source, entry)
    texture.image = entry.bitmap
  }
  const { bitmap, width, height, waiting } = entry
  waiting.add(texture)
  texture.needsUpdate = true
  texture.onUpdate = () => {
    texture.onUpdate = null
    waiting.delete(texture)
    if (waiting.size) return
    bitmap.close()
    texture.image = { width, height }
  }
}
