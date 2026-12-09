import type { CircuitJson } from "circuit-json"
import {
  BasePipelineSolver,
  type BaseSolver,
  definePipelineStep,
  type PipelineStep,
} from "@tscircuit/solver-utils"
import { version } from "../../package.json"
import type { EmiConfig, EmiNetReport } from "../types"
import { ClockAggressorExtractionSolver } from "./ClockAggressorExtractionSolver"
import { EmcDesignRuleSolver } from "./EmcDesignRuleSolver"
import {
  type AnalyzedClockNet,
  createEmiAnalysisState,
  type EmiAnalysisState,
} from "./EmiAnalysisState"
import { FarFieldHarmonicEmissionSolver } from "./FarFieldHarmonicEmissionSolver"
import { MicrostripParameterSolver } from "./MicrostripParameterSolver"
import { NetlistConnectivitySolver } from "./NetlistConnectivitySolver"
import { ReferenceConductorExtractionSolver } from "./ReferenceConductorExtractionSolver"
import { ReferencePlaneContinuitySolver } from "./ReferencePlaneContinuitySolver"
import { ReturnLoopParasiticSolver } from "./ReturnLoopParasiticSolver"
import { ReturnPathVisibilityGraphSolver } from "./ReturnPathVisibilityGraphSolver"

const estimate =
  "Analytic ranking estimate with no hardware calibration. Compliance requires measurements."

function netNotes({
  net,
  state,
}: { net: AnalyzedClockNet; state: EmiAnalysisState }) {
  const source = net.source!
  const notes: string[] = []
  if (source.kind === "crystal")
    notes.push(
      "Crystal overtones use the trapezoid envelope with additional attenuation (crystalHarmonicDbc, default -30 dB).",
    )
  if (net.detectedSources > 1) {
    notes.push(
      net.annotation
        ? "Multiple clock components share the net. The annotation overrides the frequency."
        : "Multiple clock components share the net. The spectrum with the tightest modeled margin is shown.",
    )
  }
  if (!state.outline.length)
    notes.push("Board outline unavailable. Edge clearance was skipped.")
  if (!net.lengthMm)
    notes.push(
      "No routed planar trace geometry. The PCB loop estimate is unavailable.",
    )
  if (net.talliedLayers.length)
    notes.push(
      "No stackup reference defined for: " + net.talliedLayers.join(", "),
    )
  if (net.returnPaths.some(({ status }) => status === "disconnected")) {
    notes.push(
      "Disconnected returns use the configured fallback offset for loop area and inductance.",
    )
  }
  if (source.cable?.commonModeFraction !== undefined) {
    notes.push(
      "Low-confidence common-mode cable estimate uses the supplied current fraction.",
    )
  } else if (net.returnInductanceH && (source.cable || state.boardLengthM)) {
    notes.push(
      source.cable
        ? "Low-confidence cable estimate driven by the return detour voltage."
        : "Low-confidence board-as-dipole estimate driven by the return detour voltage.",
    )
  }
  const { maxHarmonics, maxFrequencyHz } = state.options
  if ((2 * maxHarmonics + 1) * source.frequencyHz <= maxFrequencyHz) {
    notes.push(
      "Harmonic count cap reached before the requested frequency ceiling.",
    )
  }
  return notes
}

function netReport({
  net,
  state,
}: { net: AnalyzedClockNet; state: EmiAnalysisState }): EmiNetReport {
  return {
    id: net.id,
    name: net.name,
    sourceTraceIds: net.sourceTraceIds,
    pcbTraceIds: net.pcbTraceIds,
    source: net.source!,
    traceLengthMm: net.lengthMm,
    impedanceOhms: net.ohms,
    kneeFrequencyHz: net.kneeFrequencyHz,
    lengthLimitMm: net.lengthLimitMm,
    loopAreaMm2: net.loopAreaMm2,
    gapAreaMm2: net.gapAreaMm2,
    uncoveredLengthMm: net.uncoveredLengthMm,
    returnDetourMm: net.returnDetourMm,
    returnInductanceH: net.returnInductanceH,
    returnPaths: net.returnPaths,
    violations: net.violations,
    harmonics: net.harmonics,
    worstMargin: net.worstMargin,
    notes: netNotes({ net, state }),
  }
}

function readCachedNetReports(state: EmiAnalysisState) {
  for (const net of state.nets) net.report = state.cache.lookup(net.cacheInput)
}

function assembleEmiReport(state: EmiAnalysisState) {
  for (const net of state.nets) {
    if (net.report) continue
    net.report = netReport({ net, state })
    state.cache.store({ input: net.cacheInput, result: net.report })
  }
  const nets = state.nets
    .map(({ report }) => report!)
    .sort(
      (a, b) =>
        (a.worstMargin?.marginDb ?? Infinity) -
          (b.worstMargin?.marginDb ?? Infinity) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    )
  const notes: string[] = []
  if (!nets.length)
    notes.push(
      "No clock nets were detected. Use config.nets to annotate the signals of interest.",
    )
  const { board, config } = state
  if (
    !config.stackup?.layers &&
    board?.num_layers !== 2 &&
    board?.num_layers !== 4
  ) {
    notes.push(
      board?.num_layers
        ? "Assumed equal layer spacing. Supply stackup.layers for measured depths."
        : "Assumed a two-layer board because a layer count was unavailable.",
    )
  }
  state.report = {
    version,
    estimate,
    nets,
    standards: state.options.standards,
    cache: state.cache.stats,
    notes,
  }
}

function shareAnalysisState(
  pipeline: RadiatedEmissionPipelineSolver,
): [{ state: EmiAnalysisState }] {
  return [{ state: pipeline.state }]
}

/** Estimates radiated emissions of routed clock nets and their margins against FCC Part 15 and CISPR 32 limits. */
export class RadiatedEmissionPipelineSolver extends BasePipelineSolver<{
  circuitJson: CircuitJson
  config?: EmiConfig
}> {
  state: EmiAnalysisState

  pipelineDef: PipelineStep<BaseSolver>[] = [
    definePipelineStep(
      "netlistConnectivitySolver",
      NetlistConnectivitySolver,
      shareAnalysisState,
    ),
    definePipelineStep(
      "clockAggressorExtractionSolver",
      ClockAggressorExtractionSolver,
      shareAnalysisState,
    ),
    definePipelineStep(
      "referenceConductorExtractionSolver",
      ReferenceConductorExtractionSolver,
      shareAnalysisState,
      { onSolved: (pipeline) => readCachedNetReports(pipeline.state) },
    ),
    definePipelineStep(
      "microstripParameterSolver",
      MicrostripParameterSolver,
      shareAnalysisState,
    ),
    definePipelineStep(
      "referencePlaneContinuitySolver",
      ReferencePlaneContinuitySolver,
      shareAnalysisState,
    ),
    definePipelineStep(
      "returnPathVisibilityGraphSolver",
      ReturnPathVisibilityGraphSolver,
      shareAnalysisState,
    ),
    definePipelineStep(
      "returnLoopParasiticSolver",
      ReturnLoopParasiticSolver,
      shareAnalysisState,
    ),
    definePipelineStep(
      "farFieldHarmonicEmissionSolver",
      FarFieldHarmonicEmissionSolver,
      shareAnalysisState,
    ),
    definePipelineStep(
      "emcDesignRuleSolver",
      EmcDesignRuleSolver,
      shareAnalysisState,
      { onSolved: (pipeline) => assembleEmiReport(pipeline.state) },
    ),
  ]

  constructor(input: { circuitJson: CircuitJson; config?: EmiConfig }) {
    super(input)
    this.state = createEmiAnalysisState(input)
    this.MAX_ITERATIONS = Infinity
  }

  override getConstructorParams() {
    return [this.inputProblem]
  }

  override getOutput() {
    return this.state
  }
}
