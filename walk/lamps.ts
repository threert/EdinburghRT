// The lamps of the street: where they hang, and how bright each one is.
import { smoothstep } from './math.ts'
import type { Moment } from './relight.ts'

// The luminaire centres in the survey's Z-up metres.
// Short range exterior bulbs, the three deep vaults and the cathedral pair
// are different loads on the same street circuit.
export const fixtures = [
  { at: [-32.677, 302.023, 90.364], cd: 49, range: 10, radius: 0.04, bank: -1 },
  { at: [-39.98, 302.505, 90.364], cd: 49, range: 10, radius: 0.04, bank: 0 },
  { at: [-47.282, 302.987, 90.364], cd: 49, range: 10, radius: 0.04, bank: 0 },
  { at: [-23.39, 305.71, 89.67], cd: 35, range: 11, radius: 0.038, bank: 1 },
  { at: [-20.81, 305.54, 89.67], cd: 35, range: 11, radius: 0.038, bank: 1 },
  { at: [15.849, 302.256, 90.293], cd: 32, range: 9, radius: 0.02, bank: 2 },
  { at: [47.63, 331.214, 91.531], cd: 56, range: 12, radius: 0.045, bank: 3 },
  { at: [48.076, 335.688, 91.531], cd: 56, range: 12, radius: 0.045, bank: 3 },
] as const

/** The colours of their light, as a display has them. */
export const lampColour = (bank: number) => (bank < 1 ? 0xffbf84 : bank === 3 ? 0xffcc98 : 0xffac65)
/** Of the lanterns along the High Street: those with old glass, and the others. */
export const lanternColour = { warm: 0xffb870, cool: 0xffd1a6 }
/** How much of their power the lanterns have, which hang on the street's circuit too. */
export const lanternPower = (street: number) => smoothstep(street, 0.14, 0.42)

/** Writes how much of its power each fixture has, 0 to 1. The first hangs on a switch of its own. The banks of the
 * street's circuit come on one after the other, and the cathedral's pair can be switched lamp by lamp. */
export function lightLamps(power: number[], { street, lamp, porch }: Pick<Moment, 'street' | 'lamp' | 'porch'>) {
  for (let i = 0; i < fixtures.length; i++) {
    const { bank } = fixtures[i]!
    const start = 0.1 + 0.18 * bank
    const enabled = bank !== 3 || (porch & (i === 6 ? 1 : 2)) !== 0
    power[i] = bank < 0 ? Number(lamp) : enabled ? smoothstep(street, start, start + 0.21) : 0
  }
  return power
}
