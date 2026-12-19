import * as T from 'three/webgpu'
import type { Movement } from './locomotion.ts'
import { deltaAngle } from './promenade.ts'

const { sin, cos, PI, hypot, min, max, sqrt, abs } = Math
const { clamp, lerp, smoothstep: smooth } = T.MathUtils
const up = new T.Vector3(0, 0, 1)
const horizontal = new T.Vector3(0, 1, 0)
const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
type Height = (x: number, y: number) => number

// Interleave real foot placements when heading changes with almost no travel.
// The standing foot stays at its last world position until the other lands.
interface Print {
  x: number
  y: number
  yaw: number
  lift: number
}
function print(): Print {
  return { x: 0, y: 0, yaw: 0, lift: 0 }
}
const signs = [1, -1] as const
function footprints() {
  const feet = [print(), print()] as const
  let active = -1
  let source = print(),
    end = print(),
    start = 0,
    duration = 0.28
  let previous = -1
  function place(s: Movement, k: number, seconds: number) {
    const yaw = s.yaw + clamp((s.turn ?? 0) * seconds, -0.594, 0.594)
    const dx = 0.038 + k * 0.037,
      dy = k * 0.128
    return { x: s.x + cos(yaw) * dx - sin(yaw) * dy, y: s.y + sin(yaw) * dx + cos(yaw) * dy, yaw, lift: 0 }
  }
  function update(s: Movement, reset: boolean) {
    if (reset || s.speed > 0.82) {
      signs.forEach((k, i) => Object.assign(feet[i]!, place(s, k, 0)))
      previous = active = -1
      return feet
    }
    if (active >= 0) {
      const u = clamp((s.seconds - start) / duration, 0, 1)
      const blend = smooth(u, 0.035, 0.978)
      const foot = feet[active]!
      foot.x = lerp(source.x, end.x, blend)
      foot.y = lerp(source.y, end.y, blend)
      foot.yaw = source.yaw + deltaAngle(source.yaw, end.yaw) * blend
      foot.lift = 0.071 * sin(PI * u) ** 1.67
      if (u >= 1) {
        foot.lift = 0
        previous = active
        active = -1
      }
    }
    if (active < 0) {
      const turn = s.turn ?? 0
      const score = signs.map((k, i) => {
        const p = place(s, k, 0.108),
          f = feet[i]!
        return (
          max(abs(deltaAngle(f.yaw, p.yaw)) / 0.342, hypot(f.x - p.x, f.y - p.y) / 0.105) * (i === previous ? 0.72 : 1)
        )
      })
      if (max(...score) > 1) {
        active = previous === -1 && abs(turn) > 0.28 ? Number(turn < 0) : Number(score[1]! > score[0]!)
        start = s.seconds
        duration = clamp(0.315 - 0.039 * abs(turn) - 0.1 * s.speed, 0.133, 0.302)
        source = { ...feet[active]! }
        end = place(s, signs[active]!, duration * 0.98)
      }
    }
    return feet
  }
  return update
}

export interface Leg {
  thigh: T.Bone
  knee: T.Bone
  foot: T.Bone
}
type Pair = readonly [Leg, Leg]

// Only sample the boot soles. A marker is retained per longitudinal and
// transverse cell so toe roll and heel strike both survive the reduction.
function probes(mesh: T.SkinnedMesh) {
  const attr = mesh.geometry.getAttribute('position')
  const groups = [new Map<number, number>(), new Map<number, number>()] as const
  for (let i = 0; i < attr.count; i++) {
    const y = attr.getY(i)
    if (y > 0.051) continue
    const group = groups[attr.getX(i) > 0 ? 0 : 1]
    const cell = Math.round(abs(attr.getX(i)) / 0.045) + 64 * Math.round(attr.getZ(i) / 0.036)
    const old = group.get(cell)
    if (old === undefined || attr.getY(old) > y) group.set(cell, i)
  }
  // SkinnedMesh.applyBoneTransform for each marker, with what does not change
  // between frames kept: the marker in bind space, its joints and weights,
  // and per call each joint's skinning matrix. The products are three's own
  // (Vector4 and Vector3 applyMatrix4, addScaledVector), written out in the
  // same order, so the heights are the same to the bit at a fraction of the
  // cost per frame without a JIT (iPhone).
  const index = mesh.geometry.getAttribute('skinIndex') as T.BufferAttribute,
    weight = mesh.geometry.getAttribute('skinWeight') as T.BufferAttribute
  const { bones, boneInverses } = mesh.skeleton
  const skin = new T.Vector4(),
    load = new T.Vector4()
  const markers = groups.map((g) =>
    [...g.values()].map((i) => {
      const base = new T.Vector4(attr.getX(i), attr.getY(i), attr.getZ(i), 1).applyMatrix4(mesh.bindMatrix)
      skin.fromBufferAttribute(index, i)
      load.fromBufferAttribute(weight, i)
      const joints: number[] = []
      for (let k = 0; k < 4; k++) if (load.getComponent(k) !== 0) joints.push(skin.getComponent(k), load.getComponent(k))
      return { x: base.x, y: base.y, z: base.z, w: base.w, joints }
    }),
  )
  const matrices = bones.map(() => new T.Matrix4())
  const stamps = bones.map(() => -1)
  let call = 0
  return markers.map((list) => {
    if (!list.length) throw Error('No markers under boot')
    return (mat: T.Matrix4) => {
      call++
      const n = mesh.bindMatrixInverse.elements,
        m = mat.elements
      let z = Infinity
      for (const { x, y, z: bz, w, joints } of list) {
        let px = 0,
          py = 0,
          pz = 0
        for (let j = 0; j < joints.length; j += 2) {
          const b = joints[j]!,
            s = joints[j + 1]!
          if (stamps[b] !== call) {
            matrices[b]!.multiplyMatrices(bones[b]!.matrixWorld, boneInverses[b]!)
            stamps[b] = call
          }
          const e = matrices[b]!.elements
          px += (e[0]! * x + e[4]! * y + e[8]! * bz + e[12]! * w) * s
          py += (e[1]! * x + e[5]! * y + e[9]! * bz + e[13]! * w) * s
          pz += (e[2]! * x + e[6]! * y + e[10]! * bz + e[14]! * w) * s
        }
        let d = 1 / (n[3]! * px + n[7]! * py + n[11]! * pz + n[15]!)
        const lx = (n[0]! * px + n[4]! * py + n[8]! * pz + n[12]!) * d,
          ly = (n[1]! * px + n[5]! * py + n[9]! * pz + n[13]!) * d,
          lz = (n[2]! * px + n[6]! * py + n[10]! * pz + n[14]!) * d
        d = 1 / (m[3]! * lx + m[7]! * ly + m[11]! * lz + m[15]!)
        z = min(z, (m[2]! * lx + m[6]! * ly + m[10]! * lz + m[14]!) * d)
      }
      return z
    }
  })
}
const axis = (v: T.Vector3, angle: number) => new T.Quaternion().setFromAxisAngle(v, angle)
const align = (a: T.Vector3, b: T.Vector3) => new T.Quaternion().setFromUnitVectors(a.normalize(), b.normalize())

/** Adjust the sampled clips in the player's own metre-scale coordinates.
 * No scene-specific plane, turns, or timing are involved. */
export function support(root: T.Group, mesh: T.SkinnedMesh, legs: Pair, floor: Height) {
  const spots = footprints()
  const soles = probes(mesh)
  const pin = signs.map(() => ({ ...print(), held: false, phase: 0 }))
  const inv = new T.Matrix4()
  const inverse = new T.Quaternion()
  const measured = (b: T.Object3D) => vec().setFromMatrixPosition(b.matrixWorld).applyMatrix4(inv)
  const orientation = (b: T.Object3D) =>
    new T.Quaternion().setFromRotationMatrix(new T.Matrix4().extractRotation(b.matrixWorld)).premultiply(inverse)
  let last = -1,
    previousX = 0,
    previousY = 0
  return function fit(s: Movement, phase: number, w: number, fast: number) {
    // A warp can arrive at a paused time. A planted foot must never pull
    // a leg towards the previous street after a discontinuity.
    const moved = hypot(previousX - s.x, previousY - s.y)
    const reset =
      !s.continuous ||
      last < 0 ||
      last > s.seconds ||
      s.seconds - last > 0.271 ||
      moved > 0.324 + s.speed * max(0, s.seconds - last)
    previousX = s.x
    previousY = s.y
    last = s.seconds
    const prints = spots(s, reset)
    const idle = 1 - smooth(s.speed, 0.092, 0.813)
    const twist = prints[0].lift - prints[1].lift
    const { x, y, yaw } = s
    const ct = cos(yaw),
      st = sin(yaw)
    root.position.x += st * twist * 0.43 * idle
    root.position.y -= ct * twist * 0.43 * idle
    root.updateMatrixWorld(true)
    inv.copy(root.matrixWorld).invert()
    inverse.setFromRotationMatrix(new T.Matrix4().extractRotation(inv))
    const model = new T.Matrix4().multiplyMatrices(inv, mesh.matrixWorld)
    const base = root.position.z
    let drop = 0
    const plans = legs.map(({ thigh, knee, foot }, i) => {
      const a = measured(thigh),
        b = measured(knee),
        c = measured(foot)
      const hi = b.clone().sub(a),
        lo = c.clone().sub(b)
      const l = hi.length(),
        r = lo.length()
      const soleZ = soles[i]!(model)
      const stance = prints[i]!
      const time = (phase + i * 0.5 + lerp(0.72, 0.697, fast)) % 1
      const dw = lerp(0.544, 0.18, fast)
      const contact = smooth(time, 0.016, 0.081) * (1 - smooth(time, dw - 0.067, dw + 0.009))
      const grip = pin[i]!
      const moving = w * (1 - idle)
      let dx = c.x,
        dy = c.y,
        angle = 0
      if (reset || !s.continuous || contact < 0.001 || moving < 0.56) grip.held = false
      else {
        if (!grip.held || time < grip.phase) {
          grip.x = x + ct * dx - st * dy
          grip.y = y + st * dx + ct * dy
          grip.yaw = yaw
        }
        grip.phase = time
        grip.held = true
        const u = grip.x - x,
          v = grip.y - y
        const strength = smooth(moving, 0.56, 0.89) * contact
        dx += clamp(ct * u + st * v - dx, -0.085, 0.085) * strength
        dy += clamp(ct * v - st * u - dy, -0.07, 0.07) * strength
        angle = clamp(deltaAngle(yaw, grip.yaw), -0.37, 0.37) * strength
      }
      const u = stance.x - root.position.x,
        v = stance.y - root.position.y
      dx = lerp(dx, ct * u + st * v, idle)
      dy = lerp(dy, ct * v - st * u, idle)
      angle = lerp(angle, clamp(deltaAngle(yaw, stance.yaw), -0.94, 0.94), idle)
      const gx = root.position.x + ct * dx - st * dy,
        gy = root.position.y + ct * dy + st * dx
      const dir = yaw + angle + 0.127 * signs[i]!
      const px = cos(dir),
        py = sin(dir)
      const h = floor(gx, gy),
        heel = floor(gx - px * 0.077, gy - py * 0.077),
        toe = floor(gx + px * 0.167, gy + py * 0.167)
      const slope = clamp(Math.atan2(heel - toe, 0.244), -0.208, 0.208)
      const terrain = clamp(max(h, heel - 0.077 * sin(slope), toe + 0.167 * sin(slope)) - floor(x, y), -0.155, 0.155)
      const lock = 1 - (1 - idle) * (1 - contact)
      const above = base + soleZ - floor(x, y)
      const lift = lerp(max(0, above), stance.lift, idle) * (1 - contact * moving)
      const clearance = 0.002 + terrain + lift
      const target = vec(dx, dy, c.z + clearance - above)
      const gap = (target.x - a.x) ** 2 + (target.y - a.y) ** 2
      const allowance = sqrt(max(0.01, (l + r - 0.0003) ** 2 - gap))
      drop = min(drop, target.z + allowance - a.z)
      return {
        a,
        b,
        c,
        hi,
        lo,
        l,
        r,
        thigh,
        knee,
        foot,
        target,
        angle,
        slope: slope * lock,
        parent: orientation(thigh.parent!),
        upper: orientation(thigh),
        lower: orientation(knee),
        boot: orientation(foot),
      }
    })
    drop = clamp(drop, -0.155, 0)
    root.position.z += drop
    for (const p of plans) {
      const { a, b, hi, lo, l, r, thigh, knee, foot, target, angle, slope, parent, upper, lower, boot } = p
      target.z -= drop
      const path = target.clone().sub(a)
      const d = clamp(path.length(), 0.06, l + r - 0.0001)
      path.normalize()
      const mid = (l * l - r * r + d * d) / (2 * d)
      const lift = sqrt(max(0, l * l - mid * mid))
      const pole = b.clone().sub(a)
      pole.addScaledVector(path, -pole.dot(path))
      if (pole.x < 0.009) pole.x = 0.009
      pole.addScaledVector(path, -pole.dot(path)).normalize()
      const bent = a.clone().addScaledVector(path, mid).addScaledVector(pole, lift)
      const u = align(hi, bent.clone().sub(a)).multiply(upper)
      const v = align(lo, target.clone().sub(bent)).multiply(lower)
      const rot = axis(up, angle).multiply(axis(horizontal, slope)).multiply(boot)
      thigh.quaternion.copy(parent.invert().multiply(u))
      knee.quaternion.copy(u.invert().multiply(v))
      foot.quaternion.copy(v.invert().multiply(rot))
    }
  }
}
