import { cju } from "@tscircuit/circuit-json-util"
import type { CircuitJson, LayerRef, PcbBoard, Point } from "circuit-json"
import { netCache } from "../cache"
import type { ClockConnection } from "../clock-source"
import type { ConnectedNet, connect } from "../connectivity"
import type { ReferenceCopper, ReferenceNetName } from "../copper"
import {
  type TraceGeometry,
  type Transition,
  boardOutline,
  bounds,
} from "../geometry"
import { resolveOptions } from "../options"
import type { ReturnSolver } from "../return-solver"
import type {
  ClockSource,
  EmiConfig,
  EmiNetReport,
  EmiReport,
  NetAnnotation,
  ReturnPath,
  ReturnPoint,
  RuleViolation,
} from "../types"

/** A maximal span of one trace whose return either flows directly beneath it or must detour. */
export interface ReturnRun {
  points: Point[]
  layer: LayerRef
  lengthMm: number
  covered: boolean
  coveredBefore: boolean
  coveredAfter: boolean
  returnPoints?: ReturnPoint[]
  returnPath?: ReturnPath
}

export interface AnalyzedTrace {
  geometry: TraceGeometry
  lengthMm: number
  opticalLengthMm: number
  runs: ReturnRun[]
}

export interface AnalyzedClockNet {
  net: ConnectedNet
  id: string
  name: string
  annotation?: NetAnnotation
  sourceTraceIds: string[]
  pcbTraceIds: string[]
  traces: AnalyzedTrace[]
  sources: ClockSource[]
  detectedSources: number
  connections: ClockConnection[]
  vias: Transition[]
  stitching: Map<ReferenceNetName, Transition[]>
  references: ReferenceNetName[]
  cacheInput?: unknown
  lengthMm: number
  ohms: number | null
  effectivePermittivity: number
  traceCapacitanceF: number
  talliedLayers: LayerRef[]
  loopAreaMm2: number
  gapAreaMm2: number
  uncoveredLengthMm: number
  returnDetourMm: number
  returnInductanceH: number
  returnPaths: ReturnPath[]
  source?: ClockSource
  kneeFrequencyHz: number
  lengthLimitMm: number
  harmonics: EmiNetReport["harmonics"]
  worstMargin: EmiNetReport["worstMargin"]
  violations: RuleViolation[]
  report?: EmiNetReport
}

/** The single blackboard every radiated-emission stage reads from and writes to. */
export interface EmiAnalysisState {
  circuitJson: CircuitJson
  config: EmiConfig
  board?: PcbBoard
  outline: Point[]
  boardLengthM: number
  options: ReturnType<typeof resolveOptions>
  layerOrder: Map<LayerRef, number>
  layerDepthsMm: Map<LayerRef, number>
  connectivity?: ReturnType<typeof connect>
  copper?: Map<ReferenceNetName, ReferenceCopper>
  copperHashes?: Map<ReferenceNetName, string>
  returnSolvers: Map<ReferenceNetName, ReturnSolver>
  cache: ReturnType<typeof netCache>
  nets: AnalyzedClockNet[]
  report?: EmiReport
}
