import limitProfiles from "./limits.json"
import type { EmiNetReport, Harmonic, ClockSource, StandardId } from "./types"

export const SPEED_OF_LIGHT = 299_792_458
const nominalAntennaImpedanceOhms = 150
type LimitBand = [fromMHz: number, toMHz: number | null, level: number]
export const limits = limitProfiles.map(
  ({ id, label, distanceM, bands, unit }) => ({
    id: id as StandardId,
    label,
    distanceM,
    bands: (bands as LimitBand[]).map(
      ([from, to, level]): LimitBand => [
        from,
        to,
        unit === "uv/m" ? 20 * Math.log10(level) : level,
      ],
    ),
  }),
)

export function limitAt(
  standard: (typeof limits)[number],
  frequencyHz: number,
) {
  const mhz = frequencyHz / 1e6
  return standard.bands.find(
    ([from, to]) => mhz >= from && (to === null || mhz <= to),
  )?.[2]
}

export function microstrip({
  widthMm,
  heightMm,
  relativePermittivity,
}: { widthMm: number; heightMm: number; relativePermittivity: number }) {
  const u = widthMm / heightMm
  const adjustment = u < 1 ? 0.04 * (1 - u) ** 2 : 0
  const effectivePermittivity =
    (relativePermittivity + 1) / 2 +
    ((relativePermittivity - 1) / 2) * (1 / Math.sqrt(1 + 12 / u) + adjustment)
  const v =
    u <= 1
      ? 60 * Math.log(8 / u + u / 4)
      : (120 * Math.PI) / (u + 1.393 + 0.667 * Math.log(u + 1.444))
  return { ohms: v / Math.sqrt(effectivePermittivity), effectivePermittivity }
}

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

/** Peak odd-harmonic amplitude of a 50% duty trapezoid with peak-to-peak swing `swing` (Paul, Introduction to EMC). */
export function harmonicCurrent({
  order,
  frequencyHz,
  riseTimeS,
  swing,
}: { order: number; frequencyHz: number; riseTimeS: number; swing: number }) {
  if (order % 2 === 0) return 0
  const cycles = order * frequencyHz * riseTimeS
  const nearest = Math.round(cycles)
  if (nearest > 0 && Math.abs(cycles - nearest) <= 4 * Number.EPSILON * cycles)
    return 0
  const x = Math.PI * cycles
  return (
    ((2 * swing) / (order * Math.PI)) *
    (x === 0 ? 1 : Math.abs(Math.sin(x) / x))
  )
}

/**
 * Use the lumped capacitance for short lines. Fade in the launch impedance from λ/20 to λ/4
 * to avoid a step in the estimated current. Standing-wave peaks are outside this approximation.
 */
export function lineImpedance({
  frequencyHz,
  driverOhms,
  capacitanceF,
  z0,
  electricalLength,
}: {
  frequencyHz: number
  driverOhms: number
  capacitanceF: number
  z0: number | null
  electricalLength: number
}) {
  const reactance = 1 / (2 * Math.PI * frequencyHz * capacitanceF)
  const launchWeight = Math.min(1, Math.max(0, (electricalLength - 0.05) / 0.2))
  return Math.max(
    Math.hypot(driverOhms, reactance),
    (driverOhms + (z0 ?? 0)) * launchWeight,
  )
}

/** Small-loop far field measured over a reflecting ground plane (OATS/SAC): 2 × 1.316e-14 (Ott). */
export function differentialField({
  frequencyHz,
  areaM2,
  currentA,
  distanceM,
}: {
  frequencyHz: number
  areaM2: number
  currentA: number
  distanceM: number
}) {
  return (2.632e-14 * frequencyHz ** 2 * areaM2 * currentA) / distanceM
}

export function commonModeField({
  frequencyHz,
  lengthM,
  currentA,
  distanceM,
}: {
  frequencyHz: number
  lengthM: number
  currentA: number
  distanceM: number
}) {
  return (1.257e-6 * frequencyHz * lengthM * currentA) / distanceM
}

export function dbuvM(fieldVm: number) {
  return fieldVm > 0 ? 20 * (Math.log10(fieldVm) + 6) : null
}

export function spectrum(
  {
    source,
    route,
  }: {
    source: ClockSource
    route: {
      lengthMm: number
      loopAreaMm2: number
      ohms: number | null
      effectivePermittivity: number
      traceCapacitanceF: number
      returnInductanceH?: number
      boardLengthM?: number
    }
  },
  options: {
    standards: StandardId[]
    maxFrequencyHz: number
    maxHarmonics: number
  },
) {
  const standards = limits.filter(({ id }) => options.standards.includes(id))
  const distances = [
    ...new Set(standards.map(({ distanceM }) => distanceM)),
  ].sort((a, b) => a - b)
  const harmonics: Harmonic[] = []
  let worstMargin: EmiNetReport["worstMargin"] = null
  const capacitanceF = route.traceCapacitanceF + source.loadCapacitanceF
  // An open, short dipole has approximately triangular current, with half its length effective.
  const radiatingLengthM =
    source.cable?.lengthM ?? (route.boardLengthM ?? 0) / 2
  const antennaImpedanceOhms =
    source.antennaImpedanceOhms ?? nominalAntennaImpedanceOhms
  const manualFraction = source.cable?.commonModeFraction

  for (let i = 0; i < options.maxHarmonics; i++) {
    const order = 2 * i + 1
    const frequencyHz = order * source.frequencyHz
    if (frequencyHz > options.maxFrequencyHz) break
    const quarterWaveM = SPEED_OF_LIGHT / (4 * frequencyHz)
    const capMm = (1000 * quarterWaveM) / Math.sqrt(route.effectivePermittivity)
    const electricalLength = route.lengthMm / (4 * capMm)
    const effectiveLoopAreaMm2 = route.lengthMm
      ? route.loopAreaMm2 * Math.min(1, capMm / route.lengthMm)
      : 0
    const harmonicDb =
      source.kind === "crystal" && order > 1 ? source.crystalHarmonicDbc : 0
    // RMS current: limits are specified for the RMS field of a CW signal.
    const peak = harmonicCurrent({
      order,
      frequencyHz: source.frequencyHz,
      riseTimeS: source.riseTimeS,
      swing:
        source.driveCurrentA !== undefined
          ? source.driveCurrentA
          : source.amplitudeV,
    })
    const peakA =
      source.driveCurrentA !== undefined
        ? peak
        : peak /
          lineImpedance({
            frequencyHz,
            driverOhms: source.driverOhms,
            capacitanceF,
            z0: route.ohms,
            electricalLength,
          })
    const currentA = (peakA / Math.SQRT2) * 10 ** (harmonicDb / 20)
    const commonModeVoltageV =
      2 * Math.PI * frequencyHz * (route.returnInductanceH ?? 0) * currentA
    const commonModeCurrentA =
      manualFraction === undefined
        ? radiatingLengthM
          ? commonModeVoltageV / antennaImpedanceOhms
          : 0
        : currentA * manualFraction
    const effectiveAntennaLengthM = Math.min(radiatingLengthM, quarterWaveM)
    const fields = distances.map((distanceM) => {
      const differentialVm = differentialField({
        frequencyHz,
        areaM2: effectiveLoopAreaMm2 * 1e-6,
        currentA,
        distanceM,
      })
      const commonModeVm = commonModeField({
        frequencyHz,
        lengthM: effectiveAntennaLengthM,
        currentA: commonModeCurrentA,
        distanceM,
      })
      // Upper envelope for the modeled magnitudes with unknown relative phase and polarization.
      return {
        distanceM,
        differentialVm,
        commonModeVm,
        totalDbuvM: dbuvM(differentialVm + commonModeVm),
      }
    })
    const comparisons: Harmonic["comparisons"] = []
    for (const standard of standards) {
      const limitDbuvM = limitAt(standard, frequencyHz)
      if (limitDbuvM === undefined) continue
      const emissionDbuvM = fields.find(
        ({ distanceM }) => distanceM === standard.distanceM,
      )!.totalDbuvM
      const marginDb =
        emissionDbuvM === null ? null : limitDbuvM - emissionDbuvM
      const comparison = {
        standard: standard.id,
        distanceM: standard.distanceM,
        limitDbuvM,
        emissionDbuvM,
        marginDb,
      }
      comparisons.push(comparison)
      if (
        marginDb !== null &&
        (worstMargin === null || marginDb < worstMargin.marginDb)
      ) {
        worstMargin = { ...comparison, marginDb, frequencyHz, order }
      }
    }
    harmonics.push({
      order,
      frequencyHz,
      currentA,
      commonModeVoltageV,
      commonModeCurrentA,
      effectiveLoopAreaMm2,
      fields,
      comparisons,
    })
  }
  return { harmonics, worstMargin }
}
