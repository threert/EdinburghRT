// What the walk uses of `@threert/three/still` (tsconfig.json), so that it is checked against its own three.js and by its
// own rules. The code comes with tools/sdk.ts.
import type * as T from 'three/webgpu'

export type Channel = { kind: 'sky' | 'lamps' | 'sun' | 'sun-sent' | 'lamps-sent' | 'lamp'; of: number; full: number }
export type Surface = { key: string }
/** still.json. The rest of it is for ThreeRT to read. */
export type Plan = { surfaces: Surface[]; channels: Channel[] }
export type Moment = { at: number; sky: Record<string, T.Color>; sun: T.Color; lamps?: Record<string, T.Color> }
export type Level = { start: number; count: number; error: number }
export type United = { mesh: T.Mesh; levels: Level[]; from: T.Mesh[]; update?: () => void }

export const TRACED_LAYER: number
export function unite(meshes: Iterable<T.Mesh>, levels?: (mesh: T.Mesh) => Level[] | undefined, options?: { shining?: boolean; together?: boolean }): United[]
export function stillLit(from: T.MeshStandardMaterial, light: StillLight): T.MeshStandardNodeMaterial

export class StillScene {
  constructor(plan: Plan, data: ArrayBuffer, options: {
    material(surface: Surface): T.Material | undefined
    mesh?(surface: Surface): Partial<Pick<T.Mesh, 'castShadow' | 'receiveShadow' | 'renderOrder'>> | undefined
    unite?: boolean
    pieces?: boolean
  })
  readonly group: T.Group
  readonly geometries: T.BufferGeometry[]
  pieces: boolean
  mesh(key: string): T.Mesh | undefined
  traced(error: number | ((name: string) => number)): void
  choose(camera: T.PerspectiveCamera, height: number, pixels: number, cast?: { reach: number }): void
}

export class StillLight {
  constructor(plan: Plan)
  set(moment: Moment, towards?: T.Vector3): void
}

export class StillAir {
  constructor(plan: Plan, data: ArrayBuffer)
  light(lamps: readonly T.PointLight[]): T.Light
  context(): T.ContextNode<never>
  set(renderer: T.WebGPURenderer, moment: Moment): void
}
