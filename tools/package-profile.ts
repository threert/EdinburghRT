import project from '../threert.json' with { type: 'json' }

export interface LightingPlan {
  format?: number
  build?: number
  renderer?: string
  hybrid?: Record<string, unknown>
  hybridV2?: Record<string, unknown>
}

// A 0.6.0–0.6.6 player passes only hybrid to the renderer. Check the exact
// lighting it will get, even if the SDK on the publishing machine changes.
export function checkPackageProfile(plan: LightingPlan) {
  if (plan.format !== 1 || plan.build !== project.build || plan.renderer !== 'hybrid')
    throw new Error('Unexpected ThreeRT format, build or renderer')
  const { quality, targetFps, ...overrides } = project.hybrid
  const lighting: Record<string, unknown> = {
    ...overrides, shadowSamples: 10, aoSamples: 0, diffuseSamples: 6,
    rayScale: 0.5, maxTransparentLayers: 8, maxTransmissionCrossings: 8,
  }
  if (quality !== 'high' || !plan.hybrid || Object.keys(plan.hybrid).length !== Object.keys(lighting).length ||
      Object.entries(lighting).some(([key, value]) => plan.hybrid?.[key] !== value))
    throw new Error('Incompatible lighting for older ThreeRT players. Use the SDK pinned in the README and check the expanded high preset.')
  if (plan.hybridV2?.targetFps !== targetFps)
    throw new Error('Missing the frame rate target for newer ThreeRT players')
}
