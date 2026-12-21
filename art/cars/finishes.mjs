// The two exports group parts differently. Resolve the source materials here
// and batch them by finish and moving part in the importer.
import { MeshPhysicalMaterial, MeshStandardMaterial } from 'three'

export function finishes(modelY) {
  function standard(name, color, roughness, metalness = 0, extra) {
    return new MeshStandardMaterial({ name, color, roughness, metalness, ...extra })
  }
  // Based on Showroom's Ultra Red and Pearl White Multi-Coat presets.
  const paint = new MeshPhysicalMaterial({
    name: 'paint',
    color: modelY ? 0xbd0c1c : 0xf4f3ee,
    metalness: modelY ? 0.64 : 0.16,
    roughness: modelY ? 0.33 : 0.36,
    clearcoat: 0.95,
    clearcoatRoughness: 0.078,
  })
  const window = standard('window', 0xc3d2e1, 0.082, 1, { transparent: true, opacity: 0.22 })
  const roof = standard('roof', 0x435265, 0.097, 0.89, { transparent: true, opacity: 0.61 })
  const lens = standard('lens', 0xf1f5ff, 0.068, 1, { transparent: true, opacity: 0.095 })
  const ruby = standard('ruby', 0x900904, 0.17, 0.14, { transparent: true, opacity: 0.48 })
  const trim = standard('trim', 0x1a1c21, 0.37, 0.36)
  const leather = standard('leather', modelY ? 0x333136 : 0xc4bfb9, 0.63)
  const bright = standard('metal', 0xb6babf, 0.225, 0.92)
  const alloy = standard('alloy', 0xa9acb0, 0.285, 0.81)
  const graphite = standard('graphite', 0x434951, 0.34, 0.73)
  const rubber = standard('rubber', 0x222326, 0.78)
  const mirror = standard('mirror', 0xe0e4eb, 0.055, 1)
  const projector = standard('projector', 0x989ca3, 0.16, 0.74)
  const running = standard('running', 0xa5aab3, 0.21, 0.44)
  const tail = standard('tail', 0x9b1008, 0.22, 0.16)
  const stop = standard('stop', 0x790b06, 0.24, 0.12)
  return (part, name) => {
    if (modelY) {
      // Omit the enclosed battery and drive assemblies on the street.
      if (/^(Ancillary|Module|Pack|Lid|HighVoltage|ChargeLink|Frunk|Cargo|(Front|Rear)Drive)/.test(part)) return
      if (name === 'Registration plate enamel' || (part === 'Liftgate' && name === 'Brushed alloy')) return
      if (name === 'High stop lamp') return stop
      if (name === 'PPSB Deep Blue Metallic') return paint
      if (name === 'Smoked window') return window
      if (name === 'Solar glass' || name === 'Rear privacy glazing') return roof
      if (name === 'Headlamp cover') return lens
      if (name === 'Tail lens') return ruby
      if (name === 'Vacuum-metalized lamp channel') return projector
      if (name === 'Pearl daytime light guide' || name === 'Opal headlamp diffuser') return running
      if (name === 'Red tail light guide') return tail
      if (name === 'Reflector') return part.startsWith('Door') || part === 'Windshield' ? mirror : bright
      if (/^(Wheel|Cover)/.test(part) && name === 'Satin black trim') return graphite
      if (name === 'Gemini satin silver' || name === 'Turned brake rotor') return alloy
      if (name === 'Wheel hardware') return part.endsWith('Rotor') || part.startsWith('Wheel') ? alloy : bright
      if (name.startsWith('Gemini')) return /^(Wheel|Cover)/.test(part) ? graphite : trim
      if (part.endsWith('Tire')) return rubber
      if (name.endsWith('upholstery') || name === 'Light grey woven headliner') return leather
      if (name === 'Brushed alloy' || name === 'Metallized reflector dividers') return bright
      return trim
    }
    if (part === 'platnomor') return
    if (name.startsWith('primary')) return paint
    if (name === 'glass.0') return window
    if (name === 'glass.1') return roof
    if (name === 'mirror_inside.0') return mirror
    if (name === 'tembus_red.0') return part === 'tembus_depan_ok' ? lens : ruby
    // Front and rear emitters share the same material IDs in the source.
    if (part === 'chrome_Lights_head_l') return projector
    if (part.startsWith('chrome_foglight_')) return running
    if (part.startsWith('rear_lights')) return tail
    if (part === 'light_breake' || part === 'breake_int') return stop
    if (name === 'wheels.3' || name === 'wheels.2') return rubber
    if (part.startsWith('wheels')) return name === 'dvorright.0' ? trim : alloy
    if (name === 'Putih.0') return leather
    if (name === 'back_chrome_light.0' || name === 'movsteer_1.0.1' || name === 'aluminium_light.0') return bright
    return trim
  }
}
