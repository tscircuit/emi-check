import { connect } from "../connectivity"
import { EmiStageSolver } from "./EmiStageSolver"

/** Partitions every source and PCB conductor on the board into electrically connected nets. */
export class NetlistConnectivitySolver extends EmiStageSolver {
  override _step() {
    this.state.connectivity = connect(this.state.circuitJson)
    this.solved = true
  }
}
