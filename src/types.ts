import type { LayerRef, Point } from "circuit-json"

export type StandardId = "fcc-b" | "fcc-a" | "cispr-b" | "cispr-a"

export interface Stackup {
  relativePermittivity?: number
  layers?: { layer: LayerRef; zMm: number }[]
  references?: Partial<Record<LayerRef, { layer: LayerRef; netName: string }>>
}

export type NetAnnotation = (
  | { netName: string; source_trace_id?: never }
  | { source_trace_id: string; netName?: never }
) & {
  frequencyHz: number
  riseTimeS?: number
  amplitudeV?: number
  driveCurrentA?: number
  driverOhms?: number
  loadCapacitanceF?: number
  crystalHarmonicDbc?: number
  antennaImpedanceOhms?: number
  cable?: { lengthM: number; commonModeFraction?: number }
}

export interface EmiConfig {
  nets?: NetAnnotation[]
  stackup?: Stackup
  groundNet?: string
  boardEdgeMm?: number
  stitchingViaMm?: number
  crystalDistanceMm?: number
  sampleStepMm?: number
  returnSearchMm?: number
  maxFrequencyHz?: number
  maxHarmonics?: number
  standards?: StandardId[]
  cacheDir?: string | false
}

export interface ClockSource {
  kind: "crystal" | "oscillator" | "annotated"
  frequencyHz: number
  riseTimeS: number
  amplitudeV: number
  driverOhms: number
  loadCapacitanceF: number
  crystalHarmonicDbc: number
  antennaImpedanceOhms?: number
  driveCurrentA?: number
  cable?: NetAnnotation["cable"]
}

export type RuleId =
  | "plane-gap"
  | "missing-reference-plane"
  | "disconnected-return"
  | "electrically-long"
  | "board-edge"
  | "unstitched-layer-change"
  | "crystal-distance"

export interface RuleViolation {
  rule: RuleId
  location: Point
  layer?: LayerRef
  pcbTraceId?: string
  message: string
  severity?: "critical"
}

export interface ReturnPoint extends Point {
  layer: LayerRef
}

export interface ReturnPath {
  pcbTraceId: string
  signalLayer: LayerRef
  status: "direct" | "detour" | "disconnected"
  points: ReturnPoint[]
  loopPolygon: Point[]
  detourLengthMm: number
  projectedAreaMm2: number
}

export interface HarmonicComparison {
  standard: StandardId
  distanceM: number
  limitDbuvM: number
  emissionDbuvM: number | null
  marginDb: number | null
}

export interface Harmonic {
  order: number
  frequencyHz: number
  currentA: number
  commonModeVoltageV: number
  commonModeCurrentA: number
  effectiveLoopAreaMm2: number
  fields: {
    distanceM: number
    differentialVm: number
    commonModeVm: number
    totalDbuvM: number | null
  }[]
  comparisons: HarmonicComparison[]
}

export interface EmiNetReport {
  id: string
  name: string
  sourceTraceIds: string[]
  pcbTraceIds: string[]
  source: ClockSource
  traceLengthMm: number
  impedanceOhms: number | null
  kneeFrequencyHz: number
  lengthLimitMm: number
  loopAreaMm2: number
  gapAreaMm2: number
  uncoveredLengthMm: number
  returnDetourMm: number
  returnInductanceH: number
  returnPaths: ReturnPath[]
  violations: RuleViolation[]
  harmonics: Harmonic[]
  worstMargin:
    | (Omit<HarmonicComparison, "marginDb"> & {
        marginDb: number
        frequencyHz: number
        order: number
      })
    | null
  notes: string[]
}

export interface EmiReport {
  version: string
  estimate: string
  nets: EmiNetReport[]
  standards: StandardId[]
  cache: { hits: number; misses: number }
  notes: string[]
}
