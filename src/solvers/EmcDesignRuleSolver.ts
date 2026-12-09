import { distance, isPointInsidePolygon } from "@tscircuit/math-utils"
import type { LayerRef, Point } from "circuit-json"
import { type Segment, between, boundaryDistance } from "../geometry"
import { guidedLengthLimitMm } from "../guided-length-limit-mm"
import type { RuleViolation } from "../types"
import { ClockNetStageSolver } from "./ClockNetStageSolver"
import type {
  AnalyzedClockNet,
  AnalyzedTrace,
  ReturnRun,
} from "./EmiAnalysisState"
import { type EdgeClearance, closestEdge } from "./closest-edge"
import { runMidpoint } from "./run-midpoint"
import type { GraphicsObject } from "graphics-debug"
import { clockNetLines, stageColors } from "./visualize-board"

/** Evaluates EMC layout rules: reference continuity, board-edge clearance, electrical length, layer-change stitching and crystal placement. */
export class EmcDesignRuleSolver extends ClockNetStageSolver {
  override analyzeNet(net: AnalyzedClockNet) {
    for (const trace of net.traces) this.evaluateTrace({ net, trace })
    this.evaluateLayerChanges(net)
    for (const { source, receiver } of net.connections) {
      const separation = distance(source.point, receiver.point)
      if (separation > this.state.options.crystalDistanceMm)
        net.violations.push({
          rule: "crystal-distance",
          location: source.point,
          message: `${source.label} to ${receiver.label} is ${separation.toFixed(2)} mm apart (limit ${this.state.options.crystalDistanceMm} mm)`,
        })
    }
  }

  evaluateTrace({
    net,
    trace,
  }: { net: AnalyzedClockNet; trace: AnalyzedTrace }) {
    const { options, outline } = this.state
    const { violations } = net
    const pcbTraceId = trace.geometry.id
    for (const run of trace.runs) {
      const reference = options.references[run.layer]
      if (run.covered && reference) continue
      const gap = run.coveredBefore && run.coveredAfter
      const label = reference
        ? reference.netName + " on " + reference.layer
        : "an adjacent reference layer"
      const location = runMidpoint(run)
      violations.push({
        rule: gap ? "plane-gap" : "missing-reference-plane",
        location,
        layer: run.layer,
        pcbTraceId,
        message:
          run.lengthMm.toFixed(2) +
          " mm of trace " +
          (gap ? "crosses a gap in " : "has no ") +
          label +
          " beneath it",
      })
      if (run.returnPath?.status === "disconnected")
        violations.push({
          rule: "disconnected-return",
          severity: "critical",
          location,
          layer: run.layer,
          pcbTraceId,
          message:
            "Could not close the return through " +
            label +
            ". Applied the capped fallback estimate.",
        })
    }
    let edge: EdgeClearance | undefined
    for (const segment of trace.geometry.segments) {
      const height =
        options.references[segment.layer]?.heightMm ?? options.fallbackHeightMm
      edge = closestEdge(
        {
          segment,
          threshold: options.boardEdgeMm ?? Math.max(1, 3 * height),
          outline,
          sampleCount: Math.ceil(
            distance(segment.a, segment.b) / options.sampleStepMm,
          ),
        },
        edge,
      )
    }
    if (edge) {
      violations.push({
        rule: "board-edge",
        location: edge.point,
        layer: edge.layer,
        pcbTraceId,
        message: `Trace-to-edge clearance ${edge.clearance.toFixed(2)} mm is below ${edge.threshold.toFixed(2)} mm`,
      })
    }
    if (!trace.lengthMm) return
    const threshold = guidedLengthLimitMm({
      frequencyHz: net.kneeFrequencyHz,
      effectivePermittivity: (trace.opticalLengthMm / trace.lengthMm) ** 2,
    })
    if (trace.lengthMm <= threshold) return
    const segment = trace.geometry.segments.reduce((longest, s) =>
      distance(s.a, s.b) > distance(longest.a, longest.b) ? s : longest,
    )
    violations.push({
      rule: "electrically-long",
      location: between({ ...segment, fraction: 0.25 }),
      layer: segment.layer,
      pcbTraceId,
      message: `Trace length ${trace.lengthMm.toFixed(2)} mm exceeds guided λ/20 (${threshold.toFixed(2)} mm) at the rise-time knee`,
    })
  }

  evaluateLayerChanges(net: AnalyzedClockNet) {
    const { options, layerDepthsMm } = this.state
    for (const via of net.vias) {
      const [fromLayer, toLayer] = via.layers
      const from = options.references[fromLayer],
        to = options.references[toLayer]
      const netName = from?.netName.toLowerCase()
      const sameNet = from && to && netName === to.netName.toLowerCase()
      const canStitch =
        sameNet &&
        (from.layer === to.layer ||
          net.stitching.get(netName!)?.some((barrel) => {
            if (distance(via, barrel) > options.stitchingViaMm) return false
            const span = barrel.layers.flatMap(
              (layer) => layerDepthsMm.get(layer) ?? [],
            )
            return (
              span.length >= 2 &&
              [from.layer, to.layer].every((layer) => {
                const depth = layerDepthsMm.get(layer)!
                return depth >= Math.min(...span) && depth <= Math.max(...span)
              })
            )
          }))
      if (!canStitch)
        net.violations.push({
          rule: "unstitched-layer-change",
          location: { x: via.x, y: via.y },
          layer: fromLayer,
          message: sameNet
            ? `No ${from.netName} stitching via spans the reference layers within ${options.stitchingViaMm} mm`
            : "No modeled connection between the reference planes for this layer change",
        })
    }
  }

  override visualizeStage(): GraphicsObject {
    return {
      lines: clockNetLines(this.state.nets, false),
      points: this.state.nets.flatMap((net) =>
        net.violations.map(({ rule, message, location, severity }) => ({
          x: location.x,
          y: location.y,
          color:
            severity === "critical" || rule === "plane-gap"
              ? stageColors.uncovered
              : "#d97706",
          label: `${net.name} ${rule}: ${message}`,
          layer: rule,
        })),
      ),
    }
  }
}
