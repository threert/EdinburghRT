// The Worker and the two playable browser entries are published together with
// the native shell. Both renderers stream the same verified assets from R2.
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { get } from 'node:https'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { brotliDecompressSync } from 'node:zlib'
import { build } from 'vite'
import shared from '../geometry/manifest.json' with { type: 'json' }
import walk from '../walk/geometry/manifest.json' with { type: 'json' }
import project from '../threert.json' with { type: 'json' }
import film from '../web/film.json' with { type: 'json' }
import { checkPackageProfile, type LightingPlan } from './package-profile.ts'
import { withoutLight } from './walk-cache.ts'

const manifest = { ...shared, ...walk }

const ORIGIN = 'https://edinburgh.threert.app'
const BUCKET = 'edinburghrt'
const root = join(import.meta.dirname, '..')
const web = join(root, 'web')
const dist = join(web, 'dist')
const config = join(web, 'wrangler.jsonc')
const hash = (algorithm: 'md5' | 'sha256', bytes: Uint8Array) =>
  createHash(algorithm).update(bytes).digest('hex')

async function site() {
  const movie = readFileSync(join(web, 'site', film.path))
  if (movie.length !== film.bytes || hash('sha256', movie) !== film.sha256)
    throw new Error('The film changed. Update web/film.json before packaging the site.')
  rmSync(dist, { recursive: true, force: true })
  for (const [entry, route] of [['viewer', 'classic'], ['walk', 'play']] as const) {
    await build({
      configFile: false,
      root: join(root, entry),
      base: '/' + route + '/',
      logLevel: 'warn',
      build: {
        outDir: join(dist, route),
        emptyOutDir: true,
        target: 'es2022',
        chunkSizeWarningLimit: 4096,
      },
    })
  }
  cpSync(join(web, 'site'), dist, { recursive: true })
  mkdirSync(join(dist, 'media'), { recursive: true })
  for (const name of readdirSync(join(root, 'docs'))) {
    if (name.endsWith('.webp')) copyFileSync(join(root, 'docs', name), join(dist, 'media', name))
  }
  console.log('Site built in web/dist.')
}

function shell() {
  const sdk = resolve(process.env.THREERT_DIR ??
    (existsSync(join(root, '..', 'ThreeRT', 'cli')) ? join(root, '..', 'ThreeRT') : join(root, '..', 'engine')))
  const cli = join(sdk, 'cli', 'threert.ts')
  if (!existsSync(cli)) throw new Error('Point THREERT_DIR at a ThreeRT checkout to build the native package.')
  // The light street is not among the published files yet: the walk goes without it (walk/start.ts).
  const pack = withoutLight(root, () => spawnSync(process.execPath, [cli, 'package', '--project', root], { cwd: root, stdio: 'inherit' }))
  if (pack.status !== 0) throw pack.error ?? new Error('ThreeRT package build failed')
  const dir = join(root, '.threert', 'package')
  const plan = JSON.parse(readFileSync(join(dir, 'files.json'), 'utf8')) as LightingPlan & {
    version: string
    input?: typeof project.input
    controls?: typeof project.controls
    guide?: typeof project.guide
    companion?: typeof project.companion
    files: Record<string, { bytes: number; sha256: string }>
  }
  checkPackageProfile(plan)
  // Only the three shell files go in static assets. Binaries and textures must
  // already be accounted for by the same manifest as the Worker and uploader.
  if (plan.version !== project.version || Object.keys(plan.files).length !== Object.keys(manifest).length + 2)
    throw new Error('Unexpected ThreeRT package layout')
  for (const key of ['input', 'controls', 'guide', 'companion'] as const) {
    if (JSON.stringify(plan[key]) !== JSON.stringify(project[key]))
      throw new Error('The package lost ' + key + '. Use a ThreeRT checkout with project input profiles.')
  }
  for (const [name, meta] of Object.entries(manifest)) {
    const file = plan.files['scene/' + name]
    if (file?.sha256 !== meta.sha256 || file.bytes !== meta.bytes) throw new Error('Package mismatch for ' + name)
  }
  mkdirSync(join(dist, '_package'), { recursive: true })
  for (const name of ['files.json', 'game.js', 'index.html']) {
    const source = join(dir, name)
    if (name !== 'files.json' && hash('sha256', readFileSync(source)) !== plan.files[name]?.sha256)
      throw new Error('Package mismatch for ' + name)
    copyFileSync(source, join(dist, '_package', name + '.data'))
  }
}

function wrangler(...args: string[]) {
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
  const child = spawnSync(npx, ['--yes', 'wrangler@4', ...args, '--config', config], {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  if (child.error) throw child.error
  if (child.status !== 0) throw new Error('wrangler ' + args.join(' ') + ' failed')
}

/** True when the live site already serves exactly these bytes for scene/<name>. */
async function stored(name: string, bytes: Uint8Array): Promise<boolean> {
  const response = await fetch(`${ORIGIN}/scene/${name}`, {
    method: 'HEAD',
    headers: { 'accept-encoding': name.endsWith('.bin') ? 'br' : 'identity' },
    signal: AbortSignal.timeout(20000),
  })
  if (response.status === 404) return false
  if (!response.ok) throw new Error(`Cannot check ${name} before uploading (HTTP ${response.status}).`)
  const md5 = /^"?([0-9a-f]{32})"?$/.exec(response.headers.get('x-object-etag') ?? '')?.[1]
  if (md5 && md5 === hash('md5', bytes)) return true
  // A multipart ETag does not identify the data. Never replace a shared scene
  // object merely because its compressed size or transport headers changed.
  const data = await fetch(`${ORIGIN}/scene/${name}`, { signal: AbortSignal.timeout(180000) })
  if (data.ok && hash('sha256', new Uint8Array(await data.arrayBuffer())) === manifest[name as keyof typeof manifest].sha256)
    return true
  throw new Error(`A different object already exists at scene/${name}. Use a new filename for changed assets.`)
}

async function upload() {
  for (const [name, { bytes, sha256 }] of Object.entries(manifest)) {
    const geometry = name.endsWith('.bin')
    const folder = Object.hasOwn(walk, name) ? 'walk' : ''
    const file = geometry
      ? join(root, folder, 'geometry', name + '.br')
      : join(root, folder || 'viewer', 'scene', name)
    const data = readFileSync(file)
    if (await stored(name, data)) {
      console.log(`scene/${name}: up to date`)
      continue
    }
    const decoded = geometry ? brotliDecompressSync(data, { maxOutputLength: bytes }) : data
    if (decoded.length !== bytes || hash('sha256', decoded) !== sha256)
      throw new Error(`${file} does not match geometry/manifest.json`)
    const type = geometry
      ? 'application/octet-stream'
      : name.endsWith('.jpg')
        ? 'image/jpeg'
        : 'application/json'
    wrangler(
      'r2',
      'object',
      'put',
      `${BUCKET}/scene/${name}`,
      '--file',
      file,
      '--content-type',
      type,
      ...(geometry ? ['--content-encoding', 'br'] : []),
      '--remote',
    )
  }
}

async function check() {
  const captions = film.path.replace(/\.mp4$/, '.vtt')
  for (const path of ['/', '/play/', '/classic/', '/hybrid/', '/scene/city.json', '/scene/fronts.jpg', film.path, captions]) {
    const response = await fetch(ORIGIN + path, { signal: AbortSignal.timeout(20000) })
    console.log(`${response.status} ${ORIGIN}${path}`)
    await response.body?.cancel()
    if (!response.ok) throw new Error('Published site check failed for ' + path)
  }
  const clip = readFileSync(join(dist, film.path))
  const probe = await fetch(ORIGIN + film.path, {
    headers: { range: 'bytes=16-47' }, signal: AbortSignal.timeout(20000),
  })
  if (probe.status !== 206 || probe.headers.get('content-range') !== 'bytes 16-47/' + clip.length ||
      !Buffer.from(await probe.arrayBuffer()).equals(clip.subarray(16, 48)))
    throw new Error('Published film does not support seeking')
  // An interrupted package download resumes inside the stored Brotli stream. node:https leaves the body encoded.
  const packed = readFileSync(join(root, 'geometry', 'block2.bin.br'))
  const part = await new Promise<{ range: string | undefined; encoding: string | undefined; body: Buffer }>((done, fail) => {
    const headers = { range: 'bytes=1000-1999', 'accept-encoding': 'gzip, deflate, br' }
    const probe = get(project.package + 'scene/block2.bin', { headers }, (reply) => {
      // A server that ignores the range would send all 49 MB.
      if (reply.statusCode !== 206) {
        reply.destroy()
        return fail(new Error('Published scene does not resume (HTTP ' + reply.statusCode + ')'))
      }
      const chunks: Buffer[] = []
      reply.on('data', (chunk: Buffer) => chunks.push(chunk))
      reply.on('error', fail)
      reply.on('end', () => done({
        range: reply.headers['content-range'],
        encoding: reply.headers['content-encoding'], body: Buffer.concat(chunks),
      }))
    }).on('error', fail)
    probe.setTimeout(20000, () => probe.destroy(new Error('Scene range check timed out')))
  })
  if (part.range !== 'bytes 1000-1999/' + packed.length || part.encoding !== 'br' ||
      !part.body.equals(packed.subarray(1000, 2000)))
    throw new Error('Published scene range differs from the stored file')
  for (const prefix of [project.package, ORIGIN + '/threert/']) {
    for (const name of ['files.json', 'game.js', 'index.html']) {
      const response = await fetch(prefix + name, { redirect: 'error', signal: AbortSignal.timeout(20000) })
      const data = Buffer.from(await response.arrayBuffer())
      if (!response.ok || !data.equals(readFileSync(join(dist, '_package', name + '.data'))))
        throw new Error('Published package differs at ' + prefix + name)
      console.log(`Verified ${prefix}${name}`)
    }
  }
}

const [command] = process.argv.slice(2)
if (command === 'build' || command === 'package' || command === 'deploy') {
  await site()
  if (command !== 'build') shell()
  if (command === 'deploy') {
    await upload()
    wrangler('deploy')
    await check()
  }
} else if (command === 'upload') await upload()
else if (command === 'check') await check()
else throw new Error('Expected build, package, upload, check or deploy')
