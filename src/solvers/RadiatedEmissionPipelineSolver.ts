import {
  BasePipelineSolver,
  type BaseSolver,
  type PipelineStep,
  definePipelineStep,
} from "@tscircuit/solver-utils"
import type { CircuitJson } from "circuit-json"
import type { EmiConfig } from "../types"
import { ClockAggressorExtractionSolver } from "./ClockAggressorExtractionSolver"
import { EmcDesignRuleSolver } from "./EmcDesignRuleSolver"
import type { EmiAnalysisState } from "./EmiAnalysisState"
import { FarFieldHarmonicEmissionSolver } from "./FarFieldHarmonicEmissionSolver"
import { MicrostripParameterSolver } from "./MicrostripParameterSolver"
import { NetlistConnectivitySolver } from "./NetlistConnectivitySolver"
import { ReferenceConductorExtractionSolver } from "./ReferenceConductorExtractionSolver"
import { ReferencePlaneContinuitySolver } from "./ReferencePlaneContinuitySolver"
import { ReturnLoopParasiticSolver } from "./ReturnLoopParasiticSolver"
import { ReturnPathVisibilityGraphSolver } from "./ReturnPathVisibilityGraphSolver"
import { assembleEmiReport } from "./assemble-emi-report"
import { createEmiAnalysisState } from "./create-emi-analysis-state"
import { readCachedNetReports } from "./read-cached-net-reports"
import { shareAnalysisState } from "./share-analysis-state"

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
