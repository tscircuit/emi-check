import type { AnalyzedClockNet } from "./EmiAnalysisState"
import { EmiStageSolver } from "./EmiStageSolver"

/** Advances one uncached clock net per step. */
export abstract class ClockNetStageSolver extends EmiStageSolver {
  netIndex = 0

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
}
