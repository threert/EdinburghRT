import { unpack } from '../tools/figure.ts'
import { locomotion } from '../walk/humanoid.ts'

export { unpack }

export async function fixture(floor: (x: number, y: number) => number) {
  const data = await unpack('space-marine')
  return { ...locomotion(data.scene, data.animations, floor), ...data }
}
