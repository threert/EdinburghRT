// Never glob the build directory. Interrupted cooks and older mesh splits
// must not leak extra files into app0 or into the development container.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { root, out } from './paths.ts'

export const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
export const json = (data: unknown) => JSON.stringify(data, null, 2) + '\n'

export function assets() {
  const inventory = JSON.parse(readFileSync(join(out, 'assets.json'), 'utf8'))
  if (
    inventory.version !== 2 ||
    inventory.walk !== sha256(readFileSync(join(root, 'walk/geometry/manifest.json'))) ||
    inventory.scene !== sha256(readFileSync(join(root, 'geometry/manifest.json')))
  )
    throw Error('Scene changed. Re-run the Vita cook.')
  const files = [
    'edrt-textures.bin',
    'edrt-paths.bin',
    'edrt-ground.bin',
    'edrt-actors.bin',
    'edrt-cloth.bin',
    'edrt-district.bin',
    'edrt-light.bin',
    'edrt-rigid.bin',
    ...[1, 2, 3, 4].map((i) => 'edrt-rig' + i + '.bin'),
  ]
  for (const [label, kind, magic] of [
    ['views', 'index', 'EVW1'],
    ['air', 'aerial', 'EAV1'],
    ['city', 'mesh', 'ECT2'],
  ]) {
    const name = 'edrt-' + label + '.bin'
    const bytes = readFileSync(join(out, name))
    const count = bytes.readUInt32LE(8)
    if (bytes.toString('ascii', 0, 4) !== magic || count < 1 || count > 16) throw Error('Bad header in ' + name)
    for (let i = 0; i < count; i++) files.push('edrt-' + kind + i + '.bin')
    files.push(name)
  }
  if (Object.keys(inventory.files).length !== files.length) throw Error('Unexpected inventory size')
  for (const name of files) {
    const { bytes, sha256: digest } = inventory.files[name]
    const blob = readFileSync(join(out, name))
    if (name === 'edrt-ground.bin' && blob.toString('ascii', 0, 4) !== 'EGR2')
      throw Error('Missing building interiors. Re-run the Vita cook.')
    if (blob.byteLength !== bytes || sha256(blob) !== digest) throw Error('Asset mismatch in ' + name)
  }
  return files
}
