// Convert the Model Y once for both cars. The game needs neither Meshopt,
// a WebGL context, nor a fetch from the upstream repository.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { hash } from '../character/glb.mjs'
import { finishFor } from './finishes.mjs'
import { lettering } from './plates.mjs'

const folder = process.argv[2]
if (!folder) throw Error('Usage: node art/cars/import.mjs <model-directory>')
function checked(name, expected) {
  const data = readFileSync(join(folder, name))
  if (hash(data) !== expected) throw Error('Unexpected Showroom input ' + name)
  return data
}
const source = checked('model-y.glb', '531e4f4532609dacb1bdc9059cee3003323dd0f61bf6b0fa37ee35d9b27c52ea')
const ao = checked('model-y.ao', '98cdde9888449e0b908c21b6033cae3a5fb7e24b165a85b0fca1c9a190eca874')
checked('panel-normals.mjs', '6fde809808a90de654ccc73de6ae14e8120c76a1a1561bef67819d8de8a03bee')
const { refineModelY } = await import(pathToFileURL(join(folder, 'panel-normals.mjs')).href)

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
// Load decoded geometry without the source rotor texture. The street uses a
// brushed disc finish and the Showroom panel pass only needs the pane flag.
loader.register((parser) => ({
  name: 'StreetFinishes',
  async loadMaterial(index) {
    const name = parser.json.materials[index].name
    const material = new T.MeshStandardMaterial({ name })
    material.userData.pane = name === 'glass_base' || name === 'Material_2125773440'
    return material
  },
}))
const { scene } = await loader.parseAsync(Uint8Array.from(source).buffer, '')
const frame = new T.Group()
frame.rotation.y = Math.PI
frame.add(scene)
const box = new T.Box3().setFromObject(frame, true)
const scale = 4.79 / (box.max.z - box.min.z)
const centre = box.getCenter(new T.Vector3())
frame.scale.setScalar(scale)
frame.position.set(-centre.x, -box.min.y, -centre.z).multiplyScalar(scale)
// Match tools/bake.mjs exactly before splitting any vertices or triangles.
refineModelY(frame)
frame.updateMatrixWorld(true)

// Centres measured on the two tyre treads after Showroom's panel correction.
// The original wheels are axle pairs. Each side gets an independent spindle.
function hub(part) {
  const sign = part.endsWith('Left') ? 1 : -1
  return new T.Vector3(sign * 0.80428, 0.36868, part.startsWith('front') ? 1.48295 : -1.42471)
}

const batches = new Map()
let offset = 0
const p = new T.Vector3(), n = new T.Vector3()
function collect(mesh, finish, part, indices) {
  const { position, normal } = mesh.geometry.attributes
  const rotation = new T.Matrix3().getNormalMatrix(mesh.matrixWorld)
  const geo = new T.BufferGeometry()
  const ids = new Map(), points = [], normals = [], colors = [], coords = []
  const rolling = part !== 'body'
  const pivot = rolling && hub(part)
  const tint = new T.Color()
  geo.setIndex(indices.map((id) => {
    if (ids.has(id)) return ids.get(id)
    const row = ids.size
    ids.set(id, row)
    p.fromBufferAttribute(position, id).applyMatrix4(mesh.matrixWorld)
    n.fromBufferAttribute(normal, id).applyNormalMatrix(rotation)
    if (rolling) p.sub(pivot)
    points.push(p.x, p.y, p.z)
    normals.push(n.x, n.y, n.z)
    // Account for all vertices, including glazing. Avoid multiplying the full
    // studio occlusion into direct sunlight and the street's ray-traced GI.
    const light = finish.transparent ? 1 : 0.38 + 0.62 * ao[offset + id] / 255
    if (finish.name === 'plates') tint.set(p.z > 0 ? 0xf3f5f2 : 0xffc538)
    else tint.set(0xffffff)
    colors.push(tint.r * light, tint.g * light, tint.b * light, 1)
    if (finish.name === 'badge') coords.push((-p.x - 0.433) / 0.112, (p.y - 0.776) / 0.049)
    if (finish.name === 'recess') coords.push(Math.abs(p.x) / 0.8, (p.y - 1) / 0.14)
    if (finish.name === 'projector') coords.push((Math.abs(p.x) - 0.778) / 0.081 + 0.5, (p.y - 0.641) / 0.05 + 0.5)
    return row
  }))
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geo.setAttribute('color', new T.Uint8BufferAttribute(colors.map((v) => Math.round(v * 255)), 4, true))
  if (coords.length) geo.setAttribute('uv', new T.Float32BufferAttribute(coords, 2))
  finish.vertexColors = true
  const key = part + '-' + finish.name
  if (!batches.has(key)) batches.set(key, { part, finish, geometries: [] })
  // Preserve the crisp machined edges of the spokes, as in Showroom.
  const creased = /^wheels.*_mesh_[27]$/.test(mesh.name)
  batches.get(key).geometries.push(creased ? mergeVertices(toCreasedNormals(geo, 0.49), 1e-6) : geo)
}

frame.traverse((mesh) => {
  if (!mesh.isMesh) return
  const finish = finishFor(mesh.name, mesh.material.name)
  const { index, attributes } = mesh.geometry
  const groups = new Map()
  const axle = mesh.name.startsWith('wheels')
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i)
    let part = 'body'
    if (axle) {
      p.fromBufferAttribute(attributes.position, a).applyMatrix4(mesh.matrixWorld)
      part = (p.z > 0 ? 'front' : 'rear') + (p.x > 0 ? 'Left' : 'Right')
    }
    if (!groups.has(part)) groups.set(part, [])
    groups.get(part).push(a, index.getX(i + 1), index.getX(i + 2))
  }
  for (const [part, indices] of groups) collect(mesh, finish, part, indices)
  offset += attributes.position.count
})
if (offset !== ao.length) throw Error('Showroom visibility data does not match refined topology')

const car = new T.Group()
car.name = 'model-y-performance'
let triangles = 0
for (const [key, { part, finish, geometries }] of batches) {
  const geometry = mergeGeometries(geometries)
  const mesh = new T.Mesh(geometry, finish)
  mesh.name = key
  let parent = car
  if (part !== 'body') {
    parent = car.getObjectByName(part)
    if (!parent) {
      parent = new T.Group()
      parent.name = part
      parent.position.copy(hub(part))
      car.add(parent)
    }
  }
  parent.add(mesh)
  triangles += geometry.index.count / 3
  if (finish.name === 'plates') {
    for (const registration of ['SL17KBD', 'SF24RGT']) {
      const ink = lettering(geometry, registration)
      const label = new T.Mesh(mergeGeometries(ink.geometries), ink.finish)
      label.name = registration
      car.add(label)
    }
  }
}

// Only binary export needs FileReader in Node.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}
const copyright = '2026 Tesla Model Y Performance by BloxBloger, CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/ · ' +
  'https://sketchfab.com/3d-models/2026-tesla-model-y-performance-8a0bc252f9da4015a02a7bd99efd4847 · ' +
  'Noncommercial use only. Intermediate export by jamesalmeida with separated doors. Panel normals refined and vertex occlusion baked. · ' +
  'EdinburghRT adapted the paint, lights, plates, wheels and drivers.'
const glb = await new GLTFExporter().parseAsync(car, { binary: true, copyright })
writeFileSync(join(import.meta.dirname, '../../walk/scene/model-y-performance-v2.bin'), Buffer.from(glb))
console.log(triangles, 'Showroom triangles,', offset, 'AO samples,', batches.size, 'batches,', glb.byteLength, 'bytes')
