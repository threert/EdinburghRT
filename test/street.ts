// The ground of the walk, as every client has it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseGrid } from '../walk/assets.ts'
import { survey } from '../walk/district.ts'
import { actors } from '../walk/walkers.ts'

const base = join(import.meta.dirname, '../walk/scene')
const grid = (name: string) => parseGrid(JSON.parse(readFileSync(join(base, name + '.json'), 'utf8')))
const buf = (name: string) => new Uint8Array(readFileSync(join(base, name + '.bin'))).buffer
export const street = survey(
  grid('ground'),
  new Float32Array(buf('ground')),
  grid('paving-height'),
  new Uint16Array(buf('paving-height')),
  actors,
)
