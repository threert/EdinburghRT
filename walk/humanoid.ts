import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { fitTexture, read, type TextureKind } from './assets.ts'
import { walkingSpeed, type Movement } from './locomotion.ts'
import { loop } from './gait.ts'
import { runWeight } from './locomotion.ts'
import { support } from './steps.ts'

const { sin, cos, PI } = Math
const { clamp, smoothstep, lerp } = T.MathUtils

export async function loadActor(file: `${string}.bin`, kind: TextureKind = 'crowd') {
  const { scene, animations } = await new GLTFLoader().parseAsync(await read(file), '')
  scene.traverse((o) => {
    if (!(o as T.SkinnedMesh).isSkinnedMesh) return
    const mesh = o as T.SkinnedMesh<T.BufferGeometry, T.MeshStandardMaterial>
    mesh.frustumCulled = false
    // Its levels of detail go by this name (light.ts).
    mesh.userData.model = file
    mesh.castShadow = mesh.receiveShadow = true
    const { map, normalMap, roughnessMap, metalnessMap } = mesh.material
    if (!map || !normalMap || !roughnessMap || !metalnessMap) throw Error('Incomplete PBR material')
    map.anisotropy = normalMap.anisotropy = roughnessMap.anisotropy = metalnessMap.anisotropy = 8
  })
  const textures = new Set<T.Texture>()
  scene.traverse((o) => {
    const m = (o as Partial<T.Mesh>).material
    for (const material of Array.isArray(m) ? m : m ? [m] : [])
      for (const value of Object.values(material)) if (value instanceof T.Texture) textures.add(value)
  })
  for (const texture of textures) fitTexture(texture, kind)
  return { scene, animations }
}

export async function playable(floor: (x: number, y: number) => number) {
  const { scene, animations } = await loadActor('space-marine.bin', 'player')
  return locomotion(scene, animations, floor)
}

export function locomotion(scene: T.Group, animations: T.AnimationClip[], floor: (x: number, y: number) => number) {
  const root = new T.Group()
  root.name = 'Humanoid'
  // glTF +X left, +Y up, +Z forward to +X forward, +Y left, +Z up.
  scene.quaternion.set(0.5, 0.5, 0.5, 0.5)
  root.add(scene)
  const mixer = new T.AnimationMixer(scene)
  function clip(name: string) {
    const take = T.AnimationClip.findByName(animations, name)
    if (!take) throw Error('Missing movement ' + name)
    return mixer.clipAction(loop(take)).play()
  }
  const walk = clip('walk'),
    run = clip('run')
  // Looked up by name every frame (layer): keep what was found.
  const found = new Map<string, T.Bone>()
  const bone = (name: string) => {
    let b = found.get(name)
    if (!b) found.set(name, (b = scene.getObjectByName(name) as T.Bone))
    return b
  }
  const hips = bone('Hips'),
    head = bone('Head'),
    neck = bone('neck')
  const leg = (side: string) => ({ thigh: bone(side + 'UpLeg'), knee: bone(side + 'Leg'), foot: bone(side + 'Foot') })
  const skin = scene.getObjectByProperty('isSkinnedMesh', true) as T.SkinnedMesh
  const contact = support(root, skin, [leg('Left'), leg('Right')], floor)
  // Apply small changes in the character's forward/left/up axes, independent
  // of each imported joint's roll and the scene's coordinate convention.
  const axis = new T.Quaternion()
  function layer(key: string, roll: number, pitch: number, yaw: number) {
    const part = bone(key)
    axis.identity()
    for (let p = part.parent; p && p !== root; p = p.parent) axis.premultiply(p.quaternion)
    const adjustment = new T.Quaternion().setFromEuler(new T.Euler(roll, pitch, yaw, 'ZYX'))
    adjustment.multiply(axis).premultiply(axis.invert())
    part.quaternion.premultiply(adjustment)
  }
  const rest = hips.position.clone()
  const bones: T.Bone[] = []
  scene.traverse((o) => {
    if ((o as T.Bone).isBone) bones.push(o as T.Bone)
  })
  const neutral = bones.map((b) => b.quaternion.clone())
  function apply(t: number, fast: number) {
    walk.time = t * walk.getClip().duration
    run.time = t * run.getClip().duration
    walk.setEffectiveWeight(1 - fast)
    run.setEffectiveWeight(fast)
    mixer.update(0)
  }
  // Use opposing samples of the walk for relaxed upper body and arm rotations.
  apply(0.465, 0)
  const idle = bones.map((b) => b.quaternion.clone())
  apply(0.965, 0)
  bones.forEach((b, i) => {
    if (/Leg|Base|Foot|Hips/.test(b.name)) idle[i]!.copy(neutral[i]!)
    else idle[i]!.slerp(b.quaternion, 0.5)
  })
  // PropertyMixer skips unchanged tracks. Restore the previous unmixed pose
  // before sampling so pausing, screenshots and additive motion are idempotent.
  const rotations = bones.map((b) => b.quaternion.clone())
  const offset = hips.position.clone()
  function pose(s: Movement) {
    const { x, y, yaw, seconds: t } = s
    const w = smoothstep(s.speed, 0, walkingSpeed * 0.7)
    const fast = runWeight(s.speed)
    const phase = s.cycle + lerp(0.28, 0.303, fast)
    const breath = sin(t * 2.33 + 0.58)
    bones.forEach((b, i) => b.quaternion.copy(rotations[i]!))
    hips.position.copy(offset)
    apply(phase - Math.floor(phase), fast)
    bones.forEach((b, i) => rotations[i]!.copy(b.quaternion))
    offset.copy(hips.position)
    bones.forEach((b, i) => b.quaternion.slerp(idle[i]!, 1 - w))
    hips.position.lerp(rest, 1 - w)
    hips.position.x += (1 - w) * (0.48 + 1.22 * sin(t * 1.13))
    hips.position.y += (1 - w) * (0.21 * breath - 0.42)
    const lean = clamp(s.turn ?? 0, -3, 3)
    const look =
      clamp((s.facing ?? 0) * 0.57 + 0.14 * lean, -0.75, 0.75) + 0.086 * sin(t * 1.36) + 0.058 * cos(t * 0.791)
    const pitch = 0.036 + 0.017 * breath + clamp((s.tilt ?? 0) * 0.37, -0.195, 0.23)
    const step = sin(phase * 2 * PI)
    const carry = 1 - w
    layer(
      'Spine01',
      -lean * 0.036 * w + carry * 0.022,
      (s.acceleration ?? 0) * 0.009 + 0.008 * breath + 0.033 * carry,
      0.066 * lean + carry * (0.043 * sin(t * 0.83) - 0.067),
    )
    neck.rotateY(0.39 * look)
    head.rotateY(0.49 * look)
    head.rotateX(pitch + carry * 0.052)
    for (const side of ['Left', 'Right']) {
      const k = side === 'Left' ? 1 : -1
      const relax = carry * (0.035 * breath + 0.048 * sin(t * 0.934 + 0.64 * k))
      layer(
        side + 'Arm',
        -k * (0.093 - 0.032 * w - 0.033 * fast),
        0.078 * carry + 0.047 * w + relax + 0.038 * lean * k,
        0.026 * k,
      )
      layer(
        side + 'ForeArm',
        -0.024 * k,
        -(0.178 * carry + 0.094 * w) * (1 - fast) + 0.032 * k * step * w,
        0.026 * k * lean,
      )
      layer(side + 'Hand', -0.045 * k, -0.088 + relax + 0.072 * step * k * w, k * (0.128 + 0.053 * breath))
    }
    const nod = 0.017 * cos(phase * PI * 4)
    root.position.set(x, y, floor(x, y) + lerp(0.003, -0.018 + 0.008 * fast, w))
    root.rotation.z = yaw
    head.rotateX(nod * w)
    contact(s, phase, w, fast)
  }
  return { root, pose }
}
