import { BaseSolver } from "@tscircuit/solver-utils"
import type { AnalyzedClockNet, EmiAnalysisState } from "./EmiAnalysisState"

/** Advances one uncached clock net per step. */
export abstract class ClockNetStageSolver extends BaseSolver {
  state: EmiAnalysisState
  netIndex = 0

  constructor({ state }: { state: EmiAnalysisState }) {
    super()
    this.state = state
  }

  abstract analyzeNet(net: AnalyzedClockNet): void

  override _step() {
    const { nets } = this.state
    while (nets[this.netIndex]?.report) this.netIndex++
    const net = nets[this.netIndex++]
    if (!net) {
      this.solved = true
      return
    }
    this.analyzeNet(net)
  }

  override getConstructorParams() {
    return [{ state: this.state }]
  }

  override getOutput() {
    return this.state
  }
}
