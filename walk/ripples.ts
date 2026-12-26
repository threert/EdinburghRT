import * as T from 'three/webgpu'
import {
  Fn,
  If,
  cameraPosition,
  cameraViewMatrix,
  frameGroup,
  hash,
  materialNormal,
  normalWorldGeometry,
  positionWorld,
  smoothstep,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { origin } from './scene.ts'

// A point on the paving can see at most four impacts. The longest wave
// travels less than half a cell. A different centre is picked every cycle.
function slope(point: T.Node<'vec2'>, time: T.Node<'float'>) {
  const grid = point.mul(1.9).add(512)
  const base = grid.sub(0.5).floor()
  const sum = vec3(0).toVar()
  for (let i = 0; i < 4; i++) {
    const cell = base.add(vec2(i % 2, Math.floor(i / 2)))
    const key = cell.dot(vec2(1, 1024))
    const cycle = time.mul(1.28).add(hash(key))
    const age = cycle.fract()
    const seed = key.add(cycle.floor().mul(1013))
    const centre = cell.add(vec2(hash(seed.add(718)), hash(seed.add(359))))
    const offset = grid.sub(centre).div(1.9)
    const radius = offset.length()
    const distance = radius.sub(age.mul(0.24))
    const crest = smoothstep(-0.095, -0.026, distance).mul(smoothstep(0.006, 0.038, distance).oneMinus())
    const fade = smoothstep(0, 0.07, age).mul(smoothstep(0.15, 1, age).oneMinus())
    const wave = distance.mul(122).sin().mul(crest).mul(fade)
    // Mark the crest and a short wake for the temporal resolve. A static
    // paving stone can reflect an entirely different lamp from frame to frame.
    const wake = smoothstep(-0.14, -0.07, distance).mul(smoothstep(0.003, 0.044, distance).oneMinus())
    sum.addAssign(vec3(offset.mul(wave.div(radius.max(0.012))), wake.mul(fade)))
  }
  return sum
}

export function ripples(ceiling: (world: T.Node<'vec3'>) => T.Node<'float'>) {
  const rain = uniform(new T.Vector2()).setGroup(frameGroup)

  const surface = Fn(() => {
    const wave = vec3(0).toVar()
    const distance = positionWorld.sub(cameraPosition).length()
    const visible = rain.y.greaterThan(0).and(distance.lessThan(15)).and(normalWorldGeometry.y.greaterThan(0.93))
    If(visible, () => {
      const roof = ceiling(positionWorld)
      If(positionWorld.y.add(origin[2] + 0.1).greaterThanEqual(roof), () => {
        const fade = smoothstep(4, 15, distance).oneMinus()
        wave.assign(slope(positionWorld.xz, rain.x).mul(fade).mul(rain.y))
      })
    })
    return wave
  })().toVar()

  function normal(puddle: boolean) {
    const delta = surface.xy.mul(puddle ? 0.16 : 0.118)
    const tilt = cameraViewMatrix.mul(vec4(delta.x, 0, delta.y, 0)).xyz
    return materialNormal.add(tilt).normalize()
  }

  return {
    /** The seconds, and how much it rains. */
    rain,
    normal,
    response: surface.z.mul(2.5).saturate(),
    update(seconds: number, strength: number) {
      rain.value.set(seconds, strength)
    },
  }
}
