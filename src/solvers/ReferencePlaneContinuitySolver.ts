import { distance } from "@tscircuit/math-utils"
import type { LayerRef, Point } from "circuit-json"
import { between } from "../geometry"
import { tolerance } from "../return-coverage"
import { makeReturnSolver } from "../return-solver"
import { ClockNetStageSolver } from "./ClockNetStageSolver"
import type { AnalyzedClockNet, AnalyzedTrace } from "./EmiAnalysisState"
import { type OpenRun, closeRun } from "./close-run"
import type { GraphicsObject } from "graphics-debug"
import { stageColors } from "./visualize-board"

/** Splits each clock trace into spans with continuous reference-plane copper beneath it and spans over a gap or no plane. */
export class ReferencePlaneContinuitySolver extends ClockNetStageSolver {
  override analyzeNet(net: AnalyzedClockNet) {
    const { copper, options, returnSolvers } = this.state
    for (const name of net.references) {
      if (!returnSolvers.has(name))
        returnSolvers.set(name, makeReturnSolver(copper!.get(name)!, options))
    }
    for (const trace of net.traces) {
      const cursor: { run?: OpenRun; coveredBefore: boolean } = {
        coveredBefore: false,
      }
      let previous: AnalyzedTrace["geometry"]["segments"][number] | undefined
      for (const segment of trace.geometry.segments) {
        const { a, b, layer } = segment
        if (
          previous &&
          (previous.layer !== layer || distance(previous.b, a) > 1e-6)
        ) {
          closeRun({ trace, coveredAfter: false }, cursor)
          cursor.coveredBefore = false
        }
        previous = segment
        const reference = options.references[layer]
        const solver =
          reference && returnSolvers.get(reference.netName.toLowerCase())
        const covered =
          solver?.coverage({ layer: reference?.layer ?? layer, a, b }) ?? []
        const intervals: { end: number; covered: boolean }[] = []
        let last = 0
        for (const [start, end] of covered) {
          if (start - last > tolerance)
            intervals.push({ end: start, covered: false })
          intervals.push({ end, covered: true })
          last = end
        }
        if (1 - last > tolerance) intervals.push({ end: 1, covered: false })
        let start = a
        for (const interval of intervals) {
          if (cursor.run?.covered !== interval.covered)
            closeRun({ trace, coveredAfter: interval.covered }, cursor)
          const point = between({ a, b, fraction: interval.end })
          cursor.run ??= {
            points: [start],
            layer,
            lengthMm: 0,
            covered: interval.covered,
          }
          cursor.run.points.push(point)
          cursor.run.lengthMm += distance(start, point)
          start = point
        }
      }
      closeRun({ trace, coveredAfter: false }, cursor)
    }
  }

  override visualizeStage(): GraphicsObject {
    return {
      lines: this.state.nets.flatMap((net) =>
        net.traces.flatMap(({ geometry, runs }) =>
          runs.map(({ points, covered, lengthMm }) => ({
            points,
            strokeWidth: (geometry.segments[0]?.width ?? 0.2) * 2,
            strokeColor: covered ? stageColors.covered : stageColors.uncovered,
            label: `${net.name} ${covered ? "over reference copper" : "no reference copper"} for ${lengthMm.toFixed(1)} mm`,
            layer: covered ? "covered" : "uncovered",
          })),
        ),
      ),
    }
  }
}
