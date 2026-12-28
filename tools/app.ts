// The walk as an app of its own: a tap opens the street. ThreeRT makes it, and what follows goes to its command line:
//
//   npm run app -- run <platform> …        (cli/README.md in ThreeRT has the platforms and what each needs)
//
// This only brings the files that such an app carries.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { getLight } from './light-files.ts'

const root = resolve(import.meta.dirname, '..'), cli = join(resolve(process.env.THREERT_DIR ?? join(root, '../ThreeRT')), 'cli/threert.ts')
if (!existsSync(cli)) throw new Error('Point THREERT_DIR at a ThreeRT checkout.')
await getLight()
const { status } = spawnSync(process.execPath, [cli, ...process.argv.slice(2), '--project', root], { cwd: root, stdio: 'inherit' })
process.exitCode = status ?? 1
