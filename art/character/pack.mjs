// Rebuild the read-only geometry file. Textures stay exactly as released.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { brotliCompressSync, constants } from 'node:zlib'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const data = resolve(root, 'walk/scene')
const file = resolve(root, 'walk/geometry/manifest.json')
const manifest = JSON.parse(readFileSync(file, 'utf8'))
for (const name of readdirSync(data).filter((n) =>
  /^(?:(?:space-marine|business-woman|teacher|man-in-t-shirt|fisherman|model-y-performance-v2)\.bin$|surroundings\.json$|fronts\.jpg$)/.test(n),
)) {
  const buf = readFileSync(resolve(data, name))
  if (name.endsWith('.bin')) {
    writeFileSync(
      resolve(root, 'walk/geometry', name + '.br'),
      brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 7 } }),
    )
  }
  manifest[name] = { bytes: buf.byteLength, sha256: createHash('sha256').update(buf).digest('hex') }
}
writeFileSync(
  file,
  JSON.stringify(
    Object.fromEntries(
      Object.keys(manifest)
        .sort()
        .map((k) => [k, manifest[k]]),
    ),
    null,
    2,
  ) + '\n',
)
