import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pruneDesktopCopies, setAsideUnlisted } from '../tools/walk-cache.ts'

test('a vehicle change excludes old decoded geometry and preserves work in progress', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'walk-scene-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const folder = join(root, 'walk', 'scene')
  mkdirSync(folder, { recursive: true })
  const files = ['block0.bin', 'fronts.jpg', 'model-y-performance-v2.bin']
  for (const name of [...files, 'model-3.bin', 'model-y.bin', 'model-y-performance.bin']) writeFileSync(join(folder, name), name)
  const backup = setAsideUnlisted(root)
  assert.ok(backup)
  for (const name of ['model-3.bin', 'model-y.bin', 'model-y-performance.bin']) assert.equal(readFileSync(join(backup, name), 'utf8'), name)
  assert.deepEqual(readdirSync(folder).sort(), files)
  assert.equal(setAsideUnlisted(root), undefined)
})

test('incremental desktop builds remove only unused content-addressed copies', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'walk-dist-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const folder = join(root, '_assets')
  mkdirSync(folder)
  const add = (contents: string) => {
    const id = createHash('sha256').update(contents).digest('hex')
    writeFileSync(join(folder, id), contents)
    return id
  }
  const old = add('previous model')
  const current = add('bundled resource')
  const modified = add('local edit')
  writeFileSync(join(folder, modified), 'changed')
  writeFileSync(join(root, 'sample.js'), JSON.stringify({ current }))
  pruneDesktopCopies(root)
  assert.ok(!existsSync(join(folder, old)))
  assert.ok(existsSync(join(folder, current)) && existsSync(join(folder, modified)))
})
