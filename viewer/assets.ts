export type RGB = readonly [red: number, green: number, blue: number]
export type MeshGroup = readonly [
  vertexCount: number,
  material: string,
  roughness: number,
  metalness: number,
  emission: number,
  tint?: RGB,
]
/** Each geometry block contains non-indexed, Z-up meshes in metres. */
interface MeshBlock {
  name: `block${number}.bin`
  groups: MeshGroup[]
}
export interface HeightGrid {
  ox: number
  oy: number
  width: number
  height: number
  scale: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function isGroup(value: unknown): value is MeshGroup {
  if (!Array.isArray(value) || (value.length !== 5 && value.length !== 6)) return false
  const [count, tag, roughness, metalness, emission, tint]: unknown[] = value
  return (
    isSize(count) &&
    count % 3 === 0 &&
    typeof tag === 'string' &&
    /^[a-z][a-z-]*$/.test(tag) &&
    [roughness, metalness, emission].every(isFiniteNumber) &&
    (tint === undefined
      ? emission === 0
      : Array.isArray(tint) && tint.length === 3 && tint.every(isFiniteNumber))
  )
}

function isBlock(block: unknown): block is MeshBlock {
  return (
    isRecord(block) &&
    typeof block.name === 'string' &&
    /^block\d+\.bin$/.test(block.name) &&
    Array.isArray(block.groups) &&
    block.groups.length > 0 &&
    block.groups.every(isGroup)
  )
}

export function parseBlocks(value: unknown): MeshBlock[] {
  if (
    !isRecord(value) ||
    !Array.isArray(value.parts) ||
    !value.parts.length ||
    !value.parts.every(isBlock)
  ) {
    throw new Error('Invalid mesh blocks in city.json')
  }
  return value.parts
}

export function parseGrid(value: unknown): HeightGrid {
  if (isRecord(value)) {
    const { ox, oy, scale, width, height } = value
    if (
      isFiniteNumber(ox) &&
      isFiniteNumber(oy) &&
      isFiniteNumber(scale) &&
      scale > 0 &&
      isSize(width) &&
      isSize(height)
    ) {
      return { ox, oy, scale, width, height }
    }
  }
  throw new Error('Invalid height grid')
}

export async function read(name: `${string}.bin`): Promise<ArrayBuffer>
export async function read(
  name: 'city.json' | 'ground.json' | 'paving-height.json' | 'light.json' | 'still.json',
): Promise<unknown>
export async function read(name: string): Promise<unknown> {
  const response = await fetch('/scene/' + name)
  if (!response.ok) throw new Error(name + ' ' + response.status)
  return name.endsWith('.json') ? response.json() : response.arrayBuffer()
}
