import type { LayerRef, Point } from "circuit-json"
import type { ReferenceNetName } from "./copper"
import type { ClockConnection } from "./clock-source"
import { microstrip, SPEED_OF_LIGHT } from "./emission"
import {
  between,
  boundaryDistance,
  distance,
  inside,
  type TraceGeometry,
  type Transition,
} from "./geometry"
import type { resolveOptions } from "./options"
import { traceIntervals } from "./return-path"
import type { ReturnSolver } from "./return-solver"
import { flushRun, type TraceReturn } from "./trace-return"
import type { ReturnPath, RuleViolation, ClockSource } from "./types"

interface RouteCheckContext {
  stitching: Map<ReferenceNetName, Transition[]>
  solvers: Map<ReferenceNetName, ReturnSolver>
  outline: Point[]
  options: ReturnType<typeof resolveOptions>
}

interface EdgeClearance {
  point: Point
  layer: LayerRef
  clearance: number
  threshold: number
}

function closestEdge(
  {
    segment,
    threshold,
    outline,
    sampleCount,
  }: {
    segment: TraceGeometry["segments"][number]
    threshold: number
    outline: Point[]
    sampleCount: number
  },
  edge?: EdgeClearance,
) {
  if (!outline.length) return edge
  const { a, b, width, layer } = segment
  const endpoints = [a, b]
  for (let i = 0; i < endpoints.length + sampleCount; i++) {
    const point =
      endpoints[i] ??
      between({ a, b, fraction: (i - endpoints.length + 0.5) / sampleCount })
    const distance = boundaryDistance(point, outline)
    const clearance =
      (inside(point, outline) ? distance : -distance) - width / 2
    if (
      clearance < threshold &&
      (!edge || clearance - threshold < edge.clearance - edge.threshold)
    ) {
      edge = { point, layer, clearance, threshold }
    }
  }
  return edge
}

function lengthLimit({
  kneeFrequencyHz,
  effectivePermittivity,
}: { kneeFrequencyHz: number; effectivePermittivity: number }) {
  return (
    (SPEED_OF_LIGHT * 1000) /
    (kneeFrequencyHz * Math.sqrt(effectivePermittivity) * 20)
  )
}

export function checkRoutes(
  {
    traces,
    vias,
    connections,
    source,
  }: {
    traces: TraceGeometry[]
    vias: Transition[]
    connections: ClockConnection[]
    source: ClockSource
  },
  { stitching, solvers, outline, options }: RouteCheckContext,
) {
  const violations: RuleViolation[] = []
  let lengthMm = 0
  let impedanceLength = 0
  let opticalLengthMm = 0
  let traceCapacitanceF = 0
  let loopAreaMm2 = 0
  const returnTotals = {
    gapAreaMm2: 0,
    uncoveredLengthMm: 0,
    returnDetourMm: 0,
    returnInductanceH: 0,
  }
  const returnPaths: ReturnPath[] = []
  // Intersection of the 1/f and 1/f² trapezoid envelopes (full linear ramp time).
  const kneeFrequencyHz = 1 / (Math.PI * source.riseTimeS)
  const depths = new Map(options.layers.map(({ layer, zMm }) => [layer, zMm]))
  const talliedLayers = new Set<LayerRef>()
  const runContext = {
    options,
    depths,
    solvers,
    outline,
    totals: returnTotals,
    returnPaths,
    violations,
  }

  for (const trace of traces) {
    let traceLength = 0
    let traceOpticalLengthMm = 0
    const traceReturn: TraceReturn = {
      id: trace.id,
      vectorArea: { x: 0, y: 0, z: 0 },
      fallbackAreaMm2: 0,
      coveredBefore: false,
    }
    let edge: EdgeClearance | undefined
    let previous: (typeof trace.segments)[number] | undefined

    for (const segment of trace.segments) {
      const { a, b, width, layer } = segment
      if (
        previous &&
        (previous.layer !== layer || distance(previous.b, a) > 1e-6)
      ) {
        flushRun({ coveredAfter: false, trace: traceReturn }, runContext)
        traceReturn.coveredBefore = false
      }
      previous = segment
      const reference = options.references[layer]
      if (!reference) talliedLayers.add(layer)
      const height = reference?.heightMm ?? options.fallbackHeightMm
      const length = distance(a, b)
      const impedance = microstrip({
        widthMm: width,
        heightMm: height,
        relativePermittivity: options.er,
      })
      traceLength += length
      lengthMm += length
      impedanceLength += impedance.ohms * length
      const opticalLength = Math.sqrt(impedance.effectivePermittivity) * length
      traceOpticalLengthMm += opticalLength
      traceCapacitanceF +=
        (opticalLength * 1e-3) / (SPEED_OF_LIGHT * impedance.ohms)
      const threshold = options.boardEdgeMm ?? Math.max(1, 3 * height)
      edge = closestEdge(
        {
          segment,
          threshold,
          outline,
          sampleCount: Math.ceil(length / options.sampleStepMm),
        },
        edge,
      )
      const solver = reference && solvers.get(reference.netName.toLowerCase())
      let start = a
      for (const { end, covered } of traceIntervals({
        solver,
        layer: reference?.layer ?? layer,
        a,
        b,
      })) {
        if (traceReturn.run?.covered !== covered)
          flushRun({ coveredAfter: covered, trace: traceReturn }, runContext)
        const point = between({ a, b, fraction: end })
        const run = (traceReturn.run ??= {
          points: [start],
          layer,
          length: 0,
          covered,
        })
        run.points.push(point)
        run.length += distance(start, point)
        start = point
      }
    }
    flushRun({ coveredAfter: false, trace: traceReturn }, runContext)
    const { vectorArea, fallbackAreaMm2 } = traceReturn
    loopAreaMm2 +=
      Math.hypot(vectorArea.x, vectorArea.y, vectorArea.z) + fallbackAreaMm2
    opticalLengthMm += traceOpticalLengthMm
    if (edge) {
      violations.push({
        rule: "board-edge",
        location: edge.point,
        layer: edge.layer,
        pcbTraceId: trace.id,
        message: `Trace-to-edge clearance ${edge.clearance.toFixed(2)} mm is below ${edge.threshold.toFixed(2)} mm`,
      })
    }
    if (traceLength) {
      const threshold = lengthLimit({
        kneeFrequencyHz,
        effectivePermittivity: (traceOpticalLengthMm / traceLength) ** 2,
      })
      if (traceLength > threshold) {
        const segment = trace.segments.reduce((longest, s) =>
          distance(s.a, s.b) > distance(longest.a, longest.b) ? s : longest,
        )
        violations.push({
          rule: "electrically-long",
          location: between({ ...segment, fraction: 0.25 }),
          layer: segment.layer,
          pcbTraceId: trace.id,
          message: `Trace length ${traceLength.toFixed(2)} mm exceeds guided λ/20 (${threshold.toFixed(2)} mm) at the rise-time knee`,
        })
      }
    }
  }

  for (const via of vias) {
    const [fromLayer, toLayer] = via.layers
    const from = options.references[fromLayer],
      to = options.references[toLayer]
    const netName = from?.netName.toLowerCase()
    const sameNet = from && to && netName === to.netName.toLowerCase()
    const canStitch =
      sameNet &&
      (from.layer === to.layer ||
        stitching.get(netName!)?.some((barrel) => {
          if (distance(via, barrel) > options.stitchingViaMm) return false
          const span = barrel.layers.flatMap((layer) => depths.get(layer) ?? [])
          return (
            span.length >= 2 &&
            [from.layer, to.layer].every((layer) => {
              const depth = depths.get(layer)!
              return depth >= Math.min(...span) && depth <= Math.max(...span)
            })
          )
        }))
    if (!canStitch)
      violations.push({
        rule: "unstitched-layer-change",
        location: { x: via.x, y: via.y },
        layer: fromLayer,
        message: sameNet
          ? `No ${from.netName} stitching via spans the reference layers within ${options.stitchingViaMm} mm`
          : "No modeled connection between the reference planes for this layer change",
      })
  }

  for (const { source: from, receiver } of connections) {
    const separation = distance(from.point, receiver.point)
    if (separation > options.crystalDistanceMm)
      violations.push({
        rule: "crystal-distance",
        location: from.point,
        message: `${from.label} to ${receiver.label} is ${separation.toFixed(2)} mm apart (limit ${options.crystalDistanceMm} mm)`,
      })
  }
  const effectivePermittivity = lengthMm
    ? (opticalLengthMm / lengthMm) ** 2
    : options.er
  return {
    violations,
    lengthMm,
    effectivePermittivity,
    ...returnTotals,
    returnPaths,
    loopAreaMm2,
    traceCapacitanceF,
    ohms: lengthMm ? impedanceLength / lengthMm : null,
    kneeFrequencyHz,
    lengthLimitMm: lengthLimit({ kneeFrequencyHz, effectivePermittivity }),
    talliedLayers: [...talliedLayers],
  }
}
