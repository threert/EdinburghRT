// Offline only. The walk loads self-contained GLBs, including under native
// JavaScriptCore where Draco, meshoptimizer and Python aren't available.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { hash } from '../character/glb.mjs'
import { finishes } from './finishes.mjs'
import { plates } from './plates.mjs'

const [folder] = process.argv.slice(2)
if (!folder) throw Error('Usage: node art/cars/import.mjs <model-directory>')
const sources = [
  {
    model: 'model-y', file: 'model-y-raw.glb', length: 4.7535,
    sha256: 'd8380ed10c558b3e943b4202efd8cf4141598aab5bf08ca97d66d923b0fcf612',
    credit: 'Tesla Model Y 2021 by 763468712, 2023 adaptation by BaiLiping (https://bailiping.com/tesla-model-y-2023/review.html)',
    source: 'https://sketchfab.com/3d-models/tesla-model-y-2021-c0a86cac582d4b33aba0fb1b1912d970',
  },
  {
    model: 'model-3', file: 'model-3.glb', length: 4.694,
    sha256: '78d13400b134a085b3a295935ca08d0eeec2a900e2b42060a4f188ac9e49f70f',
    credit: 'Tesla 2018 Model 3 by Ameer Studio, via jamesalmeida/tesla-infotainment',
    source: 'https://sketchfab.com/3d-models/tesla-2018-model-3-5ef9b845aaf44203b6d04e2c677e444f',
  },
]

// Only binary export needs FileReader in Node.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}

function simplify(indices, positions, normals, finish, modelY) {
  // Absolute error is in metres. Protect silhouettes, trim and optics.
  let ratio = modelY ? 0.042 : 0.08, error = 0.012
  if (finish === 'paint' || finish === 'window' || finish === 'roof') {
    ratio = modelY ? 0.204 : 0.35
    error = 0.0014
  } else if (finish === 'rubber') {
    ratio = modelY ? 0.032 : 0.48
    error = 0.0012
  } else if (finish === 'alloy' || finish === 'graphite') {
    ratio = 0.12
    error = 0.003
  } else if (['projector', 'running', 'tail', 'stop', 'lens', 'ruby', 'mirror'].includes(finish)) {
    ratio = modelY ? 0.055 : 0.3
    error = 0.0014
  }
  const target = Math.max(144, 3 * Math.floor((indices.length / 3) * ratio))
  if (target >= indices.length) return indices
  const weight = finish === 'paint' ? 0.024 : finish === 'trim' ? 0.01 : 0.003
  return MeshoptSimplifier.simplifyWithAttributes(
    indices, positions, 3, normals, 3, [weight, weight, weight], null, target, error,
    ['Permissive', 'Prune', 'ErrorAbsolute'],
  )[0]
}

// Wheel centres measured on the aligned tyre meshes. Model 3's front
// tyres were authored 6 mm clear of the road. Match the rear rolling radius.
function hub(modelY, part) {
  const left = part.endsWith('Left') ? 1 : -1
  const front = part.startsWith('front')
  return modelY
    ? new T.Vector3(left * 0.818 - 0.00032, 0.35604, front ? 1.50125 : -1.38875)
    : new T.Vector3(left * 0.83136 + 0.00023, 0.33906, front ? 1.55967 : -1.30039)
}

function bake(batches) {
  // Feed only the retained opaque vertices in assembled space. Glass
  // should neither darken the driver nor block light from the projectors.
  const opaque = batches.filter((b) => !b.finish.transparent)
  const geometry = mergeGeometries(opaque.map((b) => b.geometry))
  const { position, normal } = geometry.attributes
  const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength)
  const result = spawnSync(process.env.PYTHON || 'python3', [join(import.meta.dirname, 'bake.py')], {
    input: Buffer.concat([
      bytes(Uint32Array.of(position.count)),
      bytes(position.array),
      bytes(normal.array),
      bytes(Uint32Array.from(geometry.index.array)),
    ]),
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  if (result.status !== 0 || result.stdout.length !== position.count) throw result.error ?? Error('AO bake failed')
  let offset = 0
  for (const { geometry: g, finish } of opaque) {
    const color = new T.Uint8BufferAttribute(new Uint8Array(g.attributes.position.count * 4), 4, true)
    for (let i = 0; i < color.count; i++) {
      const light = 0.46 + 0.54 * result.stdout[offset++] / 255
      color.setXYZW(i, light, light, light, 1)
    }
    g.setAttribute('color', color)
    finish.vertexColors = true
  }
}

async function prepare(source) {
  const data = readFileSync(join(folder, source.file))
  if (hash(data) !== source.sha256) throw Error('Unexpected input ' + source.file)
  const modelY = source.model === 'model-y'
  const material = finishes(modelY)
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  loader.register((parser) => ({
    name: 'StreetFinishes',
    loadMaterial(index) {
      return Promise.resolve(new T.MeshStandardMaterial({ name: parser.json.materials[index].name }))
    },
  }))
  const { scene } = await loader.parseAsync(Uint8Array.from(data).buffer, '')
  const bounds = new T.Box3().setFromObject(scene, true)
  const centre = bounds.getCenter(new T.Vector3())
  const scale = source.length / (bounds.max.z - bounds.min.z)
  // Keep the GLB in metres, +Y up and +Z forward. The Model 3 faces -Z.
  const axis = modelY ? scale : -scale
  const align = new T.Matrix4().makeScale(axis, scale, axis)
  align.setPosition(-centre.x * axis, -bounds.min.y * scale, -centre.z * axis)
  const groups = new Map()
  scene.traverse((o) => {
    if (!o.isMesh) return
    const name = o.parent.name
    const finish = material(name, o.material.name)
    if (!finish) return
    const g = o.geometry, count = g.attributes.position.count
    const matrix = align.clone().multiply(o.matrixWorld)
    const normalMatrix = new T.Matrix3().getNormalMatrix(matrix)
    const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3)
    const v = new T.Vector3()
    for (let i = 0; i < count; i++) {
      v.fromBufferAttribute(g.attributes.position, i).applyMatrix4(matrix)
      if (name === 'wheels' && finish.name === 'rubber') {
        v.y = (v.y - 0.33906) * 1.01788 + 0.33906
        v.z = (v.z - 1.55967) * 1.01788 + 1.55967
      }
      v.toArray(positions, i * 3)
      v.fromBufferAttribute(g.attributes.normal, i).applyNormalMatrix(normalMatrix).toArray(normals, i * 3)
    }
    let indices = Uint32Array.from(g.index.array)
    if (name === 'Liftgate' && o.material.name === 'Satin black trim') {
      // Remove the US plate holder and its digits. These components are
      // disconnected from the trim around the hatch and rear camera.
      indices = indices.filter((_, k) => {
        const i = indices[k - k % 3] * 3
        return positions[i + 2] > -2.29 || positions[i + 1] > 0.92 || positions[i + 1] < 0.73
      })
    }
    if (matrix.determinant() < 0)
      for (let i = 0; i < indices.length; i += 3) [indices[i], indices[i + 2]] = [indices[i + 2], indices[i]]
    const reduced = simplify(indices, positions, normals, finish.name, modelY)
    // The sedan shares both sides of each axle in one mesh. Leave brake
    // calipers on the chassis, roll the rotors, aero covers and rims.
    const rolling = modelY ? /^(Wheel|Cover)|Rotor$/.test(name) : name.startsWith('wheels')
    const byPart = new Map()
    for (let i = 0; i < reduced.length; i += 3) {
      const p = reduced[i] * 3
      const part = rolling ? (positions[p + 2] > 0 ? 'front' : 'rear') + (positions[p] > 0 ? 'Left' : 'Right') : 'body'
      if (!byPart.has(part)) byPart.set(part, [])
      byPart.get(part).push(reduced[i], reduced[i + 1], reduced[i + 2])
    }
    for (const [part, ids] of byPart) {
      const index = Uint32Array.from(ids)
      const [remap, n] = MeshoptSimplifier.compactMesh(index)
      const geo = new T.BufferGeometry()
      const attr = () => new T.BufferAttribute(new Float32Array(n * 3), 3)
      const position = attr(), normal = attr()
      for (let i = 0; i < count; i++) {
        const j = remap[i]
        if (j === 0xffffffff) continue
        position.setXYZ(j, positions[3 * i], positions[3 * i + 1], positions[3 * i + 2])
        normal.setXYZ(j, normals[3 * i], normals[3 * i + 1], normals[3 * i + 2])
      }
      geo.setAttribute('position', position)
      geo.setAttribute('normal', normal)
      geo.setIndex(new T.BufferAttribute(index, 1))
      const key = part + '/' + finish.name
      if (!groups.has(key)) groups.set(key, { part, finish, geometries: [] })
      groups.get(key).geometries.push(geo)
    }
  })
  const merge = ({ part, finish, geometries }) => ({ part, finish, geometry: mergeGeometries(geometries) })
  const batches = Array.from(groups.values(), merge)
  if (modelY) {
    // Centre stop strip on the cabin side of the rear glass.
    const geometry = new T.BoxGeometry(0.39, 0.018, 0.018).translate(0, 1.45, -1.395)
    geometry.deleteAttribute('uv')
    batches.push({ part: 'body', finish: material('Liftgate', 'High stop lamp'), geometry })
  }
  bake(batches)
  batches.push(merge(plates(modelY)))
  const car = new T.Group()
  car.name = source.model
  let triangles = 0
  for (const { part, finish, geometry } of batches) {
    const mesh = new T.Mesh(geometry, finish)
    mesh.name = part + '-' + finish.name
    if (part === 'body') car.add(mesh)
    else {
      let wheel = car.getObjectByName(part)
      if (!wheel) {
        wheel = new T.Group()
        wheel.name = part
        wheel.position.copy(hub(modelY, part))
        car.add(wheel)
      }
      const { x, y, z } = wheel.position
      geometry.translate(-x, -y, -z)
      wheel.add(mesh)
    }
    triangles += geometry.index.count / 3
    console.log(mesh.name, geometry.index.count / 3)
  }
  const copyright = source.credit + ', CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ · ' +
    source.source + ' · EdinburghRT: simplified, re-shaded, AO baked and rigged for traffic.'
  const glb = await new GLTFExporter().parseAsync(car, { binary: true, copyright })
  writeFileSync(join(import.meta.dirname, '../../walk/scene/', source.model + '.bin'), Buffer.from(glb))
  console.log(source.model, triangles, 'triangles in', batches.length, 'meshes,', glb.byteLength, 'bytes')
}

await MeshoptSimplifier.ready
for (const source of sources) await prepare(source)
