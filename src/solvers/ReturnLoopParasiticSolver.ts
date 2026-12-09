import { type VectorArea, addLoopArea } from "../add-loop-area"
import { returnExcursion } from "../return-path"
import { ClockNetStageSolver } from "./ClockNetStageSolver"
import type { AnalyzedClockNet } from "./EmiAnalysisState"

/** Integrates the signal-return loop area vector and the detour inductance each return path adds. */
export class ReturnLoopParasiticSolver extends ClockNetStageSolver {
  override analyzeNet(net: AnalyzedClockNet) {
    const { options, layerDepthsMm, returnSolvers, outline } = this.state
    for (const trace of net.traces) {
      const pcbTraceId = trace.geometry.id
      const vectorArea: VectorArea = { x: 0, y: 0, z: 0 }
      let fallbackAreaMm2 = 0
      for (const run of trace.runs) {
        const { points: signal, layer } = run
        const reference = options.references[layer]
        const signalDepth = layerDepthsMm.get(layer) ?? 0
        if (run.covered && reference) {
          const path = signal.map((point) => ({
            ...point,
            layer: reference.layer,
          }))
          addLoopArea({ signal, signalDepth, path, vectorArea }, layerDepthsMm)
          run.returnPath = {
            pcbTraceId,
            signalLayer: layer,
            status: "direct",
            points: path,
            loopPolygon: [],
            detourLengthMm: 0,
            projectedAreaMm2: 0,
          }
        } else {
          const heightMm = reference?.heightMm ?? options.fallbackHeightMm
          const { inductanceH, ...path } = returnExcursion({
            signal,
            path: run.returnPoints ?? [],
            solver:
              reference && returnSolvers.get(reference.netName.toLowerCase()),
            heightMm,
            searchMm: options.returnSearchMm,
            outline,
          })
          net.uncoveredLengthMm += run.lengthMm
          net.gapAreaMm2 += path.projectedAreaMm2
          net.returnDetourMm += path.detourLengthMm
          net.returnInductanceH += inductanceH
          if (path.points.length)
            addLoopArea(
              { signal, signalDepth, path: path.points, vectorArea },
              layerDepthsMm,
            )
          else
            fallbackAreaMm2 += Math.hypot(
              run.lengthMm * heightMm,
              path.projectedAreaMm2,
            )
          run.returnPath = { pcbTraceId, signalLayer: layer, ...path }
        }
        net.returnPaths.push(run.returnPath)
      }
      net.loopAreaMm2 +=
        Math.hypot(vectorArea.x, vectorArea.y, vectorArea.z) + fallbackAreaMm2
    }
  }
}
