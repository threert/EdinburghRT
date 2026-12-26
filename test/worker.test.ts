import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import worker, { byteRange, objectKey, type Bucket, type Env } from '../web/worker.ts'
import manifest from '../geometry/manifest.json' with { type: 'json' }
import walk from '../walk/geometry/manifest.json' with { type: 'json' }
import film from '../web/film.json' with { type: 'json' }

const root = join(import.meta.dirname, '..')

interface Stored {
  data: Uint8Array<ArrayBuffer>
  type?: string
  encoding?: string
}
function env(objects: Record<string, Stored>) {
  const reads: string[] = []
  const meta = (key: string) => {
    const object = objects[key]
    if (!object) return null
    const httpMetadata: { contentType?: string; contentEncoding?: string } = {}
    if (object.type) httpMetadata.contentType = object.type
    if (object.encoding) httpMetadata.contentEncoding = object.encoding
    return { size: object.data.length, httpEtag: `"etag-${key}"`, httpMetadata }
  }
  const bucket: Bucket = {
    async head(key) {
      reads.push('head ' + key)
      return meta(key)
    },
    async get(key, options) {
      const range = options?.range
      reads.push('get ' + key + (range ? ` ${range.offset}+${range.length}` : ''))
      const object = meta(key)
      const data = objects[key]?.data
      const part = range ? data?.subarray(range.offset, range.offset + range.length) : data
      return object && part ? { ...object, body: new Blob([part]).stream() } : null
    },
  }
  const value: Env = {
    SCENE: bucket,
    ASSETS: { fetch: async (request) => new Response('asset ' + new URL(request.url).pathname) },
  }
  return { env: value, reads }
}
const request = (path: string, init?: RequestInit) =>
  worker.fetch(new Request('https://edinburgh.threert.app' + path, init), env({}).env)

test('request paths map to bucket keys', () => {
  assert.equal(objectKey('/scene/block0.bin'), 'scene/block0.bin')
  assert.equal(objectKey('/scene/kirk-n.jpg'), 'scene/kirk-n.jpg')
  assert.equal(objectKey('/threert/viewer/scene/kirk.jpg'), 'scene/kirk.jpg')
  assert.equal(objectKey('/threert/scene/block0.bin'), 'scene/block0.bin')
  assert.equal(objectKey('/threert/scene/city.json'), 'scene/city.json')
  assert.equal(objectKey('/threert/viewer/scene/city.json'), 'scene/city.json')
  assert.equal(objectKey('/threert/files.json'), 'threert/files.json')
  assert.equal(objectKey('/threert/game.js'), 'threert/game.js')
  assert.equal(objectKey('/threert/a/b_c-1.2.png'), 'threert/a/b_c-1.2.png')
  for (const path of [
    '/scene/',
    '/scene/x.txt',
    '/scene/a/b.bin',
    '/scene/%2e%2e.bin',
    '/threert/',
    '/threert/.hidden',
    '/threert/a//b',
    '/threert/a/../b',
    '/threert/viewer/scene/x.txt',
    '/threert/scene/x.txt',
    '/threert/scene/a/b.bin',
    '/play/',
  ]) {
    assert.equal(objectKey(path), null, path)
  }
})

test('geometry passes through Brotli-encoded with the manifest checksum as its ETag', async () => {
  const data = new Uint8Array([11, 22, 33, 44, 55])
  const { env: e, reads } = env({
    'scene/block0.bin': { data, type: 'application/octet-stream', encoding: 'br' },
  })
  const response = await worker.fetch(new Request('https://x/scene/block0.bin'), e)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-encoding'), 'br')
  assert.equal(response.headers.get('content-type'), 'application/octet-stream')
  assert.equal(response.headers.get('content-length'), '5')
  assert.equal(response.headers.get('etag'), `"${manifest['block0.bin'].sha256}"`)
  assert.equal(response.headers.get('x-object-etag'), '"etag-scene/block0.bin"')
  assert.equal(response.headers.get('access-control-allow-origin'), '*')
  assert.match(response.headers.get('cache-control') ?? '', /max-age=\d{6,}/)
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), data)
  assert.deepEqual(reads, ['get scene/block0.bin'])

  // The ThreeRT package's copy is the same object with the same headers.
  const packaged = await worker.fetch(new Request('https://x/threert/scene/block0.bin'), e)
  assert.equal(packaged.status, 200)
  for (const header of ['content-encoding', 'content-type', 'content-length', 'etag', 'cache-control']) {
    assert.equal(packaged.headers.get(header), response.headers.get(header), header)
  }
  assert.deepEqual(new Uint8Array(await packaged.arrayBuffer()), data)

  const head = await worker.fetch(new Request('https://x/scene/block0.bin', { method: 'HEAD' }), e)
  assert.equal(head.status, 200)
  assert.equal(head.headers.get('content-length'), '5')
  assert.equal(await head.text(), '')

  const cached = await worker.fetch(
    new Request('https://x/scene/block0.bin', {
      headers: { 'if-none-match': `W/"${manifest['block0.bin'].sha256}"` },
    }),
    e,
  )
  assert.equal(cached.status, 304)
  assert.deepEqual(reads, ['get scene/block0.bin', 'get scene/block0.bin', 'head scene/block0.bin'])
})

test('an interrupted scene download resumes by byte range', async () => {
  const data = new Uint8Array([10, 11, 12, 13, 14, 15, 16, 17, 18, 19])
  const { env: e, reads } = env({
    'scene/block2.bin': { data, type: 'application/octet-stream', encoding: 'br' },
    'scene/kirk.jpg': { data, type: 'image/jpeg' },
  })
  const etag = `"${manifest['block2.bin'].sha256}"`
  const get = (range: string, extra = {}, file = 'block2.bin') =>
    worker.fetch(new Request('https://x/threert/v2/scene/' + file, {
      headers: { range, 'accept-encoding': 'gzip, deflate, br', ...extra },
    }), e)
  for (const [range, start, end] of [
    ['0-0', 0, 0], ['4-', 4, 9], ['2-5', 2, 5], ['-3', 7, 9], ['8-99', 8, 9], ['-50', 0, 9],
  ] as const) {
    const part = await get('bytes=' + range, { 'if-range': etag })
    assert.equal(part.status, 206, range)
    assert.equal(part.headers.get('content-range'), `bytes ${start}-${end}/10`)
    assert.equal(part.headers.get('content-length'), String(end - start + 1))
    assert.equal(part.headers.get('content-encoding'), 'br')
    assert.equal(part.headers.get('etag'), etag)
    assert.deepEqual(new Uint8Array(await part.arrayBuffer()), data.slice(start, end + 1))
  }
  // Only the asked bytes are read from the bucket.
  assert.ok(reads.includes('get scene/block2.bin 4+6'))

  const past = await get('bytes=10-')
  assert.equal(past.status, 416)
  assert.equal(past.headers.get('content-range'), 'bytes */10')

  // Another copy, several ranges, or a client Cloudflare decodes for: the whole file.
  for (const [range, extra] of [
    ['bytes=4-', { 'if-range': '"another"' }],
    ['bytes=4-', { 'if-range': 'W/' + etag }],
    ['bytes=0-1,4-5', {}],
    ['bytes=5-2', {}],
    ['bytes=4-', { 'accept-encoding': 'gzip' }],
    ['bytes=4-', { 'accept-encoding': 'gzip, br;q=0' }],
  ] as const) {
    const whole = await get(range, extra)
    assert.equal(whole.status, 200)
    assert.equal(whole.headers.get('content-range'), null)
    assert.deepEqual(new Uint8Array(await whole.arrayBuffer()), data)
  }
  assert.equal((await get('bytes=4-', { 'accept-encoding': 'gzip' })).headers.get('accept-ranges'), null)
  // A file stored as it is needs no Brotli.
  const image = await get('bytes=4-5', { 'accept-encoding': 'identity' }, 'kirk.jpg')
  assert.equal(image.status, 206)
  assert.equal((await get('bytes=1-', {}, 'missing.bin')).status, 404)
  // On Cloudflare the client's own encodings are in request.cf.
  const edge = new Request('https://x/scene/block2.bin', { headers: { range: 'bytes=4-', 'accept-encoding': 'gzip, br' } })
  Object.defineProperty(edge, 'cf', { value: { clientAcceptEncoding: 'gzip' } })
  assert.equal((await worker.fetch(edge, e)).status, 200)
  assert.equal(byteRange('bytes=-0', 10), 'unsatisfiable')
  assert.equal(byteRange(null, 10), null)
})

test('the ThreeRT package shares the scene objects and 404s cleanly until it is uploaded', async () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff])
  const { env: e, reads } = env({
    'scene/kirk.jpg': { data: jpeg, type: 'image/jpeg' },
    'threert/app.json': { data: new TextEncoder().encode('{}'), type: 'application/json' },
  })
  const shared = await worker.fetch(new Request('https://x/threert/viewer/scene/kirk.jpg'), e)
  assert.equal(shared.status, 200)
  assert.equal(shared.headers.get('content-type'), 'image/jpeg')
  assert.equal(shared.headers.get('content-encoding'), null)
  assert.equal(shared.headers.get('etag'), `"${manifest['kirk.jpg'].sha256}"`)
  assert.deepEqual(new Uint8Array(await shared.arrayBuffer()), jpeg)

  const app = await worker.fetch(new Request('https://x/threert/app.json'), e)
  assert.equal(app.status, 200)
  assert.equal(app.headers.get('etag'), '"etag-threert/app.json"')
  assert.equal(app.headers.get('cache-control'), 'public, max-age=300')
  assert.equal(await app.text(), '{}')

  const again = await worker.fetch(
    new Request('https://x/threert/app.json', {
      headers: { 'if-none-match': '"etag-threert/app.json"' },
    }),
    e,
  )
  assert.equal(again.status, 304)

  const missing = await worker.fetch(new Request('https://x/threert/classic/files.json'), e)
  assert.equal(missing.status, 404)
  assert.equal(missing.headers.get('access-control-allow-origin'), '*')
  assert.deepEqual(reads, [
    'get scene/kirk.jpg',
    'get threert/app.json',
    'head threert/app.json',
    'get threert/files.json',
  ])
})

test('other methods, bad paths and the rest of the site', async () => {
  assert.equal((await request('/scene/block0.bin', { method: 'POST' })).status, 405)
  const preflight = await request('/threert/game.js', { method: 'OPTIONS' })
  assert.equal(preflight.status, 204)
  assert.match(preflight.headers.get('access-control-allow-methods') ?? '', /HEAD/)
  assert.equal((await request('/scene/x.txt')).status, 404)
  assert.equal((await request('/threert/')).status, 404)
  assert.equal(await (await request('/play/')).text(), 'asset /play/')
  assert.equal(await (await request('/')).text(), 'asset /')
})

test('threert.json points at files in this repository and at the live site', () => {
  const app: Record<string, unknown> = JSON.parse(
    readFileSync(join(root, 'threert.json'), 'utf8'),
  )
  for (const key of ['root', 'entry', 'html', 'assets', 'poster']) {
    const path = app[key]
    assert(typeof path === 'string' && existsSync(join(root, path)), key)
  }
  assert.equal(app.web, 'https://edinburgh.threert.app/play/')
  assert.equal(app.package, 'https://edinburgh.threert.app/threert/v2/')
  assert.equal(app.entry, 'walk/walk.ts')
  assert.equal(app.assets, 'walk/scene')
})

test('existing and new clients load the same release atomically, classic stays pinned to R2', async () => {
  for (const prefix of ['/threert/', '/threert/v2/']) {
    for (const [name, type] of [['files.json', 'application/json'], ['game.js', 'text/javascript'], ['index.html', 'text/html']] as const) {
      const r = await request(prefix + name)
      assert.equal(await r.text(), 'asset /_package/' + name + '.data')
      assert.equal(r.headers.get('content-type')?.split(';')[0], type)
      assert.match(r.headers.get('cache-control')!, /must-revalidate/)
      // No analytics beacon in pinned HTML.
      assert.equal(/no-transform/.test(r.headers.get('cache-control')!), type === 'text/html')
      const head = await request(prefix + name, { method: 'HEAD' })
      assert.equal(await head.text(), '')
    }
    assert.equal(objectKey(prefix + 'scene/space-marine.bin'), 'scene/space-marine.bin')
    assert.equal(objectKey(prefix + 'scene/hidden/.file'), null)
  }
  assert.equal(objectKey('/threert/classic/files.json'), 'threert/files.json')
  assert.equal(objectKey('/threert/classic/scene/city.json'), 'scene/city.json')
  const e = env({ 'scene/space-marine.bin': { data: new Uint8Array([0]) } }).env
  const r = await worker.fetch(new Request('https://x/threert/v2/scene/space-marine.bin'), e)
  assert.match(r.headers.get('etag')!, /^"[0-9a-f]{64}"$/)
})

test('the browser and native walk share one compressed Model Y and its decoded checksum', async () => {
  const name = 'model-y-performance-v2.bin'
  assert.equal('model-3.bin' in walk || 'model-y.bin' in walk || 'model-y-performance.bin' in walk, false)
  const data = new Uint8Array(readFileSync(join(root, 'walk', 'geometry', name + '.br')))
  const { env: e } = env({ ['scene/' + name]: { data, type: 'application/octet-stream', encoding: 'br' } })
  for (const base of ['/scene/', '/threert/v2/scene/']) {
    const response = await worker.fetch(new Request('https://x' + base + name), e)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-encoding'), 'br')
    assert.equal(response.headers.get('etag'), `"${walk[name].sha256}"`)
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), data)
  }
})

test('shared walk and film links expose the current preview before JavaScript runs', () => {
  const dir = join(root, 'web', 'site')
  const origin = 'https://edinburgh.threert.app'
  for (const [page, route, image] of [
    [join(dir, 'index.html'), '/', 'card.jpg'],
    [join(root, 'walk', 'index.html'), '/play/', 'card.jpg'],
    [join(dir, 'hybrid', 'index.html'), '/hybrid/', 'media/threert-hybridrenderer.jpg'],
  ] as const) {
    const head = readFileSync(page, 'utf8').split('</head>')[0]!
    const version = createHash('sha256').update(readFileSync(join(dir, image))).digest('hex').slice(0, 12)
    const url = origin + '/' + image + '?v=' + version
    assert.ok(head.includes('property="og:url" content="' + origin + route + '"'), route)
    assert.ok(head.includes('property="og:image" content="' + url + '"'), route)
    assert.ok(head.includes('name="twitter:image" content="' + url + '"'), route)
    assert.ok(head.includes('name="twitter:card" content="summary_large_image"'), route)
    const alt = /property="og:image:alt" content="([^"]+)"/.exec(head)?.[1]
    assert.ok(alt && head.includes('name="twitter:image:alt" content="' + alt + '"'), route)
  }
})

test('Model Y credits point to the artist, original work and noncommercial terms', () => {
  const original = 'https://sketchfab.com/3d-models/2026-tesla-model-y-performance-8a0bc252f9da4015a02a7bd99efd4847'
  const licence = 'https://creativecommons.org/licenses/by-nc/4.0/'
  const read = (file: string) => readFileSync(join(root, file), 'utf8')
  const notes = read('notices/README.md').split('## Vehicles')[1]!.split('## People')[0]!
  const movie = readFileSync(join(root, 'web/site', film.path))
  const moov = movie.readUInt32BE(0)
  assert.equal(movie.toString('ascii', moov + 4, moov + 8), 'moov')
  const header = movie.toString('utf8', moov, moov + movie.readUInt32BE(moov))
  for (const source of [read('README.md'), read('README.zh-CN.md'), notes, read('web/site/index.html'), header]) {
    assert.ok(source.includes(original))
    assert.ok(source.includes('BloxBloger'))
    assert.ok(source.includes(licence))
    assert.doesNotMatch(source, /showroom|separate (?:project )?permission for this use|另获授权/i)
  }
  for (const page of ['web/site/hybrid/index.html', 'walk/index.html']) {
    const html = read(page)
    assert.ok(html.includes('Model Y by BloxBloger') && html.includes('/#credits'))
  }
})

test('the English film, captions and deployed range metadata agree', () => {
  const dir = join(root, 'web', 'site')
  const video = readFileSync(join(dir, film.path))
  assert.equal(video.length, film.bytes)
  assert.equal(createHash('sha256').update(video).digest('hex'), film.sha256)
  assert.ok(video.length < 25_000_000)
  assert.ok(video.indexOf('moov') > 0 && video.indexOf('moov') < video.indexOf('mdat'))
  const captionPath = film.path.replace(/\.mp4$/, '.vtt')
  const captions = readFileSync(join(dir, captionPath), 'utf8')
  assert.match(captions, /^WEBVTT/)
  assert.doesNotMatch(captions, /\p{Script=Han}/u)
  assert.match(captions, /WebView/)
  const closingCue = captions.trimEnd().split('\n\n').at(-1)!
  assert.match(closingCue, /^00:00:27\.667 --> 00:00:30\.000 line:3%\n/)
  assert.match(closingCue, /ThreeRT HybridRenderer\nCinematic lighting with simple Three\.js$/)
  const timings = [...captions.matchAll(/^(\d\d:\d\d:\d\d\.\d{3}) --> (\d\d:\d\d:\d\d\.\d{3})(?: line:\d+%)?$/gm)]
  assert.ok(timings.length > 0)
  let end = '00:00:00.000'
  for (const [, start, stop] of timings) {
    assert.ok(start! >= end && start! < stop!)
    end = stop!
  }
  assert.equal(end, '00:00:30.000')
  const home = readFileSync(join(dir, 'index.html'), 'utf8')
  const reel = readFileSync(join(dir, 'hybrid', 'index.html'), 'utf8')
  const clip = film.path + '?v=' + film.sha256.slice(0, 12)
  const track = captionPath + '?v=' + createHash('sha256').update(captions).digest('hex').slice(0, 12)
  for (const html of [home, reel]) {
    assert.ok(html.includes('src="' + clip + '"'))
    assert.ok(html.includes('src="' + track + '"'))
    assert.ok(html.includes('<a href="' + clip + '"'))
    assert.ok(html.includes('property="og:video" content="https://edinburgh.threert.app' + clip + '"'))
    assert.match(html, /<track kind="captions"[^>]*srclang="en"/)
  }
  assert.ok(home.includes('href="' + clip + '" download="ThreeRT-HybridRenderer.mp4"'))
  assert.ok(reel.includes('<title>ThreeRT HybridRenderer</title>'))
  assert.ok(reel.includes('property="og:title" content="ThreeRT HybridRenderer"'))
})

test('previous film links retain range requests and resolve the current captions', async () => {
  const e = env({}).env
  e.ASSETS.fetch = async (req) => {
    const path = new URL(req.url).pathname
    if (path === film.path) return new Response('012345', { headers: { 'content-length': '6' } })
    if (path === film.path.replace(/\.mp4$/, '.vtt')) return new Response('WEBVTT')
    return new Response(null, { status: 404 })
  }
  const previous = 'https://x/media/after-the-rain'
  const result = await worker.fetch(new Request(previous + '.mp4', { headers: { Range: 'bytes=1-3' } }), e)
  assert.equal(result.status, 206)
  assert.equal(result.headers.get('content-range'), 'bytes 1-3/6')
  assert.equal(await result.text(), '123')
  const track = await worker.fetch(new Request(previous + '.vtt'), e)
  assert.equal(await track.text(), 'WEBVTT')
})

test('a static host that ignores Range still supports video scrubbing across chunks', async () => {
  const e = env({}).env
  const input = '0123456789'
  const url = 'https://x' + film.path + '?v=' + film.sha256.slice(0, 12)
  e.ASSETS.fetch = async (req) => new Response(req.method === 'HEAD' ? null : new ReadableStream({
    start(controller) {
      for (const part of ['012', '3456', '789']) controller.enqueue(new TextEncoder().encode(part))
      controller.close()
    },
  }), { headers: { 'content-length': '10', 'content-type': 'video/mp4', etag: '"clip"' } })
  const get = (range: string, extra = {}) =>
    worker.fetch(new Request(url, { headers: { range, ...extra } }), e)
  for (const [range, start, end] of [
    ['0-1', 0, 1], ['1-7', 1, 7], ['3-6', 3, 6], ['0-', 0, 9], ['8-', 8, 9],
    ['-3', 7, 9], ['6-99', 6, 9], ['-50', 0, 9],
  ] as const) {
    const reply = await get('bytes=' + range)
    assert.equal(reply.status, 206)
    assert.equal(reply.headers.get('content-type'), 'video/mp4')
    assert.equal(reply.headers.get('content-range'), 'bytes ' + start + '-' + end + '/10')
    assert.equal(Number(reply.headers.get('content-length')), end + 1 - start)
    assert.equal(await reply.text(), input.slice(start, end + 1))
  }
  for (const range of ['10-', '9-8', '-0']) {
    const reply = await get('bytes=' + range)
    assert.equal(reply.status, 416)
    assert.equal(reply.headers.get('content-range'), 'bytes */10')
  }
  assert.equal(await (await get('bytes=2-4', { 'if-range': '"old"' })).text(), input)
  assert.equal(await (await get('bytes=2-4', { 'if-range': '"clip"' })).text(), '234')
  assert.equal(await (await get('bytes=1-2,4-7')).text(), input)
  const head = await worker.fetch(new Request(url, { method: 'HEAD' }), e)
  assert.equal(head.headers.get('accept-ranges'), 'bytes')
  assert.equal(await head.text(), '')
  e.ASSETS.fetch = async () => new Response('partial', { status: 206 })
  assert.equal(await (await get('bytes=2-4')).text(), 'partial')
})
