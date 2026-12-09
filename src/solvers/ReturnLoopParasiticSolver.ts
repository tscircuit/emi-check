import { type VectorArea, addLoopArea } from "../add-loop-area"
import { returnExcursion } from "../return-path"
import { ClockNetStageSolver } from "./ClockNetStageSolver"
import type { AnalyzedClockNet } from "./EmiAnalysisState"
import type { GraphicsObject } from "graphics-debug"
import { stageColors } from "./visualize-board"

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

  override visualizeStage(): GraphicsObject {
    const { nets } = this.state
    const detours = nets.flatMap((net) =>
      net.returnPaths
        .filter(({ status }) => status !== "direct")
        .map((path) => ({ net, path })),
    )
    return {
      polygons: detours.flatMap(({ net, path }) =>
        path.loopPolygon.length
          ? [
              {
                points: path.loopPolygon,
                fill: "rgba(220, 38, 38, 0.3)",
                stroke: stageColors.uncovered,
                label: `${net.name} ${path.status} loop ${path.projectedAreaMm2.toFixed(1)} mm², return +${path.detourLengthMm.toFixed(1)} mm`,
                layer: "loop",
              },
            ]
          : [],
      ),
      lines: detours.map(({ path }) => ({
        points: path.points,
        strokeColor: stageColors.returnPath,
        strokeWidth: 0.3,
        strokeDash: "0.6 0.4",
        layer: "return",
      })),
    }
  }
}
