// Prepare the Showroom cars offline. The walk needs only its existing GLB
// reader, including in native JavaScriptCore without a Meshopt decoder.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { hash } from '../character/glb.mjs'
import { finishes } from './finishes.mjs'
import { plates } from './plates.mjs'

const [folder] = process.argv.slice(2)
if (!folder) throw Error('Usage: node art/cars/import.mjs <showroom/public/models>')
const sources = [
  {
    model: 'aventador', file: 'aventador-lp700', length: 4.78,
    glb: '9d7c859612fe6a9c7578128bf6d5801096a38b3ad8d66bcb2e6e4c0da45d95c7',
    ao: 'e19439e8fa1b67f38d843b5b26ece18b47a629073bc05a2ae155743fcf35b625',
  },
  {
    model: 'centenario', file: 'roadster', length: 4.98,
    glb: '65eb5c8175b8a32c99d986e05ab98e2215eb49f08ad3737a7c0608d61dd664a5',
    ao: '8841e186b1c1ee1e4bfec2563b3f1576bd864be3f606ec530a433dc8e145bc6b',
  },
]
function input(source, extension) {
  const file = join(folder, source.file + '.' + extension)
  const data = readFileSync(file)
  if (hash(data) !== source[extension]) throw Error('Unexpected Showroom file ' + file)
  return data
}

// Only binary export needs FileReader in Node.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}

function simplify(indices, positions, normals, finish, name, roadster) {
  // Preserve panel seams and optics. Spend fewer triangles on tread,
  // honeycomb and cockpit details. Absolute error is measured in metres.
  let ratio = 0.14, error = 0.011
  if (finish === 'paint' || finish === 'window') {
    ratio = roadster ? 1 : 0.42
    error = 0.0016
  } else if (finish === 'rubber') {
    ratio = 0.05
    error = 0.003
  } else if (finish === 'alloy' || name === 'CRBN_JANTE') {
    ratio = 0.14
    error = 0.003
  } else if (name.endsWith('_mesh')) {
    ratio = 0.04
    error = 0.025
  } else if (['projector', 'running', 'tail', 'stop', 'lens', 'mirror'].includes(finish)) {
    ratio = 0.4
    error = 0.001
  }
  const target = Math.max(360, 3 * Math.floor((indices.length / 3) * ratio))
  if (target >= indices.length) return indices
  return MeshoptSimplifier.simplifyWithAttributes(
    indices, positions, 3, normals, 3, [0.003, 0.003, 0.003], null, target, error,
    ['Permissive', 'Prune', 'ErrorAbsolute'],
  )[0]
}

// Brake calipers stay on the body. In the Roadster export the wheel parts
// for the left and right ends of each axle share object IDs.
function rotates(roadster, id, name) {
  if (roadster) return (id >= 4 && id <= 10) || (id >= 14 && id <= 21) || id === 23
  return ['tyre', 'wheel_rim', 'brake_disc', 'brake_disc_bell'].includes(name) || [44, 53, 134].includes(id)
}

// Measured [forward, left, height, steering] in metres and radians. The
// Roadster front wheels have unequal steering angles and sit 23 mm above the rear pair.
function hub(roadster, part) {
  const left = part.endsWith('Left'), front = part.startsWith('front')
  const s = left ? 1 : -1
  if (roadster) {
    if (!front) return [-1.46512, s * 0.84796, 0.37747, 0]
    return left ? [1.24026, 0.85422, 0.36288, 0.40143] : [1.21371, -0.86191, 0.36288, 0.35256]
  }
  return front ? [1.26222, s * 0.85655 + 0.00289, 0.33466, 0] : [-1.45679, s * 0.8747 + 0.00289, 0.35572, 0]
}

// Back the open side intakes with the outline of the original honeycomb.
// Otherwise the removed cells expose the street through the wheel wells.
function intake(points) {
  const g = new ConvexGeometry(points)
  const n = g.attributes.position.count
  g.setIndex(Array.from({ length: n }, (_, i) => i))
  const color = new T.Uint8BufferAttribute(new Uint8Array(n * 4), 4, true)
  for (let i = 0; i < n; i++) color.setXYZW(i, 0.46, 0.46, 0.46, 1)
  g.setAttribute('color', color)
  return g
}

async function prepare(source) {
  const roadster = source.model === 'centenario'
  const material = finishes(roadster)
  const ao = input(source, 'ao')
  // Read geometry, normals and material identifiers only. In particular,
  // avoid decoding the Roadster's 4K studio maps into the street package.
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  loader.register((parser) => ({
    name: 'StreetFinishes',
    loadMaterial(index) {
      return Promise.resolve(new T.MeshStandardMaterial({ name: parser.json.materials[index].name }))
    },
  }))
  const { scene, asset } = await loader.parseAsync(Uint8Array.from(input(source, 'glb')).buffer, '')
  const bounds = new T.Box3().setFromObject(scene, true)
  const centre = bounds.getCenter(new T.Vector3())
  const scale = source.length / (bounds.max.z - bounds.min.z)
  const align = new T.Matrix4().makeScale(scale, scale, scale)
  align.setPosition(-centre.x * scale, -bounds.min.y * scale, -centre.z * scale)
  const level = new T.Matrix4()
  if (roadster) level.makeRotationX(0.00868).setPosition(0, -0.01272, 0)
  // Keep the GLB in metres, +Y up, +Z forward. All wheel children are
  // relative to the spindle. Brake calipers stay with the chassis.
  const car = new T.Group()
  car.name = source.model
  const batches = new Map()
  const intakes = [[], []]
  let offset = 0
  scene.traverse((o) => {
    if (!o.isMesh) return
    const id = Number(o.name.replace('Object_', ''))
    const name = o.material.name
    const finish = material(name, id)
    const g = o.geometry, count = g.attributes.position.count
    const matrix = align.clone().multiply(o.matrixWorld)
    const normalMatrix = new T.Matrix3().getNormalMatrix(matrix)
    const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3)
    const v = new T.Vector3()
    for (let i = 0; i < count; i++) {
      v.fromBufferAttribute(g.attributes.position, i).applyMatrix4(matrix)
      if (!roadster && name === 'grille_mesh' && v.z > -1.1) intakes[Number(v.x > 0)].push(v.clone())
      // Tuck the interior lining inside the right-hand door skin.
      if (roadster && [33, 41, 45].includes(id) && v.z > 0.47 && v.z < 0.65 && v.y > 0.34 && v.y < 0.71)
        v.x = Math.max(v.x, id === 45 ? -0.915 : -0.935)
      v.toArray(positions, i * 3)
      v.fromBufferAttribute(g.attributes.normal, i).applyNormalMatrix(normalMatrix).toArray(normals, i * 3)
    }
    const indices = Uint32Array.from(g.index.array)
    if (matrix.determinant() < 0)
      for (let i = 0; i < indices.length; i += 3) [indices[i], indices[i + 2]] = [indices[i + 2], indices[i]]
    const reduced = simplify(indices, positions, normals, finish.name, name, roadster)
    const rolling = rotates(roadster, id, name)
    const byPart = new Map()
    for (let i = 0; i < reduced.length; i += 3) {
      const p = reduced[i] * 3
      const group = rolling ? (positions[p + 2] > 0 ? 'front' : 'rear') + (positions[p] > 0 ? 'Left' : 'Right') : 'body'
      if (!byPart.has(group)) byPart.set(group, [])
      byPart.get(group).push(reduced[i], reduced[i + 1], reduced[i + 2])
    }
    for (const [part, ids] of byPart) {
      const index = Uint32Array.from(ids)
      const [remap, n] = MeshoptSimplifier.compactMesh(index)
      const geo = new T.BufferGeometry()
      const attr = () => new T.BufferAttribute(new Float32Array(n * 3), 3)
      const position = attr(), normal = attr()
      const color = new T.Uint8BufferAttribute(new Uint8Array(n * 4), 4, true)
      for (let i = 0; i < count; i++) {
        const j = remap[i]
        if (j === 0xffffffff) continue
        position.setXYZ(j, positions[3 * i], positions[3 * i + 1], positions[3 * i + 2])
        normal.setXYZ(j, normals[3 * i], normals[3 * i + 1], normals[3 * i + 2])
        const shade = 0.46 + 0.54 * ao[offset + i] / 255
        color.setXYZW(j, shade, shade, shade, 1)
      }
      geo.setAttribute('position', position)
      geo.setAttribute('normal', normal)
      if (!finish.transparent) {
        geo.setAttribute('color', color)
        finish.vertexColors = true
      }
      geo.setIndex(new T.BufferAttribute(index, 1))
      if (rolling) {
        const [x, y, z, turn] = hub(roadster, part)
        geo.translate(-y, -z, -x).rotateY(-turn)
        if (!car.getObjectByName(part)) {
          const wheel = new T.Group()
          wheel.name = part
          if (roadster && part.startsWith('front')) wheel.position.set(Math.sign(y) * 0.858, 0.33952, 1.23)
          else wheel.position.set(y, z, x).applyMatrix4(level)
          car.add(wheel)
        }
      } else geo.applyMatrix4(level)
      const key = part + '/' + finish.name
      if (!batches.has(key)) batches.set(key, { part, finish, geometries: [] })
      batches.get(key).geometries.push(geo)
    }
    offset += count
  })
  if (ao.byteLength !== offset) throw Error('Occlusion data does not match the model')
  if (!roadster) batches.get('body/trim').geometries.push(...intakes.map(intake))
  batches.set('body/plates', plates(roadster))
  let triangles = 0
  for (const { part, finish, geometries } of batches.values()) {
    const geometry = mergeGeometries(geometries)
    const mesh = new T.Mesh(geometry, finish)
    mesh.name = part + '-' + finish.name
    const parent = part === 'body' ? car : car.getObjectByName(part)
    parent.add(mesh)
    triangles += geometry.index.count / 3
    console.log(mesh.name, geometry.index.count / 3)
  }
  const copyright = asset.extras.title + ' by ' + asset.extras.author + ', CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ · ' +
    asset.extras.source + ' · Adapted via jeantimex/showroom for EdinburghRT: simplified, re-shaded and rigged for traffic.'
  const glb = await new GLTFExporter().parseAsync(car, { binary: true, copyright })
  writeFileSync(join(import.meta.dirname, '../../walk/scene/', source.model + '.bin'), Buffer.from(glb))
  console.log(source.model, triangles, 'triangles in', batches.size, 'meshes,', glb.byteLength, 'bytes')
}

await MeshoptSimplifier.ready
for (const source of sources) await prepare(source)
