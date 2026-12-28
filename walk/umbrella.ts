import * as T from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// A single moving seam network. Corresponding vertices slide from the
// ferrule toward the rim. The cloth pleats inwards around the runner.
function canopy(open: boolean) {
  const position: number[] = [],
    color: number[] = [],
    index: number[] = []
  const radial = 9,
    sectors = 8,
    steps = sectors * 8
  for (let row = 0; row <= radial; row++) {
    const f = row / radial
    for (let i = 0; i < steps; i++) {
      const a = (i * Math.PI * 2) / steps
      const pleat = Math.abs(Math.sin(a * sectors * 0.5))
      const lobe = 0.64 - 0.046 * pleat
      const r = 0.006 + f * (open ? lobe : 0.045 - 0.025 * pleat)
      const z = 0.901 - (open ? 0.196 * f * f + 0.028 * f * pleat : 0.65 * f)
      position.push(Math.cos(a) * r, Math.sin(a) * r, z)
      const v = (i % 8 === 0 ? 0.76 : 1) * (0.89 + 0.11 * Math.cos(a * sectors + 3))
      color.push(v, v, v)
      if (!row) continue
      const left = row * steps + i,
        right = row * steps + ((i + 1) % steps)
      index.push(left - steps, left, right, left - steps, right, right - steps)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}
/** `one`: the shaft is part of the cloth, for a renderer that spends as long on an object as on what it draws. */
export function umbrella(root: T.Group, hand: T.Bone, shade: number, one = false) {
  const group = new T.Group()
  const opened = canopy(true),
    closed = canopy(false)
  for (const name of ['position', 'normal'] as const) closed.morphAttributes[name] = [opened.getAttribute(name)]
  const fabric = new T.Mesh(
    closed,
    new T.MeshStandardMaterial({ vertexColors: true, color: shade, roughness: 0.413, side: T.DoubleSide }),
  )
  const shaft = new T.CylinderGeometry(0.006, 0.006, 1.037, 10).rotateX(Math.PI / 2).translate(0, 0, 0.413)
  const handle = new T.CylinderGeometry(0.016, 0.014, 0.178, 12).rotateX(Math.PI / 2).translate(0, 0, -0.026)
  const cap = new T.SphereGeometry(0.016, 10, 8).translate(0, 0, 0.902)
  const parts = new T.Mesh(
    mergeGeometries([shaft, handle, cap]),
    new T.MeshStandardMaterial({
      color: 0x36291f,
      roughness: 0.295,
      metalness: 0.62,
    }),
  )
  fabric.castShadow = fabric.receiveShadow = parts.castShadow = parts.receiveShadow = true
  if (one) sewn(fabric, parts)
  group.add(...(one ? [fabric] : [parts, fabric]))
  root.add(group)
  return (opening: number) => {
    const up = T.MathUtils.smoothstep(opening, 0, 0.515)
    const spread = T.MathUtils.smoothstep(opening, 0.49, 1)
    root.worldToLocal(hand.getWorldPosition(group.position))
    group.position.z -= 0.055
    group.rotation.set(T.MathUtils.lerp(-0.23, 0.24, up), T.MathUtils.lerp(2.537, -0.31, up), 0, 'YXZ')
    fabric.morphTargetInfluences![0] = spread
  }
}

/** Puts a mesh into another one that changes its shape. What comes in stays as it is, in the other's finish. */
function sewn(into: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>, other: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>) {
  const [a, b] = [into, other].map(({ geometry, material }) => {
    const g = geometry.clone(), count = g.getAttribute('position').count, own = material.vertexColors ? g.getAttribute('color') : undefined
    const color = new Float32Array(3 * count)
    for (let i = 0; i < count; i++) for (const [k, part] of material.color.toArray().entries()) color[3 * i + k] = part * (own ? own.getComponent(i, k) : 1)
    g.setAttribute('color', new T.BufferAttribute(color, 3))
    g.deleteAttribute('uv')
    if (!g.morphAttributes.position) for (const name of ['position', 'normal'] as const) g.morphAttributes[name] = [g.getAttribute(name).clone() as T.BufferAttribute]
    return g
  })
  into.geometry = mergeGeometries([a!, b!])
  into.material.color.set(0xffffff)
  into.updateMorphTargets()
}
