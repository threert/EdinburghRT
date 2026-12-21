// Only storage is compressed. Restore the exact bytes used by Three.js and by ThreeRT.
import { createHash } from 'node:crypto'
import { constants, copyFileSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { brotliDecompressSync } from 'node:zlib'
import shared from '../geometry/manifest.json' with { type: 'json' }
import manifest from '../walk/geometry/manifest.json' with { type: 'json' }
import { setAsideUnlisted } from './walk-cache.ts'

const root = join(import.meta.dirname, '..')
const data = join(root, 'walk', 'geometry')
const assets = join(root, 'walk', 'scene')
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
// Keep the original viewer directory and published manifest independent.
// The SDK takes a single asset folder, so clone the verified common files
// before restoring the walking edition's own geometry.
for (const [name, info] of Object.entries(shared)) {
  if (!/^[a-z0-9-]+\.(?:bin|jpg|json)$/.test(name) || Object.hasOwn(manifest, name))
    throw Error('Unexpected shared asset ' + name)
  const target = join(assets, name)
  if (existsSync(target) && hash(readFileSync(target)) === info.sha256) continue
  copyFileSync(join(root, 'viewer', 'scene', name), target + '.part', constants.COPYFILE_FICLONE)
  if (hash(readFileSync(target + '.part')) !== info.sha256) throw Error('Run npm run scene before preparing Walk')
  renameSync(target + '.part', target)
}
let restored = 0,
  total = 0
for (const [name, { bytes, sha256 }] of Object.entries(manifest)) {
  if (!/^[a-z0-9-]+\.(?:bin|jpg|png|json)$/.test(name)) throw new Error('Unexpected asset name ' + name)
  const file = join(assets, name)
  total += bytes
  if (existsSync(file) && hash(readFileSync(file)) === sha256) continue
  if (!name.endsWith('.bin')) throw new Error('Missing or modified scene asset: ' + name)
  const unpacked = brotliDecompressSync(readFileSync(join(data, name + '.br')), {
    maxOutputLength: bytes,
  })
  if (unpacked.length !== bytes || hash(unpacked) !== sha256) throw new Error('Geometry checksum mismatch for ' + name)
  writeFileSync(file + '.part', unpacked)
  renameSync(file + '.part', file)
  restored++
}
const backup = setAsideUnlisted(root)
if (backup) console.log('Moved unlisted scene binaries to ' + backup)
console.log(
  'Walk assets ready. Verified ' +
    Object.keys(manifest).length +
    ' files (' +
    (total / 1048576).toFixed(1) +
    ' MiB). Restored ' +
    restored +
    '.',
)
