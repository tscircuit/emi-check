import { BaseSolver } from "@tscircuit/solver-utils"
import { connect } from "../connectivity"
import type { EmiAnalysisState } from "./EmiAnalysisState"

/** Partitions every source and PCB conductor on the board into electrically connected nets. */
export class NetlistConnectivitySolver extends BaseSolver {
  state: EmiAnalysisState

  constructor({ state }: { state: EmiAnalysisState }) {
    super()
    this.state = state
  }

  override _step() {
    this.state.connectivity = connect(this.state.circuitJson)
    this.solved = true
  }

  override getConstructorParams() {
    return [{ state: this.state }]
  }

  override getOutput() {
    return this.state
  }
}
