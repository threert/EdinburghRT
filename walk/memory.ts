import { InterleavedBufferAttribute, type BufferAttribute, type BufferGeometry, type Object3D, type WebGPURenderer } from 'three/webgpu'

type AttributeCache = { update(attribute: BufferAttribute, type: number): void }
const VERTEX = 1 // three.js AttributeType.VERTEX

/**
 * Browser only. The survey arrives as three ~174 MB blocks of vertices that every
 * street mesh views into, and three.js keeps them after copying them to the GPU.
 * Once the street is built (later modules read these vertices while dressing it),
 * hand every attribute to the GPU and keep only an empty array of the same type and
 * the bounds that culling needs. The page then holds one copy of the street instead
 * of two, which is what Safari on iPhone ran out of.
 *
 * Uses three.js r188's attribute cache (pinned in package.json). Without it, nothing
 * is released and the walk behaves as before.
 */
export function releaseGeometry(renderer: WebGPURenderer, geometries: BufferGeometry[], scene: Object3D) {
  const cache = (renderer as unknown as { _attributes?: AttributeCache })._attributes
  if (!cache || typeof cache.update !== 'function') return 0
  // Bounds first, also for meshes that share these attributes (the lamp glass sections).
  const shared = new Set(geometries.flatMap((g) => Object.values(g.attributes)))
  const bound = new Set(geometries)
  scene.traverse((object) => {
    const geometry = (object as Partial<{ geometry: BufferGeometry }>).geometry
    if (geometry?.isBufferGeometry && Object.values(geometry.attributes).some((a) => shared.has(a))) bound.add(geometry)
  })
  for (const geometry of bound) {
    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    if (!geometry.boundingBox) geometry.computeBoundingBox()
  }
  let bytes = 0
  const blocks = new Set<ArrayBufferLike>()
  for (const geometry of geometries) {
    for (const attribute of Object.values(geometry.attributes)) {
      // Several attributes can read one interleaved block.
      const a = attribute as BufferAttribute, kept = attribute instanceof InterleavedBufferAttribute ? attribute.data : a
      if (!kept.array.length) { if (kept !== a) cache.update(a, VERTEX); continue }
      cache.update(a, VERTEX)
      bytes += kept.array.byteLength
      blocks.add(kept.array.buffer)
      const Typed = kept.array.constructor as new (length: number) => BufferAttribute['array']
      kept.array = new Typed(0)
    }
  }
  // Garbage this large can wait a long time for a full collection once the page is
  // only drawing. Detaching frees each block now, before the textures go up.
  for (const block of blocks) {
    const transfer = (block as ArrayBuffer & { transfer?(length: number): ArrayBuffer }).transfer
    if (block.byteLength >= 1 << 24 && typeof transfer === 'function') transfer.call(block, 0)
  }
  return bytes
}
