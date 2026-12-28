// The simplified street (quality.json) with the light that stands still in it (walk/still.ts): the whole street is prepared
// once (tools/prepare.ts), and this is the share for every device without room for the survey. Needs a ThreeRT checkout beside this one,
// or THREERT_DIR, and some 24 GB of memory. The next run uses what this one worked out.
//
//   node tools/still.ts [folder]     writes walk/scene/still.json and still.bin
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..'), sdk = resolve(process.env.THREERT_DIR ?? join(root, '../ThreeRT'))
const prepare = join(sdk, 'packages/three/src/prepare'), work = join(root, '.local/still'), out = resolve(process.argv[2] ?? join(root, 'walk/scene'))
if (!existsSync(join(prepare, 'prepare.ts'))) throw new Error('Point THREERT_DIR at a ThreeRT checkout.')
// Bytes for the street, bytes per corner and per index, how small a thing may be to be seen, and which lights stay apart. The
// walk moves its people and cars itself.
const share = { geometry: 370_000_000, vertex: 44, index: 4, radians: 0.00127, light: ['sky', { kind: 'lamps', of: ['arcade', 'street'] }, 'sun', 'sun-sent'], bodies: false }
// All of it is in memory at once, so the levels are few and the finest of them stay (PREPARE_GROWTH).
const node = (memory: number, ...args: string[]) => {
  const env = { ...process.env, THREERT_PREPARE: join(prepare, 'prepare.ts'), PREPARE_CACHE: process.env.PREPARE_CACHE ?? join(work, 'cache'), PREPARE_GROWTH: '2.2' }
  if (spawnSync(process.execPath, ['--no-warnings', `--max-old-space-size=${memory}`, ...args], { cwd: root, stdio: 'inherit', env }).status !== 0) process.exit(1)
}
mkdirSync(work, { recursive: true })
mkdirSync(out, { recursive: true })
node(24_000, 'tools/prepare.ts', work)
node(16_000, join(prepare, 'fit-file.ts'), join(work, 'prepared'), join(out, 'still'), JSON.stringify(share))
