import assert from 'node:assert/strict'
import test from 'node:test'
import { checkPackageProfile } from '../tools/package-profile.ts'
import project from '../threert.json' with { type: 'json' }

const shell = { format: 1, build: project.build, renderer: 'hybrid' }
const hybrid = {
  upscaler: 'auto', effects: 'world', raySampling: 'sobol', denoiser: 'temporal', renderScale: 0.75,
  coverageRepair: true, maxShadowLights: 11, reflectionSamples: 4, reflectionBounces: 1,
  diffuseBounces: 1, shadowSamples: 10, aoSamples: 0, diffuseSamples: 6, rayScale: 0.5,
  maxTransparentLayers: 8, maxTransmissionCrossings: 8,
}
const plan = { ...shell, hybrid, hybridV2: { targetFps: 60 } }

test('the native release carries portable lighting and the current renderer target', () => {
  checkPackageProfile(plan)
  assert.throws(() => checkPackageProfile({ ...shell, hybrid: project.hybrid }), /older ThreeRT/)
  for (const change of [{ quality: 'high' }, { targetFps: 60 }, { aoSamples: 12 }, { reflectionSamples: 8 }]) {
    assert.throws(() => checkPackageProfile({ ...plan, hybrid: { ...hybrid, ...change } }), /older ThreeRT/)
  }
  assert.throws(() => checkPackageProfile({ ...shell, hybrid }), /frame rate/)
  assert.throws(() => checkPackageProfile({ ...plan, hybridV2: { targetFps: 30 } }), /frame rate/)
  for (const change of [{ build: project.build - 1 }, { format: 2 }, { renderer: 'webgpu' }]) {
    assert.throws(() => checkPackageProfile({ ...plan, ...change }), /format, build or renderer/)
  }
})
