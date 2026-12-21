// Collapse the two exporters' material names into a small set of shared
// finishes. The projector, running lights, tail and stop strip stay distinct.
import { MeshPhysicalMaterial, MeshStandardMaterial } from 'three'

export function finishes(roadster) {
  function standard(name, color, roughness, metalness = 0, extra) {
    return new MeshStandardMaterial({ name, color, roughness, metalness, ...extra })
  }
  const paint = new MeshPhysicalMaterial({
    name: 'paint',
    color: roadster ? 0x1765c7 : 0xff5304,
    metalness: roadster ? 0.59 : 0.09,
    roughness: roadster ? 0.25 : 0.3,
    // Warm pearl beneath a neutral coat on the Aventador.
    specularColor: roadster ? 0xffffff : 0xffa533,
    ior: roadster ? 1.5 : 1.83,
    clearcoat: roadster ? 0.9 : 0.65,
    clearcoatRoughness: 0.074,
  })
  const window = standard('window', 0xc3d2e1, 0.082, 1, { transparent: true, opacity: 0.19 })
  const lens = standard('lens', 0xf1f5ff, 0.068, 1, { transparent: true, opacity: 0.095 })
  const trim = standard('trim', 0x1a1c21, 0.37, 0.36)
  const leather = standard('leather', 0x282428, 0.63)
  const bright = standard('metal', 0x9d9fa3, 0.255, 0.88)
  const alloy = standard('alloy', 0x878b92, 0.265, 0.86)
  const rubber = standard('rubber', 0x222326, 0.78)
  const mirror = standard('mirror', 0xe0e4eb, 0.055, 1)
  const caliper = standard('caliper', 0xe95409, 0.34, 0.25)
  const projector = standard('projector', 0x838894, 0.16, 0.74)
  const running = standard('running', 0x9098a0, 0.21, 0.44)
  const tail = standard('tail', 0x9b1008, 0.22, 0.16)
  const stop = standard('stop', 0x790b06, 0.24, 0.12)
  return (name, id) => {
    if (roadster) {
      if (name === 'Carbon_R' || name === 'Material') return paint
      if (name === 'material_32' || name === 'GLS_AR') return window
      if (name === 'Glass') return lens
      if (name === 'material_31') return mirror
      if (name === 'LIGT_RED') return tail
      if (name === 'LIGT_BLC') return projector
      if (name === 'pneu.005' || name === 'TIRE32') return rubber
      if (name === 'material' || name === 'Material.002' || name === 'Material.004') return alloy
      if (['chrome', 'Metal_C', 'MIROR', 'Material.021', 'Material.010', 'Material.003', 'LOGO'].includes(name))
        return bright
      if (name.startsWith('CUIR') || name === 'PLAS') return leather
      return trim
    }
    if (name === 'paint_body') return paint
    if (name === 'glass' || name === 'glass_door') return window
    if (name.endsWith('_lens')) return lens
    if (name.startsWith('mirror_glass')) return mirror
    if (name === 'lamp_front_reflector') return projector
    // The centre brake strip is tagged as a front light in the source.
    if (name === 'lamp_front_emitter') return id === 68 ? stop : running
    if (name === 'lamp_rear_emitter' || name === 'lamp_rear_led') return tail
    if (name === 'brake_caliper') return caliper
    if (name === 'wheel_rim' || name === 'brake_disc' || name === 'brake_disc_bell') return alloy
    if (name === 'tyre') return rubber
    if (name.startsWith('interior_')) return leather
    if (name === 'chrome_dark' || name === 'badge_dark') return bright
    return trim
  }
}
