import type { LayerRef, PcbTrace, Point } from "circuit-json"
import type { ReferenceNetName } from "./copper"
import { between, distance } from "./geometry"
import type { resolveOptions } from "./options"
import { returnExcursion } from "./return-path"
import type { ReturnSolver } from "./return-solver"
import type { ReturnPath, RuleViolation } from "./types"

export interface TraceReturn {
  id: PcbTrace["pcb_trace_id"]
  vectorArea: { x: number; y: number; z: number }
  fallbackAreaMm2: number
  coveredBefore: boolean
  run?: { points: Point[]; layer: LayerRef; length: number; covered: boolean }
}

interface ReturnRunContext {
  options: ReturnType<typeof resolveOptions>
  depths: Map<LayerRef, number>
  solvers: Map<ReferenceNetName, ReturnSolver>
  outline: Point[]
  totals: {
    uncoveredLengthMm: number
    gapAreaMm2: number
    returnDetourMm: number
    returnInductanceH: number
  }
  returnPaths: ReturnPath[]
  violations: RuleViolation[]
}

function addLoop(
  {
    signal,
    signalDepth,
    path,
    vectorArea,
  }: {
    signal: Point[]
    signalDepth: number
    path: ReturnPath["points"]
    vectorArea: TraceReturn["vectorArea"]
  },
  depths: ReturnRunContext["depths"],
) {
  const origin = signal[0]
  const loop = [
    ...signal.map((p) => ({ ...p, z: signalDepth })),
    ...path
      .toReversed()
      .map(({ x, y, layer }) => ({ x, y, z: depths.get(layer)! })),
  ].map(({ x, y, z }) => ({
    x: x - origin.x,
    y: y - origin.y,
    z: z - signalDepth,
  }))
  for (const [i, a] of loop.entries()) {
    const b = loop[(i + 1) % loop.length]
    vectorArea.x += (a.y * b.z - a.z * b.y) / 2
    vectorArea.y += (a.z * b.x - a.x * b.z) / 2
    vectorArea.z += (a.x * b.y - a.y * b.x) / 2
  }
}

export function flushRun(
  { coveredAfter, trace }: { coveredAfter: boolean; trace: TraceReturn },
  ctx: ReturnRunContext,
) {
  if (!trace.run) return
  const { options, depths, solvers, outline, totals, returnPaths, violations } =
    ctx
  const { id, vectorArea } = trace
  const { points, layer, length, covered } = trace.run
  const reference = options.references[layer]
  const signalDepth = depths.get(layer) ?? 0
  if (covered && reference) {
    const path = points.map((point) => ({ ...point, layer: reference.layer }))
    addLoop({ signal: points, signalDepth, path, vectorArea }, depths)
    returnPaths.push({
      pcbTraceId: id,
      signalLayer: layer,
      status: "direct",
      points: path,
      loopPolygon: [],
      detourLengthMm: 0,
      projectedAreaMm2: 0,
    })
  } else {
    const gap = trace.coveredBefore && coveredAfter
    const label = reference
      ? reference.netName + " on " + reference.layer
      : "an adjacent reference layer"
    let remaining = length / 2
    let location = points[0]
    for (let i = 1; i < points.length; i++) {
      const span = distance(points[i - 1], points[i])
      if (span >= remaining) {
        location = between({
          a: points[i - 1],
          b: points[i],
          fraction: remaining / span,
        })
        break
      }
      remaining -= span
    }
    const solver = reference && solvers.get(reference.netName.toLowerCase())
    const { inductanceH, ...path } = returnExcursion({
      signal: points,
      layer: reference?.layer,
      solver,
      heightMm: reference?.heightMm ?? options.fallbackHeightMm,
      searchMm: options.returnSearchMm,
      outline,
    })
    totals.uncoveredLengthMm += length
    totals.gapAreaMm2 += path.projectedAreaMm2
    totals.returnDetourMm += path.detourLengthMm
    totals.returnInductanceH += inductanceH
    if (path.points.length)
      addLoop(
        { signal: points, signalDepth, path: path.points, vectorArea },
        depths,
      )
    else
      trace.fallbackAreaMm2 += Math.hypot(
        length * (reference?.heightMm ?? options.fallbackHeightMm),
        path.projectedAreaMm2,
      )
    returnPaths.push({ pcbTraceId: id, signalLayer: layer, ...path })
    violations.push({
      rule: gap ? "plane-gap" : "missing-reference-plane",
      location,
      layer,
      pcbTraceId: id,
      message:
        length.toFixed(2) +
        " mm of trace " +
        (gap ? "crosses a gap in " : "has no ") +
        label +
        " beneath it",
    })
    if (path.status === "disconnected")
      violations.push({
        rule: "disconnected-return",
        severity: "critical",
        location,
        layer,
        pcbTraceId: id,
        message:
          "Could not close the return through " +
          label +
          ". Applied the capped fallback estimate.",
      })
  }
  trace.coveredBefore = covered
  trace.run = undefined
}
