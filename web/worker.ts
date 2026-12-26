// EdinburghRT on Cloudflare Workers (edinburgh.threert.app). The landing page and the browser viewer are static
// assets built by tools/web.ts into web/dist. The scene comes from the R2 bucket `edinburghrt`:
//
//   /scene/<file>                 -> scene/<file>     the browser viewer (viewer/assets.ts reads '/scene/' + name)
//   /threert/scene/<file>         -> scene/<file>     the ThreeRT client package reuses the same scene bytes
//   /threert/viewer/scene/<file>  -> scene/<file>     (files.json lists them relative to /threert/)
//   /threert/v2/scene/<file>      -> scene/<file>     current clients
//   /threert/classic/<path>       -> threert/<path>   original package in R2
//   /threert/{v2/,}{files.json,game.js,index.html}    current shell, deployed with /play/
//
// Each .bin is stored Brotli-compressed (the committed geometry/<name>.bin.br bytes) with Content-Encoding: br and
// is passed through untouched; the browser decodes it. Its ETag is the SHA-256 of the decoded file from
// geometry/manifest.json. JPEG and JSON files are stored as they are.
//
// Scene and package files answer single byte ranges, so an interrupted download resumes. A range counts the bytes as
// sent: for a .bin, those of its Brotli stream.
import manifest from '../geometry/manifest.json' with { type: 'json' }
import actors from '../walk/geometry/manifest.json' with { type: 'json' }
import film from './film.json' with { type: 'json' }

interface StoredObject {
  size: number
  httpEtag: string
  httpMetadata?: { contentType?: string; contentEncoding?: string }
}
interface StoredBody extends StoredObject {
  body: ReadableStream<Uint8Array>
}
/** The part of an R2 bucket binding this Worker uses. */
export interface Bucket {
  head(key: string): Promise<StoredObject | null>
  get(key: string, options?: { range: { offset: number; length: number } }): Promise<StoredBody | null>
}
export interface Env {
  SCENE: Bucket
  ASSETS: { fetch(request: Request): Promise<Response> }
}
/** Workers-only: `manual` sends an already encoded body as it is. */
type WorkerResponseInit = ResponseInit & { encodeBody?: 'automatic' | 'manual' }

const checksums: Readonly<Record<string, { sha256: string } | undefined>> = { ...manifest, ...actors }
const sceneFile = /^[a-z0-9-]+\.(?:bin|jpg|json)$/
// Path segments of letters, digits, '_', '-' and '.', never starting with a dot.
const packagePath = /^(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/
const types: Record<string, string> = {
  bin: 'application/octet-stream',
  jpg: 'image/jpeg',
  json: 'application/json; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  html: 'text/html; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  wasm: 'application/wasm',
  png: 'image/png',
  webp: 'image/webp',
  txt: 'text/plain; charset=utf-8',
}
const cors = {
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'ETag, Accept-Ranges, Content-Encoding, Content-Length, Content-Range, X-Object-ETag',
}

/** The bucket key a request path reads, or null when the Worker does not serve that path. */
export function objectKey(pathname: string): string | null {
  for (const prefix of [
    '/scene/', '/threert/scene/', '/threert/viewer/scene/', '/threert/v2/scene/',
    '/threert/classic/scene/', '/threert/classic/viewer/scene/',
  ]) {
    if (pathname.startsWith(prefix)) {
      const name = pathname.slice(prefix.length)
      return sceneFile.test(name) ? 'scene/' + name : null
    }
  }
  if (pathname.startsWith('/threert/classic/')) {
    const path = pathname.slice('/threert/classic/'.length)
    return packagePath.test(path) ? 'threert/' + path : null
  }
  if (pathname.startsWith('/threert/')) {
    const path = pathname.slice('/threert/'.length)
    return packagePath.test(path) ? 'threert/' + path : null
  }
  return null
}

// Some static asset servers answer a Range request with the whole MP4.
// Chrome cannot seek on that response until the full film has downloaded.
// Pass through native ranges and stream missing ones with bounded memory.
declare const FixedLengthStream: new (length: number) => TransformStream<Uint8Array, Uint8Array>

/** The one range a request asks of `size` bytes, inclusive. Null means the whole file. */
export function byteRange(header: string | null, size: number): [number, number] | 'unsatisfiable' | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header?.trim() ?? '')
  if (!match || (!match[1] && !match[2])) return null
  if (match[1] && match[2] && Number(match[1]) > Number(match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  return start <= end ? [start, end] : 'unsatisfiable'
}

/** Whether the client takes Brotli. Cloudflare rewrites Accept-Encoding and keeps the client's own in request.cf. */
function takesBrotli(request: Request) {
  const own = (request as Request & { cf?: { clientAcceptEncoding?: string } }).cf?.clientAcceptEncoding
  return (own ?? request.headers.get('accept-encoding') ?? '')
    .split(',')
    .some((item) => /^\s*br\s*(?:;\s*q=(?!0(?:\.0*)?\s*$).*)?$/i.test(item))
}

async function movie(request: Request, env: Env): Promise<Response> {
  const asset = await env.ASSETS.fetch(request)
  if (asset.status !== 200) return asset
  // The ASSETS binding can omit Content-Length even on an identity response.
  const size = Number(asset.headers.get('content-length') ?? film.bytes)
  if (!Number.isSafeInteger(size) || size <= 0) return asset
  const headers = new Headers(asset.headers)
  headers.set('accept-ranges', 'bytes')
  const range = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get('range') ?? '')
  const validator = request.headers.get('if-range')
  if (!asset.body || request.method !== 'GET' || !range || (!range[1] && !range[2]) ||
      (validator && validator !== headers.get('etag')))
    return new Response(asset.body, { headers })
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
  const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1
  if (start > end) {
    await asset.body.cancel()
    return new Response(null, { status: 416, headers: { 'content-range': 'bytes */' + size } })
  }
  const length = end - start + 1
  headers.set('content-range', 'bytes ' + start + '-' + end + '/' + size)
  headers.set('content-length', String(length))
  let offset = 0
  let body: ReadableStream<Uint8Array> = asset.body
  if (length !== size) {
    body = body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, control) {
        const next = offset + chunk.byteLength
        if (next > start) control.enqueue(chunk.subarray(Math.max(0, start - offset), end + 1 - offset))
        if (next > end) control.terminate()
        offset = next
      },
    }))
    // Workers infer Content-Length from the stream, ignoring a manual header.
    if (typeof FixedLengthStream !== 'undefined') body = body.pipeThrough(new FixedLengthStream(length))
  }
  return new Response(body, { status: 206, headers })
}

function sameTag(header: string | null, etag: string) {
  if (!header) return false
  const bare = (tag: string) => tag.trim().replace(/^W\//, '')
  return header.split(',').some((tag) => tag.trim() === '*' || bare(tag) === bare(etag))
}

// Clients check every package byte against files.json. Cloudflare injects its Web Analytics beacon into HTML
// for browser-like Accept headers unless the response says no-transform.
function untouched(headers: Headers) {
  if (headers.get('content-type')?.startsWith('text/html'))
    headers.set('cache-control', headers.get('cache-control') + ', no-transform')
}

function notFound() {
  return new Response('Not found\n', {
    status: 404,
    headers: { ...cors, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  })
}

async function serve(request: Request, env: Env, key: string): Promise<Response> {
  const scene = key.startsWith('scene/')
  const known = scene ? checksums[key.slice('scene/'.length)]?.sha256 : undefined
  const condition = request.headers.get('if-none-match')
  const headers = new Headers({
    ...cors,
    // The scene is shared across releases. The legacy package has a shorter TTL.
    'cache-control': scene ? 'public, max-age=2592000' : 'public, max-age=300',
    'x-content-type-options': 'nosniff',
  })
  if (known) {
    headers.set('etag', `"${known}"`)
    if (sameTag(condition, `"${known}"`)) return new Response(null, { status: 304, headers })
  }
  // A package file's ETag is the object's own, so a conditional request asks the bucket first.
  let meta: StoredObject | null = null
  if (condition && !known) {
    meta = await env.SCENE.head(key)
    if (!meta) return notFound()
    if (sameTag(condition, meta.httpEtag)) {
      headers.set('etag', meta.httpEtag)
      return new Response(null, { status: 304, headers })
    }
  }
  let object: StoredObject | null
  let body: ReadableStream<Uint8Array> | null = null
  let range: ReturnType<typeof byteRange> = null
  const asked = request.method === 'GET' ? request.headers.get('range') : null
  if (asked) {
    meta ??= await env.SCENE.head(key)
    if (!meta) return notFound()
    // Cloudflare decodes a .bin for a client without Brotli, so a part of the stored stream is no use to it.
    // If-Range names the copy the client has part of: another one is sent whole.
    const validator = request.headers.get('if-range')
    if ((!meta.httpMetadata?.contentEncoding || takesBrotli(request)) &&
        (!validator || validator === (known ? `"${known}"` : meta.httpEtag)))
      range = byteRange(asked, meta.size)
    if (range === 'unsatisfiable') {
      headers.set('content-range', 'bytes */' + meta.size)
      headers.set('cache-control', 'no-store')
      return new Response(null, { status: 416, headers })
    }
  }
  if (request.method === 'HEAD') object = meta ?? (await env.SCENE.head(key))
  else {
    const part = range
    const found = part
      ? await env.SCENE.get(key, { range: { offset: part[0], length: part[1] - part[0] + 1 } })
      : await env.SCENE.get(key)
    object = found
    body = found?.body ?? null
  }
  if (!object) return notFound()
  if (!known) headers.set('etag', object.httpEtag)
  const extension = key.slice(key.lastIndexOf('.') + 1)
  headers.set(
    'content-type',
    (scene ? types[extension] : object.httpMetadata?.contentType) ??
      types[extension] ??
      'application/octet-stream',
  )
  const encoding = object.httpMetadata?.contentEncoding
  if (encoding) headers.set('content-encoding', encoding)
  if (!encoding || takesBrotli(request)) headers.set('accept-ranges', 'bytes')
  if (range) {
    headers.set('content-range', `bytes ${range[0]}-${range[1]}/${object.size}`)
    headers.set('content-length', String(range[1] - range[0] + 1))
  } else headers.set('content-length', String(object.size))
  // tools/web.ts compares this with the local file before it uploads one again.
  headers.set('x-object-etag', object.httpEtag)
  untouched(headers)
  const init: WorkerResponseInit = { status: range ? 206 : 200, headers, encodeBody: 'manual' }
  return new Response(body, init)
}

// Keep the shell in one Worker deployment. A client verifies every byte of it against
// files.json. The .data suffix prevents a redirect or HTML normalization of index.html.
async function client(request: Request, env: Env, name: string) {
  const url = new URL('/_package/' + name + '.data', request.url)
  const conditional = request.headers.get('if-none-match')
  const headers = new Headers({ 'accept-encoding': 'identity' })
  if (conditional) headers.set('if-none-match', conditional)
  const asset = await env.ASSETS.fetch(new Request(url, { method: request.method, headers }))
  if (!asset.ok && asset.status !== 304) return notFound()
  const response = new Response(request.method === 'HEAD' ? null : asset.body, asset)
  for (const [key, value] of Object.entries(cors)) response.headers.set(key, value)
  response.headers.set('content-type', types[name.split('.').pop()!]!)
  response.headers.set('cache-control', 'no-cache, must-revalidate')
  response.headers.set('x-content-type-options', 'nosniff')
  untouched(response.headers)
  return response
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    // Keep existing film links seekable without storing a second video.
    if (url.pathname === '/media/after-the-rain.mp4' || url.pathname === '/media/after-the-rain.vtt') {
      url.pathname = url.pathname.endsWith('.mp4') ? film.path : film.path.replace(/\.mp4$/, '.vtt')
      request = new Request(url, request)
    }
    const { pathname } = url
    if (pathname !== film.path && !pathname.startsWith('/scene/') && !pathname.startsWith('/threert/'))
      return env.ASSETS.fetch(request)
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...cors,
          'access-control-allow-methods': 'GET, HEAD, OPTIONS',
          'access-control-allow-headers': '*',
          'access-control-max-age': '86400',
        },
      })
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed\n', {
        status: 405,
        headers: { ...cors, allow: 'GET, HEAD, OPTIONS' },
      })
    }
    if (pathname === film.path) return movie(request, env)
    const shell = /^\/threert\/(?:v2\/)?(files\.json|game\.js|index\.html)$/.exec(pathname)
    if (shell) return client(request, env, shell[1]!)
    const key = objectKey(pathname)
    return key ? serve(request, env, key) : notFound()
  },
}
