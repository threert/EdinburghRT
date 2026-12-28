import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import shared from '../geometry/manifest.json' with { type: 'json' }
import walk from '../walk/geometry/manifest.json' with { type: 'json' }

const scene = { ...shared, ...walk }
// tools/light-scene.ts makes these of the others, and light.json; tools/still.ts makes still.bin, and still.json.
export const made = ['still.bin', 'light.bin', 'light-car.bin', 'light-people.bin', 'light-glass.bin', 'light-sight.bin', 'light-air.bin']

// Both packagers include the whole scene directory. A checkout can leave
// decoded models behind after their .br files disappear. Preserve unlisted
// binaries outside the package in case an artist is working on a new model.
export function setAsideUnlisted(root: string) {
  const folder = join(root, 'walk', 'scene')
  const extra = readdirSync(folder, { withFileTypes: true }).filter(
    (file) => file.isFile() && file.name.endsWith('.bin') && !Object.hasOwn(scene, file.name) && !made.includes(file.name),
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

/** Does something without the light street in the walk's folder, and puts it back. */
export function withoutLight<R>(root: string, act: () => R): R {
  const folder = join(root, 'walk', 'scene'), away = mkdtempSync(join(root, 'walk', '.light-'))
  const names = [...made, 'light.json', 'still.json'].filter((name) => existsSync(join(folder, name)))
  for (const name of names) renameSync(join(folder, name), join(away, name))
  try {
    return act()
  } finally {
    for (const name of names) renameSync(join(away, name), join(folder, name))
    rmSync(away, { recursive: true })
  }
}
