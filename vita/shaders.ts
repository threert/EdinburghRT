// The usual USB and standalone builds use the same precompiled GXM programs.
// Refresh them explicitly after a --compile-shaders test on a real Vita.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { json, sha256 } from './assets.ts'
import { share, out, title } from './paths.ts'

const src = join(import.meta.dir, 'shaders')
const bin = join(src, 'compiled')
const shaders = ['sky', 'street', 'wet', 'actor', 'rigid', 'cast', 'sprite'].flatMap((name) => [
  name + '_v',
  name + '_f',
])
const hashes = (load: (key: string) => Buffer) => Object.fromEntries(shaders.map((key) => [key, sha256(load(key))]))
const source = () => hashes((key) => readFileSync(join(src, key + '.cg')))
const recipe = join(out, 'compiler.json')
const target = join(bin, 'manifest.json')

function checked(bytes: Buffer) {
  const n = bytes.readUInt32LE(8)
  if (bytes.readUInt32LE(0) !== 0x00505847 || n < 64 || n > bytes.length || bytes.length - n >= 4)
    throw Error('Invalid GXP program')
  return bytes
}

export function compileRequest(nativeBuild: string) {
  mkdirSync(join(share, 'edinburgh'), { recursive: true })
  writeFileSync(recipe, json({ nativeBuild, source: source() }))
}

export function checkShaders() {
  const reference = JSON.parse(readFileSync(target, 'utf8'))
  const compiled = hashes((key) => checked(readFileSync(join(bin, key + '.gxp'))))
  if (json({ source: source(), compiled }) !== json(reference))
    throw Error('Cg or GXP changed. See vita/README.md to refresh the shaders.')
}

if (import.meta.main) {
  if (Bun.argv[2] !== 'collect') throw Error('Usage: bun vita/shaders.ts collect')
  const { nativeBuild, source: original } = JSON.parse(readFileSync(recipe, 'utf8'))
  const status = JSON.parse(readFileSync(join(share, 'pocket-vita', title, 'status.json'), 'utf8'))
  if (
    !/^[0-9a-f]{32}$/.test(nativeBuild) ||
    status.nativeBuild !== nativeBuild ||
    status.engine?.stage !== 'walking' ||
    status.error ||
    json(source()) !== json(original)
  )
    throw Error('Run the current shader compiler guest on Vita first')
  const files = Object.fromEntries(
    shaders.map((key) => [key, checked(readFileSync(join(share, 'edinburgh', nativeBuild + '-' + key + '.gxp')))]),
  )
  mkdirSync(bin, { recursive: true })
  for (const key of shaders) writeFileSync(join(bin, key + '.gxp'), files[key]!)
  writeFileSync(target, json({ source: original, compiled: hashes((key) => files[key]!) }))
  checkShaders()
  console.log('Collected and verified ' + shaders.length + ' GXP programs from ' + nativeBuild)
}
