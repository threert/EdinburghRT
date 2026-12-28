import * as T from 'three/webgpu'
import { cast, pathOf, overlap } from './footpath.ts'
import type { District } from './district.ts'
import { pedestrian } from './citizen.ts'
import { strideLength } from './gait.ts'
import { street as light } from './light.ts'
import { umbrella } from './umbrella.ts'
import type { Movement } from './locomotion.ts'

// Ground positions of the static people embedded in the survey. Reopen
// their old footprints and remove the two umbrella frames from street metal.
export const actors = [
  { origin: [-25.844, 326.285, 86.382] },
  { origin: [-26.508, 325.269, 86.401] },
  { origin: [-14.103, 308.773, 86.733], holding: 1 },
  { origin: [-12.182, 307.25, 86.781] },
  { origin: [-11.387, 308.063, 86.799] },
  { origin: [-7.23, 324.98, 86.911], holding: 1 },
  { origin: [1.86, 323.805, 87.118] },
  { origin: [13.462, 306.387, 87.42] },
  { origin: [14.065, 305.499, 87.446] },
  { origin: [13.403, 324.179, 87.549] },
  { origin: [12.589, 325.583, 87.863] },
  { origin: [38.502, 325.238, 87.976] },
  { origin: [39.486, 325.963, 88.012] },
] as const
const parasols = actors.flatMap((person) => ('holding' in person ? [person.origin] : []))

export function removeParasols(geometry: T.BufferGeometry) {
  const pos = geometry.getAttribute('position')
  const keep: number[] = []
  for (let i = 0; i < pos.count; i += 3) {
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3
    if (!parasols.some(([cx, cy, cz]) => z > cz + 1 && z < cz + 2.17 && (cx - x) ** 2 + (cy - y) ** 2 < 0.62 ** 2))
      keep.push(i, i + 1, i + 2)
  }
  if (keep.length !== pos.count) geometry.setIndex(keep)
}

/** Whoever is drawn hangs on some thirty bones, and every pass over the scene goes through all of them. Nothing hangs there
 * that is drawn, and nothing moves them but a pose: they are passed over until one says so, and so is what the skin makes of
 * their places. */
function still(root: T.Object3D) {
  let moved = true
  const skins: { fresh: boolean }[] = []
  root.traverse((o) => {
    if ((o as T.Bone).isBone && !(o.parent as Partial<T.Bone>)?.isBone) o.visible = false
    const { skeleton } = o as T.SkinnedMesh
    if (!skeleton) return
    const skin = { fresh: true }
    skeleton.update = function () {
      if (skin.fresh) T.Skeleton.prototype.update.call(this)
      skin.fresh = false
    }
    skins.push(skin)
  })
  root.updateMatrixWorld = function (force) {
    if (!moved) return
    moved = false
    T.Object3D.prototype.updateMatrixWorld.call(this, force)
  }
  return () => {
    moved = true
    for (const skin of skins) skin.fresh = true
  }
}

/** The levels of the crowd in quality.json: how far from the player people are there, and from where on they move in fewer
 * frames. */
export const crowds = [Infinity, Infinity, 40, 25, 15, 0].map((reach, level) => ({ reach, unhurried: level ? 12 : Infinity }))

export async function movingWalkers(city: T.Group, street: District) {
  const people = await Promise.all(
    cast.map(async (person, i) => {
      const rig = await pedestrian(person.model, street.elevation)
      const scale = 1 + 0.036 * Math.sin(i * 13.64)
      rig.root.scale.setScalar(scale)
      const pose = rig.pose
      const cover = person.canopy === undefined ? undefined : umbrella(rig.root, rig.hand, person.canopy, light.known)
      const body: Movement = { x: 0, y: 0, yaw: 0, speed: 0, cycle: 0, seconds: 0, continuous: false }
      return { rig, person, body, pose, cover, scale, meeting: { side: 0 }, moved: still(rig.root) }
    }),
  )
  for (const human of people) city.add(human.rig.root)
  const positions = people.map(({ rig }) => rig.root.position)
  let previous = -1, frame = 0
  return {
    /** People further from the player than this many metres stay away. */
    reach: Infinity,
    /** From this many metres on people move in every second frame, and from twice as far in every third. */
    unhurried: Infinity,
    roots: people.map(({ rig }) => rig.root),
    update(seconds: number, rain: number, player: { x: number; y: number }) {
      const continuous = seconds >= previous && seconds - previous < 0.26
      frame++
      for (const [i, { rig, pose, body, scale, person, meeting, cover, moved }] of people.entries()) {
        if (!continuous) meeting.side = 0
        const { travel, x, y, yaw } = pathOf(person, seconds, player, street, meeting)
        // Someone who is there stays a little longer, so nobody flickers at the edge.
        const { visible } = rig.root, distance = Math.hypot(x - player.x, y - player.y)
        rig.root.visible = distance < this.reach * (visible ? 1.06 : 1)
        if (!rig.root.visible) { rig.root.position.set(1e4, 1e4, 0); if (visible) moved(); continue }
        const turns = distance < this.unhurried ? 1 : distance < 2 * this.unhurried ? 2 : 3
        if (continuous && visible && (frame + i) % turns) continue
        const speed = (person.opposite ? 1.114 : 1.234) / scale
        const cycle = travel / (strideLength(speed) * scale) + 0.274 * i
        const facing = 0.16 * Math.sin(0.872 * seconds + i) + 0.28 * Math.cos(i * 11.26 + seconds * 0.612)
        Object.assign(body, { x, y, yaw, speed, cycle, seconds: seconds + 1.856 * i, facing, continuous: continuous && visible })
        if (cover) body.parasol = T.MathUtils.smoothstep(rain, person.delay + 0.052, person.delay + 0.615)
        // It asks for the bones' places on the way.
        moved()
        pose(body)
        cover?.(body.parasol!)
        moved()
      }
      previous = seconds
    },
    obstructed: (x: number, y: number, r: number) => overlap(positions, x, y, r),
  }
}
