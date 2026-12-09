import { SPEED_OF_LIGHT } from "./emission"

/** Guided λ/20 length at a frequency, in mm. */
export function guidedLengthLimitMm({
  frequencyHz,
  effectivePermittivity,
}: { frequencyHz: number; effectivePermittivity: number }) {
  return (
    (SPEED_OF_LIGHT * 1000) /
    (frequencyHz * Math.sqrt(effectivePermittivity) * 20)
  )
}
