import { cju } from "@tscircuit/circuit-json-util"
import type { GraphicsObject, Line } from "graphics-debug"
import { type TraceGeometry, pourRings, traceGeometry } from "../geometry"
import type { AnalyzedClockNet, EmiAnalysisState } from "./EmiAnalysisState"

export const stageColors = {
  clock: "#f59e0b",
  covered: "#16a34a",
  uncovered: "#dc2626",
  returnPath: "#7c3aed",
  copper: "rgba(22, 163, 74, 0.18)",
  explored: "#2563eb",
  frontier: "#f59e0b",
}

/** Draws each segment of a trace as a line, using the copper width. */
export function traceLines(
  trace: TraceGeometry,
  style: Pick<Line, "strokeColor" | "label" | "layer">,
): Line[] {
  return trace.segments.map(({ a, b, width }) => ({
    points: [a, b],
    strokeWidth: width,
    ...style,
  }))
}

/** Draws every trace of the analyzed clock nets in the clock color. */
export function clockNetLines(nets: AnalyzedClockNet[], label = true): Line[] {
  return nets.flatMap((net) =>
    net.traces.flatMap(({ geometry }) =>
      traceLines(geometry, {
        strokeColor: stageColors.clock,
        label: label ? net.name : undefined,
        layer: "clock",
      }),
    ),
  )
}

/** The board outline, copper pours, component bodies and all traces in gray, as the backdrop of every stage. */
export function visualizeBoard(state: EmiAnalysisState): GraphicsObject {
  const circuit = cju(state.circuitJson)
  return {
    lines: [
      {
        points: [...state.outline, state.outline[0]],
        strokeColor: "#475569",
        layer: "board",
      },
      ...circuit.pcb_trace.list().flatMap((trace) =>
        traceLines(traceGeometry(trace), {
          strokeColor: "#cbd5e1",
          layer: "board",
        }),
      ),
    ],
    polygons: circuit.pcb_copper_pour.list().flatMap((pour) =>
      pourRings(pour).map((points) => ({
        points,
        fill: "rgba(100, 116, 139, 0.12)",
        stroke: "#94a3b8",
        layer: "board",
      })),
    ),
    rects: circuit.pcb_component.list().map(({ center, width, height }) => ({
      center,
      width,
      height,
      stroke: "#334155",
      layer: "board",
    })),
  }
}
