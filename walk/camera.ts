import type { PerspectiveCamera } from 'three/webgpu'
import type { View } from './play.ts'
import { origin } from './site.ts'

/** Gives three.js the view of the walk. */
export function aim(camera: PerspectiveCamera, { x, y, eye, yaw, pitch, fov }: View) {
  camera.position.set(x - origin[0], eye - origin[2], origin[1] - y)
  camera.rotation.set(pitch, yaw - Math.PI / 2, 0, 'YXZ')
  camera.fov = fov
  camera.updateProjectionMatrix()
}
