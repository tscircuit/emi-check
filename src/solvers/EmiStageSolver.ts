import { BaseSolver } from "@tscircuit/solver-utils"
import { type GraphicsObject, mergeGraphics } from "graphics-debug"
import type { EmiAnalysisState } from "./EmiAnalysisState"
import { visualizeBoard } from "./visualize-board"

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

  /** What this stage adds to the analysis, drawn over the board backdrop. */
  abstract visualizeStage(): GraphicsObject

  override visualize(): GraphicsObject {
    return {
      ...mergeGraphics(visualizeBoard(this.state), this.visualizeStage()),
      title: this.getSolverName(),
    }
  }
}
