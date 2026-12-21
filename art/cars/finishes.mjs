// Roles from Showroom's Model Y adapter. Several unrelated parts share one
// source material, e.g. the alloy wheels and the recessed rear light guide.
import { MeshPhysicalMaterial, MeshStandardMaterial } from 'three'

function surface(name, color, roughness, metalness = 0, extra) {
  return new MeshStandardMaterial({ name, color, roughness, metalness, ...extra })
}
function glass(name, color, opacity, roughness) {
  return surface(name, color, roughness, 0.9, { transparent: true, opacity })
}
function alloy(name, color, roughness) {
  return new MeshPhysicalMaterial({
    name, color, metalness: 0.84, roughness, clearcoat: 0.54, clearcoatRoughness: 0.16,
  })
}

const parts = {
  paint: new MeshPhysicalMaterial({
    name: 'paint', color: 0xa50c19, metalness: 0.73, roughness: 0.33,
    clearcoat: 1, clearcoatRoughness: 0.078,
  }),
  window: glass('window', 0x9aabbe, 0.33, 0.075),
  roof: glass('roof', 0x41506a, 0.63, 0.077),
  lens: glass('lens', 0xd8e3f6, 0.11, 0.055),
  ruby: glass('ruby', 0x520906, 0.22, 0.12),
  projector: surface('projector', 0x8d929e, 0.16, 0.74),
  running: surface('running', 0x83878c, 0.27, 0.41),
  tail: surface('tail', 0x810409, 0.22, 0.16),
  recess: surface('recess', 0x25262b, 0.36, 0.42),
  stop: surface('stop', 0x620705, 0.24, 0.12),
  reflector: surface('reflector', 0x810409, 0.22, 0.17),
  mirror: surface('mirror', 0xe0e4eb, 0.055, 1),
  trim: surface('trim', 0x202126, 0.47, 0.17),
  gloss: surface('gloss', 0x17181b, 0.20, 0.45),
  plates: surface('plates', 0xffffff, 0.47),
  badge: surface('badge', 0xffffff, 0.32, 0.44),
  rim: alloy('rim', 0x84878c, 0.32),
  insert: alloy('insert', 0x27292d, 0.40),
  rotor: surface('rotor', 0x989797, 0.46, 0.89),
  rubber: surface('rubber', 0x222326, 0.78),
  caliper: surface('caliper', 0xb71b12, 0.30, 0.25),
}

const materials = {
  paint: 'paint', glass_base: 'window', Material_2125773440: 'roof', mirror: 'mirror',
  glass_headlight: 'lens', front_white_light: 'running', back_red_Light: 'tail',
  Material_2125774706: 'running', red_plastic111: 'reflector', '04_-_Default': 'plates',
  black: 'trim', 'black.001': 'trim', 'black.002': 'trim', black_base: 'trim',
  black_refl: 'gloss', Material_2125780326: 'trim', red_plastic: 'caliper',
  Rubber_Rough: 'rubber', Iron_Clean_Distorted: 'rotor', black222: 'insert',
}

export function finishFor(name, material) {
  if (name === 'body_mesh_5') return parts.projector
  if (name === 'boot_dummy_mesh_1') return parts.badge
  if (name === 'boot_dummy_mesh_2') return parts.recess
  if (name === 'boot_dummy_mesh_7' || name.startsWith('signal_rear')) return parts.ruby
  if (name.startsWith('tail_led_')) return parts.stop
  if (name.startsWith('reverse_')) return parts.lens
  if (/^wheels.*_mesh_2$/.test(name)) return parts.rim
  if (/^wheels.*_mesh_7$/.test(name)) return parts.insert
  const finish = parts[materials[material]]
  if (!finish) throw Error('Unassigned Showroom part ' + name + ': ' + material)
  return finish
}
