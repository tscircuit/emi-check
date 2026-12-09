import type { LayerRef } from "circuit-json"
import { distance } from "@tscircuit/math-utils"
import { microstrip, SPEED_OF_LIGHT } from "../emission"
import { ClockNetStageSolver } from "./ClockNetStageSolver"
import type { AnalyzedClockNet } from "./EmiAnalysisState"
import type { GraphicsObject } from "graphics-debug"
import { stageColors, traceLines } from "./visualize-board"

/** Computes quasi-static microstrip Z₀, effective permittivity and distributed capacitance along each clock route. */
export class MicrostripParameterSolver extends ClockNetStageSolver {
  override analyzeNet(net: AnalyzedClockNet) {
    const { options } = this.state
    const talliedLayers = new Set<LayerRef>()
    let impedanceLength = 0
    let opticalLengthMm = 0
    for (const trace of net.traces) {
      for (const { a, b, width, layer } of trace.geometry.segments) {
        const reference = options.references[layer]
        if (!reference) talliedLayers.add(layer)
        const length = distance(a, b)
        const impedance = microstrip({
          widthMm: width,
          heightMm: reference?.heightMm ?? options.fallbackHeightMm,
          relativePermittivity: options.er,
        })
        trace.lengthMm += length
        net.lengthMm += length
        impedanceLength += impedance.ohms * length
        const opticalLength =
          Math.sqrt(impedance.effectivePermittivity) * length
        trace.opticalLengthMm += opticalLength
        net.traceCapacitanceF +=
          (opticalLength * 1e-3) / (SPEED_OF_LIGHT * impedance.ohms)
      }
      opticalLengthMm += trace.opticalLengthMm
    }
    net.talliedLayers = [...talliedLayers]
    net.ohms = net.lengthMm ? impedanceLength / net.lengthMm : null
    net.effectivePermittivity = net.lengthMm
      ? (opticalLengthMm / net.lengthMm) ** 2
      : options.er
  }

  override visualizeStage(): GraphicsObject {
    return {
      lines: this.state.nets.flatMap((net) =>
        net.traces.flatMap(({ geometry }) =>
          traceLines(geometry, {
            strokeColor: stageColors.clock,
            label: `${net.name} Z₀ ${net.ohms?.toFixed(0)} Ω, εeff ${net.effectivePermittivity.toFixed(2)}`,
            layer: "clock",
          }),
        ),
      ),
    }
  }
}
