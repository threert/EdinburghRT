// The street with its light worked out ahead is too large for the repository, so its files lie beside the scene of the
// site, under names that say what is in them. walk/light-files.json has those names and what must arrive. One set comes from
// `npm run walk:light` (what a device draws that has no room for the survey: cars, people, glass, air), one from
// `npm run walk:still` (what one draws that traces rays). light.bin, for devices without rays, is not among them yet.
//
//   npm run walk:light:get      fetches the sets that are not in walk/scene, 400 MB there
//   npm run walk:light:put      uploads what was made here (needs the site's Cloudflare account)
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { constants, createBrotliCompress } from 'node:zlib'

type File = { path: string; bytes: number; sha256: string }
const root = join(import.meta.dirname, '..'), folder = join(root, 'walk/scene'), list = join(root, 'walk/light-files.json')
const SITE = 'https://edinburgh.threert.app/'
const sets = [['light.json', 'light-air.bin', 'light-car.bin', 'light-glass.bin', 'light-people.bin', 'light-sight.bin'], ['still.json', 'still.bin']]

async function digest(file: string) {
  const hash = createHash('sha256')
  await pipeline(createReadStream(file), hash)
  return hash.digest('hex')
}

async function fetchFile(name: string, { path, bytes, sha256 }: File) {
  const target = join(folder, name), part = target + '.part', hash = createHash('sha256')
  // Compressed on the way: fetch unpacks it.
  const reply = await fetch(SITE + path)
  if (!reply.ok || !reply.body) throw new Error(`${SITE + path}: HTTP ${reply.status}`)
  let size = 0, told = 0
  await pipeline(Readable.fromWeb(reply.body as never), new Transform({
    transform(chunk: Buffer, _, next) {
      hash.update(chunk)
      size += chunk.length
      if (size - told > 50e6) console.log(`${name}: ${Math.round((100 * (told = size)) / bytes)} %`)
      next(size > bytes ? new Error(`${name} is longer than it should be`) : null, chunk)
    },
  }), createWriteStream(part))
  if (size !== bytes || hash.digest('hex') !== sha256) {
    rmSync(part)
    throw new Error(`${name} did not arrive whole. Try again.`)
  }
  renameSync(part, target)
}

/** A set that is there stays, made here or not. One of which something is missing comes whole: its files belong together. */
export async function getLight() {
  const files = JSON.parse(readFileSync(list, 'utf8')) as Record<string, File>
  for (const names of sets) if (!names.every((name) => existsSync(join(folder, name)))) await Promise.all(names.map((name) => fetchFile(name, files[name]!)))
}

async function putLight() {
  const files: Record<string, File> = {}, work = join(root, '.local/light')
  mkdirSync(work, { recursive: true })
  for (const name of sets.flat()) {
    const file = join(folder, name), bytes = statSync(file).size, sha256 = await digest(file), [stem, kind] = name.split('.') as [string, string]
    const path = `scene/${stem}-${sha256.slice(0, 12)}.${kind}`, packed = kind === 'bin', sent = packed ? join(work, name + '.br') : file
    files[name] = { path, bytes, sha256 }
    // Names never come to mean something else, so one that is there is the right one.
    if ((await fetch(SITE + path, { method: 'HEAD' })).ok) { console.log(`${path} is there`); continue }
    if (packed) await pipeline(createReadStream(file), createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: bytes } }), createWriteStream(sent))
    console.log(`${path}: ${(statSync(sent).size / 1e6).toFixed(1)} MB to send`)
    const { status } = spawnSync('npx', ['--yes', 'wrangler@4', 'r2', 'object', 'put', 'edinburghrt/' + path, '--file', sent, '--content-type', packed ? 'application/octet-stream' : 'application/json', ...(packed ? ['--content-encoding', 'br'] : []), '--remote', '--config', join(root, 'web/wrangler.jsonc')], { cwd: root, stdio: 'inherit' })
    if (status !== 0) throw new Error(`Could not upload ${path}`)
  }
  writeFileSync(list, JSON.stringify(files, null, 2) + '\n')
}

if (process.argv[1] === import.meta.filename) await (process.argv[2] === 'put' ? putLight() : getLight())
