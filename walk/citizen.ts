import * as T from 'three/webgpu'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { locomotion, loadActor } from './humanoid.ts'
import type { Movement } from './locomotion.ts'

export type Citizen = 'business-woman' | 'teacher' | 'man-in-t-shirt' | 'fisherman'
const models = new Map<Citizen, ReturnType<typeof loadActor>>()

// One geometry and set of textures per imported model. Skeletons and playback
// state are private, including when a driver and a walker share clothes.
async function instance(role: Citizen) {
  let file = models.get(role)
  if (!file) {
    file = loadActor(`${role}.bin`)
    models.set(role, file)
  }
  const { scene, animations } = await file
  return { scene: clone(scene) as T.Group, animations }
}

function joint(root: T.Group, key: string) {
  const bone = root.getObjectByName(key)
  if (!(bone as T.Bone)?.isBone) throw Error('Missing joint ' + key)
  return bone as T.Bone
}

// Direct a limb at a point in the actor's forward, left and up axes while
// preserving bone length and joint roll, even when the parent is rotated.
function reach(root: T.Group, from: T.Bone, to: T.Bone, x: number, y: number, z: number, amount = 1) {
  const anchor = from.getWorldPosition(new T.Vector3())
  const current = to.getWorldPosition(new T.Vector3()).sub(anchor).normalize()
  const target = root
    .localToWorld(new T.Vector3(x, y, z))
    .sub(anchor)
    .normalize()
  const rotation = new T.Quaternion().setFromUnitVectors(current, target)
  rotation.multiply(from.getWorldQuaternion(new T.Quaternion()))
  rotation.premultiply(from.parent!.getWorldQuaternion(new T.Quaternion()).invert())
  from.quaternion.slerp(rotation, amount)
}

export function walkingRig(scene: T.Group, animations: T.AnimationClip[], floor: (x: number, y: number) => number) {
  const { root, pose: walk } = locomotion(scene, animations, floor)
  const hand = joint(root, 'LeftHand')
  const upper = joint(root, 'LeftArm'),
    lower = joint(root, 'LeftForeArm')
  function pose(s: Movement) {
    walk(s)
    if (s.parasol === undefined) return
    const t = T.MathUtils.smoothstep(s.parasol, 0, 0.52)
    const point = root.worldToLocal(upper.getWorldPosition(new T.Vector3()))
    reach(root, upper, lower, point.x + 0.055, point.y + 0.092, point.z - 0.29, 0.27 + 0.73 * t)
    reach(root, lower, hand, point.x + 0.298, point.y + 0.096, point.z - 0.133, 0.18 + 0.82 * t)
  }
  return { root, hand, pose }
}
export async function pedestrian(role: Citizen, floor: (x: number, y: number) => number) {
  const { scene, animations } = await instance(role)
  const rig = walkingRig(scene, animations, floor)
  rig.root.name = role
  return rig
}

export function seat(scene: T.Group, drop: number) {
  const root = new T.Group()
  scene.quaternion.set(0.5, 0.5, 0.5, 0.5)
  root.add(scene)
  const hips = joint(root, 'Hips')
  // Bend the knees over the cushion, drop the heels into the footwell
  // and reach forward to the rim. Targets are relative to the pelvis.
  scene.position.copy(root.worldToLocal(hips.getWorldPosition(new T.Vector3()))).negate()
  reach(root, joint(root, 'Spine02'), joint(root, 'Spine01'), -0.065, 0, 0.46)
  for (const side of ['Left', 'Right']) {
    const sign = side === 'Left' ? 1 : -1
    const bone = (name: string) => joint(root, side + name)
    reach(root, bone('UpLeg'), bone('Leg'), 0.401, 0.14 * sign, 0.076)
    reach(root, bone('Leg'), bone('Foot'), 0.73, 0.145 * sign, -drop)
    reach(root, bone('Foot'), bone('ToeBase'), 0.82, 0.145 * sign, 0.052 - drop)
    reach(root, bone('Arm'), bone('ForeArm'), 0.222, 0.243 * sign, 0.266)
    reach(root, bone('ForeArm'), bone('Hand'), 0.44, 0.172 * sign, 0.339)
  }
  root.scale.setScalar(0.883)
  return root
}

export async function seatedDriver(role: Citizen, drop: number) {
  const { scene } = await instance(role)
  scene.traverse((o) => { if ((o as T.SkinnedMesh).isSkinnedMesh) o.userData.seated = true })
  return seat(scene, drop)
}
