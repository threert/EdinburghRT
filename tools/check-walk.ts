import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { looks } from './walk-reference.ts'

const root = join(import.meta.dirname, '..')
const sdk = resolve(
  process.env.THREERT_DIR ??
    (existsSync(join(root, '..', 'ThreeRT', 'cli')) ? join(root, '..', 'ThreeRT') : join(root, '..', 'engine')),
)
const hybrid = resolve(
  process.env.THREERT_HOST ??
    join(root, 'dist-walk', process.platform === 'win32' ? 'threert-hybrid.exe' : 'threert-hybrid'),
)
const built =
  process.platform === 'win32'
    ? join(sdk, 'out/path/threert-path-sample.exe')
    : join(resolve(sdk, 'path', process.env.CARGO_TARGET_DIR ?? 'target'), 'release/threert-path-sample')
const path = resolve(process.env.THREERT_PATH_HOST ?? built)
const { build } = createRequire(join(sdk, 'package.json'))('esbuild') as {
  build(options: Record<string, unknown>): Promise<void>
}
const three = join(sdk, 'node_modules', 'three')
const args = process.argv.slice(2)
const requested = args.filter((n) => !n.startsWith('--'))
const withPath = args.includes('--path') || args.includes('--path-only')
const withHybrid = !args.includes('--path-only')
const passes = args.includes('--both') ? ['hybrid', 'resolved'] : [args.includes('--resolved') ? 'resolved' : 'hybrid']
const samples = Number(process.env.THREERT_REFERENCE_SPP ?? 96)
const size = process.env.THREERT_REFERENCE_SIZE ?? '640x360'
assert.ok(Number.isSafeInteger(samples) && samples >= 1)
assert.match(size, /^[1-9]\d*x[1-9]\d*$/)
assert.ok(!withPath || existsSync(path), 'Set THREERT_PATH_HOST to the path tracer executable.')
assert.ok(!withHybrid || existsSync(hybrid), 'Set THREERT_HOST to the hybrid executable.')
for (const name of requested)
  assert.ok(
    looks.some((look) => look.name === name),
    'Unknown view ' + name,
  )
const list = looks.filter(({ name }) => !requested.length || requested.includes(name))
const out = join(root, 'out', 'walk-reference', size)
mkdirSync(out, { recursive: true })
function run(cmd: string, argv: string[], log: string, cwd = sdk) {
  const item = spawnSync(cmd, argv, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 1820000,
    env: { ...process.env, THREERT_HWRT: '1', THREERT_RT_UPDATE: 'all', THREERT_STORAGE_DIR: join(out, 'cache') },
  })
  if (item.error) throw item.error
  const text = item.stdout + item.stderr
  writeFileSync(join(out, log + '.log'), text)
  assert.equal(item.status, 0, text.slice(-1000))
  assert.doesNotMatch(text, /validation error|panicked|\[error\]/i)
  return text
}
const app = join(out, 'app')
if (withHybrid)
  run(
    process.execPath,
    [
      'tools/build.ts',
      '--renderer',
      'hybrid',
      '--js-only',
      '--entry',
      join(root, 'walk/walk-hybrid.ts'),
      '--assets',
      join(root, 'walk/scene'),
      '--out',
      app,
      '--effects',
      'world',
      '--quality',
      'performance',
      '--shadow-lights',
      '11',
      '--reflection-samples',
      '4',
      '--bounces',
      '1',
      '--render-scale',
      '1',
      '--diffuse-bounces',
      '1',
      '--ray-sampling',
      'sobol',
      '--coverage-repair',
      '--denoiser',
      'temporal',
    ],
    'build',
  )
const runtime = join(out, 'path-runtime.js')
if (withPath)
  await build({
    entryPoints: [join(sdk, 'path/js/index.ts')],
    bundle: true,
    platform: 'neutral',
    format: 'iife',
    target: 'es2022',
    outfile: runtime,
  })
function inputs(text: string) {
  const match = text.match(/fixed inputs (\{[^\n\r]+\})/)
  assert.ok(match, text.slice(-800))
  return JSON.parse(match[1]!)
}
for (const look of list) {
  const { name } = look
  let actual
  if (withHybrid)
    for (const mode of passes) {
      const file = join(out, name + '-' + mode + '.png')
      rmSync(file, { force: true })
      const script = join(app, 'compare.js')
      writeFileSync(
        script,
        'globalThis.walkReference=' +
          JSON.stringify(name) +
          ';globalThis.resolveReference=' +
          String(mode === 'resolved') +
          ';\n' +
          readFileSync(join(app, 'sample.js'), 'utf8'),
      )
      const log = run(
        hybrid,
        [
          '--live',
          '--runtime',
          join(app, 'runtime.js'),
          '--script',
          script,
          '--shot',
          file,
          '--frames',
          '56',
          '--size',
          size,
          '--timeout',
          '420',
        ],
        name + '-' + mode,
        app,
      )
      assert.ok(log.includes('hybrid pass') && log.includes('frames=56 ') && existsSync(file), log.slice(-800))
      const fixed = inputs(log)
      if (actual) assert.deepEqual(actual, fixed)
      actual = fixed
      console.log('Hybrid', mode, name)
    }
  if (withPath) {
    const script = join(out, 'path-view.js')
    const contents =
      'import {PathTracedRenderer} from "@threert/three/tsl";import {renderPhoto} from ' +
      JSON.stringify(join(root, 'tools/walk-reference.ts')) +
      ';renderPhoto(new PathTracedRenderer(),' +
      JSON.stringify(name) +
      ').catch(e=>{console.error(e,e.stack);__native.sys.exit(1)})'
    await build({
      stdin: { loader: 'ts', resolveDir: sdk, contents },
      bundle: true,
      outfile: script,
      target: 'es2022',
      alias: {
        'three/addons': join(three, 'examples/jsm'),
        three: join(three, 'build/three.module.js'),
        'three/webgpu': join(three, 'build/three.webgpu.js'),
        'three/tsl': join(three, 'build/three.tsl.js'),
      },
    })
    const file = join(out, name + '-path.png')
    rmSync(file, { force: true })
    const log = run(
      path,
      [
        '--runtime',
        runtime,
        '--script',
        script,
        '--assets',
        join(root, 'walk'),
        '--presets',
        join(sdk, 'presets'),
        '--shot',
        file,
        '--size',
        size,
        '--frames',
        '1',
        '--spp',
        '1',
        '--reference-spp',
        String(samples),
        '--bounces',
        '4',
        '--scale',
        '1',
        '--timeout',
        '1800',
      ],
      name + '-path',
    )
    assert.ok(existsSync(file) && log.includes('offline reference spp=' + samples + ' denoiser=off'), log.slice(-800))
    assert.doesNotMatch(log, /not compiled|could not be compiled|the standard material shows/i)
    const expected = inputs(log)
    if (actual) assert.deepEqual(actual, expected)
    console.log('Path', name, samples + ' spp')
  }
}
console.log(out)
