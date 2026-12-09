import type { BasePipelineSolver } from "@tscircuit/solver-utils"
import type { EmiAnalysisState } from "./EmiAnalysisState"

export function shareAnalysisState(
  pipeline: BasePipelineSolver<unknown> & { state: EmiAnalysisState },
): [{ state: EmiAnalysisState }] {
  return [{ state: pipeline.state }]
}
