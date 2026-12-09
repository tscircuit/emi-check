import { connect } from "../connectivity"
import { EmiStageSolver } from "./EmiStageSolver"
import type { GraphicsObject } from "graphics-debug"
import { traceGeometry } from "../geometry"
import { traceLines } from "./visualize-board"

/** Partitions every source and PCB conductor on the board into electrically connected nets. */
export class NetlistConnectivitySolver extends EmiStageSolver {
  override _step() {
    this.state.connectivity = connect(this.state.circuitJson)
    this.solved = true
  }

  override visualizeStage(): GraphicsObject {
    return {
      lines: (this.state.connectivity?.all ?? []).flatMap((net, index) =>
        net.pcbTraces.flatMap((trace) =>
          traceLines(traceGeometry(trace), {
            strokeColor: `hsl(${(index * 67) % 360}, 70%, 45%)`,
            label: net.names[0],
            layer: "nets",
          }),
        ),
      ),
    }
  }
}
