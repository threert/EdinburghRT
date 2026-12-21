import { cpSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync, type SpawnSyncOptions } from 'node:child_process'
import { pruneDesktopCopies } from './walk-cache.ts'

const root = join(import.meta.dirname, '..')
const [action = '', ...args] = process.argv.slice(2)
const walk = action.startsWith('walk-')
const project = walk ? root : join(root, 'viewer')
const command = walk ? action.slice(5) : action
const output = join(root, walk ? 'dist-walk' : 'dist')
function run(program: string, argv: string[], options: SpawnSyncOptions) {
  const child = spawnSync(program, argv, { stdio: 'inherit', ...options })
  if (child.error) throw child.error
  process.exitCode = child.status ?? 1
}
if (command === 'build') {
  const sdk = resolve(
    args.find((arg) => !arg.startsWith('--')) ||
      process.env.THREERT_DIR ||
      (existsSync(join(root, '..', 'ThreeRT', 'cli')) ? join(root, '..', 'ThreeRT') : join(root, '..', 'engine')),
  )
  const cli = join(sdk, 'cli', 'threert.ts')
  if (!existsSync(cli))
    throw new Error(
      'Point THREERT_DIR at a ThreeRT checkout or pass its path to npm run build -- <path>. See README.md.',
    )
  run(
    process.execPath,
    [
      cli,
      'build',
      'desktop',
      '--renderer',
      'hybrid',
      '--project',
      project,
      '--out',
      output,
      // The walk and its packaged version share one rendering profile.
      ...(walk
        ? []
        : [
            '--entry', 'main.ts',
            '--assets', 'scene',
            '--effects', 'world',
            '--quality', 'medium',
            '--render-scale', '0.75',
            '--ray-sampling', 'sobol',
            '--denoiser', 'temporal',
          ]),
      ...args.filter((flag) => ['--js-only', '--with-dlss', '--with-fsr'].includes(flag)),
    ],
    { cwd: sdk },
  )
  if (walk && process.exitCode === 0) {
    pruneDesktopCopies(output)
    // Keep the walk guide, its comparisons and the credits usable offline.
    for (const path of [
      'WALK.md', 'docs/clearcoat.webp', 'docs/paving.webp', 'docs/first-pose.webp',
      'notices', 'art', 'walk/scene/surroundings.json',
    ])
      cpSync(join(root, path), join(output, path), { recursive: true, filter: (p) => !p.endsWith('__pycache__') })
    cpSync(join(sdk, 'THIRD_PARTY_NOTICES.md'), join(output, 'notices', 'ThreeRT-components.md'))
  }
} else if (command === 'start') {
  const exe = join(output, process.platform === 'win32' ? 'threert-hybrid.exe' : 'threert-hybrid')
  if (!existsSync(exe))
    throw new Error('Build the native viewer first with npm run ' + (walk ? 'build' : 'classic:build') + '.')
  const env: NodeJS.ProcessEnv = { ...process.env, THREERT_HWRT: process.env.THREERT_HWRT ?? '1' }
  if (walk) {
    env.THREERT_WINDOW_TITLE ??= 'Edinburgh Walk  |  After the Rain'
    env.THREERT_RT_UPDATE ??= 'all'
  }
  if (process.platform === 'win32') env.WGPU_BACKEND ??= 'vulkan'
  run(exe, ['--window', '--size', '1280x720', ...args], { cwd: output, env })
} else throw new Error('Expected build or start')
