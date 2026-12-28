import project from '../threert.json' with { type: 'json' }

export interface LightingPlan {
  format?: number
  build?: number
  renderer?: string
  hybrid?: Record<string, unknown>
  hybridV2?: Record<string, unknown>
}

// The SDK writes the preset as numbers of its own. Everything the project sets
// itself has to arrive in the package.
export function checkPackageProfile(plan: LightingPlan) {
  if (plan.format !== 1 || plan.build !== project.build || plan.renderer !== 'hybrid')
    throw new Error('Unexpected ThreeRT format, build or renderer')
  const { quality: _, ...settings } = project.hybrid
  const written: Record<string, unknown> = { ...plan.hybrid, ...plan.hybridV2 }
  for (const [key, value] of Object.entries(settings))
    if (written[key] !== value) throw new Error('The package lost hybrid.' + key + '. Use the SDK pinned in the README.')
}
