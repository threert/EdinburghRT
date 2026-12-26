// Tree shake WebGPU, glTF and the DOM at the platform edge, retaining the
// shipped controller, traffic, pedestrian routes and solar time as source.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve, basename } from 'node:path'
import { stripTypeScriptTypes } from 'node:module'
import { rollup } from 'rollup'
const root = resolve(import.meta.dirname, '../..')
const dir = resolve(root, 'out/vita/aot')
mkdirSync(dir, { recursive: true })
const slash = (p) => p.replaceAll('\\', '/')
const threeMath = slash(resolve(root, 'node_modules/three/src/math/MathUtils.js'))
const bundle = await rollup({
  input: resolve(import.meta.dirname, 'game.ts'),
  external: ['node:wasi'],
  treeshake: { moduleSideEffects: false },
  plugins: [
    {
      name: 'vita-controller',
      resolveId(id, importer) {
        if (id.endsWith('/wasi.ts')) return { id: 'node:wasi', external: true }
        if (id === 'three/webgpu') return 'vita:math'
        if (id === 'three/tsl') return 'vita:tsl'
        if (!importer || !id.startsWith('.')) return null
        return resolve(dirname(importer), id)
      },
      load(id) {
        if (id === 'vita:math')
          return `
        import { lerp, smoothstep, clamp } from '${threeMath}'
        export const MathUtils = { lerp, smoothstep, clamp }
        // play.ts returns the final transform. The handheld applies it in
        // GXM instead of constructing the second set of Three.js matrices.
        export class PerspectiveCamera {
          constructor(fov,aspect) {
            this.fov=fov
            this.aspect=aspect
            this.rotation={ set() {} }
            this.position={ set() {} }
          }
          updateProjectionMatrix() {}
        }
        export class Vector3 {
          set(x,y,z) { this.x=x; this.y=y; this.z=z; return this }
          normalize() {
            const length=Math.hypot(this.x,this.y,this.z)||1
            return this.set(this.x/length,this.y/length,this.z/length)
          }
        }`
        if (id === 'vita:tsl')
          return 'export const equirectUV=0,mix=0,positionWorldDirection=0,smoothstep=0,texture=0,uniform=0'
        if (slash(id).endsWith('/walk/scene.ts')) {
          const origin = readFileSync(id, 'utf8').match(/^export const origin = \[.*?\]/m)
          if (!origin) throw Error('Survey origin missing')
          return origin[0]
        }
        // The driving model needs each car's dimensions, not its mesh.
        if (slash(id).endsWith('/walk/vehicle.ts')) {
          const specs = readFileSync(id, 'utf8').match(/^const modelY = [\s\S]*?(?=^export type Vehicle )/m)
          if (!specs || !/pearlWhite/.test(specs[0])) throw Error('Vehicle dimensions missing')
          return stripTypeScriptTypes(specs[0]) + '\nexport const loadCars=0'
        }
        if (id.endsWith('.ts')) return stripTypeScriptTypes(readFileSync(id, 'utf8'))
      },
    },
  ],
  onwarn(w, warn) {
    if (w.code === 'MISSING_EXPORT' && w.exporter === 'vita:math') return
    warn(w)
  },
})
const {
  output: [result],
} = await bundle.generate({ format: 'es', generatedCode: 'es2015' })
const inputs = Object.keys(result.modules).map((p) => basename(p))
for (const name of [
  'play',
  'promenade',
  'forecast',
  'daylight',
  'gait',
  'traffic',
  'footpath',
  'sticks',
  'close-grade',
  'locomotion',
])
  if (!inputs.includes(name + '.ts')) throw Error('Missing gameplay module ' + name)
if (/^import (?!.*['"]node:wasi)/m.test(result.code)) throw Error('Unresolved imports')
writeFileSync(resolve(dir, 'walk.js'), result.code)
console.log('Bundled', result.code.length, 'bytes from', inputs.join(', '))
