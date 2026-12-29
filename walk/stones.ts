// The vertex colours carry the authored linear albedo. These greyscale
// detail maps were stored in sRGB. Divide by the mean *decoded* luminance
// to preserve the base colour instead of darkening it on every bounce.
export const luminance: Record<string, number> = {
  blocks: 0.414,
  flags: 0.414,
  kirk: 0.465,
  paving: 0.418,
  plaster: 0.413,
  road: 0.417,
  roof: 0.425,
  rubble: 0.438,
  stone: 0.305,
}
/** How deep the relief of a map is on the streets, as `normalScale`; and on what the walk builds beside them. */
export const depth = (map: string) => (['road', 'flags', 'paving'].includes(map) ? 0.21 : 0.32)
export const built: Record<string, number> = { blocks: 0.52, stone: 0.43, roof: 0.39, flags: 0.22, road: 0.25 }
