import * as T from 'three/webgpu'
import { fixtures, lampColour, lightLamps } from './lamps.ts'
import type { Moment } from './relight.ts'
import { sun as disc } from './sky.ts'

export type Fixture = {
  light: T.PointLight
  glass: T.MeshStandardMaterial[]
}

export function outlets(city: T.Group): Fixture[] {
  return fixtures.map(({ at, radius, range, bank }) => {
    const light = new T.PointLight(lampColour(bank), 0, range, 2)
    light.position.fromArray(at)
    light.castShadow = true
    light.shadow.autoUpdate = false
    light.userData.radius = radius
    city.add(light)
    return { light, glass: [] }
  })
}

// One source primitive can contain lights from multiple streets. Retain
// the original attributes, triangles, pivots and unselected geometry.
export function partition(g: T.BufferGeometry) {
  const p = g.getAttribute('position')
  const indices: number[][] = Array.from({ length: fixtures.length + 1 }, () => [])
  const centre = new T.Vector3()
  const vertex = new T.Vector3()
  for (let i = 0; i < p.count; i += 3) {
    centre
      .fromBufferAttribute(p, i)
      .add(vertex.fromBufferAttribute(p, i + 1))
      .add(vertex.fromBufferAttribute(p, i + 2))
      .multiplyScalar(1 / 3)
    const index = fixtures.findIndex(({ at }) => centre.distanceToSquared(vertex.fromArray(at)) < 0.46 ** 2)
    indices[index + 1]!.push(i, i + 1, i + 2)
  }
  return indices
}

export function splitFixtures(city: T.Group, g: T.BufferGeometry, mat: T.MeshStandardMaterial, lamps: Fixture[]) {
  const [other, ...byLight] = partition(g)
  for (const [index, indices] of byLight.entries()) {
    if (!indices.length) continue
    const section = new T.BufferGeometry()
    for (const [name, attribute] of Object.entries(g.attributes)) section.setAttribute(name, attribute)
    section.setIndex(indices)
    const lamp = lamps[index]!
    const material = mat.clone()
    material.emissive.copy(lamp.light.color)
    const casing = new T.Mesh(section, material)
    // This thin luminous envelope surrounds the analytic point source.
    // The opaque mounting, stem and base retain their original shadows.
    casing.castShadow = false
    casing.receiveShadow = true
    city.add(casing)
    lamp.glass.push(material)
  }
  g.setIndex(other!)
  return other!.length > 0
}

export type Practical = { material: T.MeshStandardMaterial; intensity: number; start: number }
export type Atmosphere = (scene: T.Scene, sun: T.DirectionalLight) => (state: Moment) => void
export function installSky(scene: T.Scene, lamps: Fixture[], signs: Practical[], atmosphere: Atmosphere) {
  const sun = new T.DirectionalLight(0xffe4c7, 1)
  sun.castShadow = true
  sun.userData.angularDiameter = disc.across
  sun.shadow.autoUpdate = false
  scene.add(sun)
  const update = atmosphere(scene, sun)
  const ramp = T.MathUtils.smoothstep
  const powers: number[] = []
  return (state: Moment) => {
    update(state)
    const { street } = state
    lightLamps(powers, state)
    for (const [i, { light, glass }] of lamps.entries()) {
      light.intensity = fixtures[i]!.cd * powers[i]!
      for (const bulb of glass) bulb.emissiveIntensity = 5.5 * powers[i]!
    }
    for (const item of signs) {
      item.material.emissiveIntensity = item.intensity * ramp(street, item.start, item.start + 0.24)
    }
  }
}
