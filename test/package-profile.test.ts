import assert from 'node:assert/strict'
import test from 'node:test'
import { checkPackageProfile } from '../tools/package-profile.ts'
import project from '../threert.json' with { type: 'json' }

const { targetFps, volumetricFog, quality: _, ...base } = project.hybrid
const plan = {
  format: 1, build: project.build, renderer: 'hybrid',
  hybrid: { ...base, shadowSamples: 4 }, hybridV2: { targetFps, volumetricFog },
}

test('the package keeps every lighting setting of the project', () => {
  checkPackageProfile(plan)
  assert.throws(() => checkPackageProfile({ ...plan, hybrid: { ...plan.hybrid, renderScale: 0.5 } }), /renderScale/)
  assert.throws(() => checkPackageProfile({ ...plan, hybridV2: { volumetricFog } }), /targetFps/)
  assert.throws(() => checkPackageProfile({ ...plan, hybridV2: { targetFps } }), /volumetricFog/)
  for (const change of [{ build: project.build - 1 }, { format: 2 }, { renderer: 'webgpu' }])
    assert.throws(() => checkPackageProfile({ ...plan, ...change }), /format, build or renderer/)
})
