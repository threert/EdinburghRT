import shared from '../geometry/manifest.json' with { type: 'json' }
import walk from './geometry/manifest.json' with { type: 'json' }
import { installStream } from './assets.ts'

/** Request geometry while the renderer initializes. The decoded length is known even
 * when Brotli, the CDN or the HTTP cache omits Content-Length. Avoid a second 174 MB
 * copy of each block, and preserve independent writable paving grids for each reader.
 * Where the body is a byte stream, read straight into the block: no chunk garbage,
 * which an idle page can keep for minutes before a collection. */
export async function readBuffer(response: Response, size: number, progress: (n: number) => void) {
  if (!response.ok || !response.body) throw new Error(`Could not load the street (HTTP ${response.status}).`)
  let direct: ReadableStreamBYOBReader | undefined
  try {
    direct = response.body.getReader({ mode: 'byob' })
  } catch {}
  let at = 0
  if (direct) {
    let buffer = new ArrayBuffer(size)
    try {
      while (at < size) {
        const { done, value } = await direct.read(new Uint8Array(buffer, at, Math.min(size - at, 1 << 20)))
        if (value) buffer = value.buffer as ArrayBuffer
        if (done) break
        at += value!.byteLength
        progress(at)
      }
      if (at === size && !(await direct.read(new Uint8Array(1))).done) {
        await direct.cancel()
        throw new Error('Scene file is larger than expected.')
      }
    } finally {
      direct.releaseLock()
    }
    if (at !== size) throw new Error('The scene download was interrupted. Reload to try again.')
    return buffer
  }
  const reader = response.body.getReader()
  const bytes = new Uint8Array(size)
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (at + value.length > size) {
        await reader.cancel()
        throw new Error('Scene file is larger than expected.')
      }
      bytes.set(value, at)
      at += value.length
      progress(at)
    }
  } finally {
    reader.releaseLock()
  }
  if (at !== size) throw new Error('The scene download was interrupted. Reload to try again.')
  return bytes.buffer
}

export function loadStreet(report: (ratio: number) => void) {
  const files: Record<string, { bytes: number }> = { ...shared, ...walk }
  const decoded = new Map<string, number>()
  const blocks = Object.keys(files).filter((n) => n.endsWith('.bin') && n !== 'clouds.bin')
  const total = blocks.reduce((sum, n) => sum + files[n]!.bytes, 0)
  const requests = new Map<string, Promise<ArrayBuffer>>()
  let frame = 0
  function progress(name: string, n: number) {
    decoded.set(name, n)
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0
      report([...decoded.values()].reduce((a, b) => a + b, 0) / total)
    })
  }
  function request(name: string) {
    const existing = requests.get(name)
    if (existing) return existing
    const load = fetch('/scene/' + name).then((r) => readBuffer(r, files[name]!.bytes, (n) => progress(name, n)))
    requests.set(name, load)
    // The reader below owns any failure, including a failed speculative request.
    load.catch(() => {})
    return load
  }
  installStream(async (name) => {
    const buffer = await request(name)
    if (name === 'paving-height.bin') return buffer.slice(0)
    requests.delete(name)
    return buffer
  })
  for (const name of ['shelter.bin', 'ground.bin', 'paving-height.bin', 'sky.bin', 'block0.bin']) request(name)
  const pictures: HTMLImageElement[] = []
  for (const name of Object.keys(files)) {
    if (!name.endsWith('.jpg')) continue
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.src = '/scene/' + name
    pictures.push(image)
  }
  return () => {
    requests.clear()
    pictures.length = 0
    if (frame) cancelAnimationFrame(frame)
  }
}
