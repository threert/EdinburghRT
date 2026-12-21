// Bake the original procedural vehicles, wheels, seated drivers and
// two matching canopy surfaces. Wheels and cloth stay animated at runtime.
import { out, buffer, words } from './survey.mjs'
import * as T from 'three/webgpu'
import { MeshoptSimplifier as reduce } from 'three/addons/libs/meshopt_simplifier.module.js'
import { cityCab } from '../../walk/cab.ts'
import { deliveryVan, driver } from '../../walk/van.ts'
import { umbrella } from '../../walk/umbrella.ts'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

await reduce.ready
const parts = [Buffer.from('ERG2')]
const p = new T.Vector3(),
  normal = new T.Vector3(),
  delta = new T.Vector3()
const unit = new T.Matrix4()
const clamp = (x) => Math.max(0, Math.min(255, Math.round(x * 255)))
function batch(root, glass = false, cloth = false) {
  const verts = [],
    faces = [],
    far = []
  root.updateMatrixWorld(true)
  root.traverse((mesh) => {
    if (!mesh.isMesh || Boolean(mesh.material.transparent) !== glass) return
    const g = mesh.geometry,
      m = mesh.material
    const vtx = g.attributes.position.count
    const skin = !!mesh.isSkinnedMesh
    const wheel =
      !cloth && Math.abs(mesh.parent.position.y) > 0.75 && mesh.parent.position.z > 0.23 && mesh.parent.position.z < 0.5
    const matrix = cloth ? unit : mesh.matrixWorld
    const transform = new T.Matrix3().getNormalMatrix(matrix)
    if (skin) mesh.skeleton.update()
    const a = g.attributes
    const alternate = g.morphAttributes.position?.[0]
    const color = m.color.clone().convertLinearToSRGB()
    const points = new Float32Array(vtx * 3)
    const normals = new Float32Array(vtx * 3)
    const indexes = g.index?.array ?? Uint32Array.from({ length: vtx }, (_, i) => i)
    for (let i = 0; i < vtx; i++) {
      mesh.getVertexPosition(i, p).applyMatrix4(matrix)
      normal.fromBufferAttribute(a.normal, i).applyMatrix3(transform).normalize()
      p.toArray(points, i * 3)
      normal.toArray(normals, i * 3)
    }
    let ib = indexes
    if (!cloth && !glass && ib.length > 540) {
      const target = skin ? 554 : Math.max(168, Math.floor((ib.length / 3) * (wheel ? 0.46 : 0.54)))
      const candidate = reduce.simplifyWithAttributes(
        ib,
        points,
        3,
        normals,
        3,
        [0.021, 0.021, 0.021],
        null,
        target * 3,
        0.016,
        ['Permissive', 'RegularizeLight'],
      )[0]
      if (candidate.length) ib = candidate
    }
    const used = new Map()
    const gloss = Math.max(0, 1 - (m.roughness ?? 0.6))
    const lamp = m.emissive?.getHex() ? (m.emissive.g < 0.016 ? 0.48 : m.emissive.g < 0.54 ? 0.25 : 0.72) : 0
    for (const i of ib) {
      if (!used.has(i)) {
        p.fromArray(points, 3 * i)
        normal.fromArray(normals, 3 * i)
        if (wheel) delta.copy(p).sub(mesh.parent.position)
        else if (alternate) delta.fromBufferAttribute(alternate, i).sub(p)
        else delta.set(0, 0, 0)
        const c = color.clone()
        if (skin) c.setRGB(...(p.z > 1.33 ? [0.493, 0.357, 0.273] : [0.182, 0.218, 0.244]))
        if (m.vertexColors && a.color) c.multiplyScalar(Math.sqrt(a.color.getX(i)))
        const v = Buffer.alloc(24)
        let j = 0
        for (const vector of [p, normal, delta])
          for (const value of vector.toArray()) {
            if (!Number.isFinite(value)) throw Error('Invalid vertex')
            v.writeInt16LE(Math.round((vector === normal ? 32766 : 8192) * value), j)
            j += 2
          }
        v[18] = clamp(gloss)
        v[19] = clamp(alternate ? 1 : lamp)
        v[20] = clamp(c.r)
        v[21] = clamp(c.g)
        v[22] = clamp(c.b)
        v[23] = clamp(m.opacity)
        const key = v.toString('base64')
        const k = used.get(key)
        if (k === undefined) {
          used.set(key, verts.length)
          used.set(i, verts.length)
          verts.push(v)
        } else used.set(i, k)
      }
      faces.push(used.get(i))
    }
    // Same vertices and emissive parts at both sizes. The coarser index
    // buffer is only used below 33 screen pixels per metre.
    let distant = ib
    if (ib.length > 96) {
      const floor = skin ? 105 : wheel ? 24 : cloth ? 54 : 20
      const target = Math.max(floor, Math.floor((ib.length / 3) * (glass ? 0.33 : cloth ? 0.215 : 0.234)))
      const [candidate] = reduce.simplifyWithAttributes(
        ib,
        points,
        3,
        normals,
        3,
        [0.004, 0.004, 0.004],
        null,
        target * 3,
        wheel ? 0.07 : 0.048,
        ['Permissive', 'RegularizeLight'],
      )
      if (candidate.length) distant = candidate
    }
    for (const j of distant) {
      if (!used.has(j)) throw Error('New vehicle point in detail level')
      far.push(used.get(j))
    }
  })
  if (verts.length >= 65536 || faces.length % 3 || faces.length === 0)
    throw Error('Rigid geometry size ' + verts.length)
  console.log('Rigid batch', verts.length, 'verts', faces.length / 3, 'triangles, distant', far.length / 3)
  parts.push(
    words(verts.length, faces.length, far.length),
    Buffer.concat(verts),
    buffer(Uint16Array.from(faces)),
    buffer(Uint16Array.from(far)),
  )
}

const cab = await cityCab(new T.Group())
cab.body.add(await driver('man-in-t-shirt'))
const coach = await deliveryVan()
for (const vehicle of [cab, coach]) {
  batch(vehicle.root)
  batch(vehicle.root, true)
}
const umbrellaRoot = new T.Group()
const anchor = new T.Bone()
umbrellaRoot.add(anchor)
umbrella(umbrellaRoot, anchor, 0xffffff)(0)
batch(umbrellaRoot, false, true)
writeFileSync(join(out, 'edrt-rigid.bin'), Buffer.concat(parts))
