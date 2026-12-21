import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import shared from '../geometry/manifest.json' with { type: 'json' }
import walk from '../walk/geometry/manifest.json' with { type: 'json' }

const scene = { ...shared, ...walk }

// Both packagers include the whole scene directory. A checkout can leave
// decoded models behind after their .br files disappear. Preserve unlisted
// binaries outside the package in case an artist is working on a new model.
export function setAsideUnlisted(root: string) {
  const folder = join(root, 'walk', 'scene')
  const extra = readdirSync(folder, { withFileTypes: true }).filter(
    (file) => file.isFile() && file.name.endsWith('.bin') && !Object.hasOwn(scene, file.name),
  )
  if (!extra.length) return
  const out = join(root, 'out')
  mkdirSync(out, { recursive: true })
  const backup = mkdtempSync(join(out, 'unlisted-'))
  for (const file of extra) renameSync(join(folder, file.name), join(backup, file.name))
  return backup
}

// The desktop SDK reuses content-addressed files across builds. Only drop
// verified, obsolete copies after the new bundle has been written.
export function pruneDesktopCopies(output: string) {
  const folder = join(output, '_assets')
  if (!lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) return
  const active = new Set(Object.values(scene).map((file) => file.sha256))
  const bundle = readFileSync(join(output, 'sample.js'), 'utf8')
  for (const file of readdirSync(folder, { withFileTypes: true })) {
    const id = file.name
    if (!file.isFile() || !/^[a-f0-9]{64}$/.test(id) || active.has(id) || bundle.includes(id)) continue
    const path = join(folder, id)
    if (createHash('sha256').update(readFileSync(path)).digest('hex') === id) unlinkSync(path)
  }
}
