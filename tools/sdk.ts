// The walk draws its street with a few modules of ThreeRT (walk/still.ts), in a browser too. This brings them along as
// `@threert/three`: from the commit that package.json names, or from the checkout that THREERT_DIR points at. Runs after
// every `npm install`. A native build takes all of ThreeRT from the checkout and does not look here.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import project from '../package.json' with { type: 'json' }

const root = join(import.meta.dirname, '..'), { repository, commit } = project.threert
// Outside node_modules, where Node does not run TypeScript. three is found from here as the walk's own, so there is one.
const copy = join(root, '.local/threert/three'), mark = join(root, '.local/threert/commit'), link = join(root, 'node_modules/@threert/three')
const parts = ['package.json', 'src']

function git(folder: string, ...args: string[]) {
  const { status, error } = spawnSync('git', ['-C', folder, ...args], { stdio: ['ignore', 'ignore', 'inherit'] })
  if (status !== 0) throw error ?? new Error(`git ${args[0]} failed. Point THREERT_DIR at a ThreeRT checkout to do without.`)
}

function take(from: string) {
  rmSync(copy, { recursive: true, force: true })
  for (const part of parts) cpSync(join(from, 'packages/three', part), join(copy, part), { recursive: true })
}

if (process.env.THREERT_DIR) {
  rmSync(mark, { force: true })
  take(resolve(process.env.THREERT_DIR))
} else if (!existsSync(mark) || readFileSync(mark, 'utf8') !== commit) {
  const fetched = join(root, '.local/threert/fetch')
  rmSync(fetched, { recursive: true, force: true })
  mkdirSync(fetched, { recursive: true })
  git(fetched, 'init', '-q')
  git(fetched, 'remote', 'add', 'origin', repository)
  // One commit without its files, then those of one folder.
  git(fetched, 'fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', commit)
  git(fetched, 'checkout', '-q', commit, '--', ...parts.map((part) => 'packages/three/' + part))
  take(fetched)
  rmSync(fetched, { recursive: true, force: true })
  writeFileSync(mark, commit)
}
mkdirSync(join(link, '..'), { recursive: true })
if (lstatSync(link, { throwIfNoEntry: false })) rmSync(link, { recursive: true })
symlinkSync(copy, link, 'junction')
