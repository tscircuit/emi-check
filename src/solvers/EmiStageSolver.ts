import { BaseSolver } from "@tscircuit/solver-utils"
import type { EmiAnalysisState } from "./EmiAnalysisState"

/** A pipeline stage that reads and writes the shared radiated-emission analysis state. */
export abstract class EmiStageSolver extends BaseSolver {
  state: EmiAnalysisState

  constructor({ state }: { state: EmiAnalysisState }) {
    super()
    this.state = state
    this.MAX_ITERATIONS = Infinity
  }

  override getConstructorParams() {
    return [{ state: this.state }]
  }
}
