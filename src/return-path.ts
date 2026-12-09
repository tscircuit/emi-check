import type { LayerRef, Point } from "circuit-json"
import { distance } from "@tscircuit/math-utils"
import { signedArea, tolerance } from "./return-coverage"
import type { ReturnSolver } from "./return-solver"
import type { ReturnPath, ReturnPoint } from "./types"

export type VectorArea = { x: number; y: number; z: number }

export function addLoopArea(
  {
    signal,
    signalDepth,
    path,
    vectorArea,
  }: {
    signal: Point[]
    signalDepth: number
    path: ReturnPoint[]
    vectorArea: VectorArea
  },
  depths: Map<LayerRef, number>,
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

function transverseWidth({
  outline,
  start,
  end,
  heightMm,
}: { outline: Point[]; start: Point; end: Point; heightMm: number }) {
  const chord = distance(start, end)
  if (!outline.length || chord <= tolerance) return Math.max(heightMm, chord)
  const across = outline.map(
    (p) =>
      ((end.x - start.x) * (p.y - start.y) -
        (end.y - start.y) * (p.x - start.x)) /
      chord,
  )
  return Math.max(heightMm, chord, Math.max(...across) - Math.min(...across))
}

export function returnExcursion({
  signal,
  path,
  solver,
  heightMm,
  searchMm,
  outline,
}: {
  signal: Point[]
  path: ReturnPoint[]
  solver?: ReturnSolver
  heightMm: number
  searchMm: number
  outline: Point[]
}): Pick<
  ReturnPath,
  "points" | "status" | "loopPolygon" | "detourLengthMm" | "projectedAreaMm2"
> & { inductanceH: number } {
  const start = signal[0],
    end = signal.at(-1)!
  const signalLength = signal
    .slice(1)
    .reduce((sum, point, i) => sum + distance(signal[i], point), 0)
  const returnLength = path.length
    ? path
        .slice(1)
        .reduce((sum, point, i) => sum + solver!.length(path[i], point), 0) +
      distance(start, path[0]) +
      distance(end, path.at(-1)!)
    : signalLength + 2 * searchMm
  const detourLengthMm = Math.max(0, returnLength - signalLength)
  const loopPolygon = path.length
    ? [...signal, ...path.toReversed().map(({ x, y }) => ({ x, y }))]
    : []
  const projectedAreaMm2 = path.length
    ? Math.abs(signedArea(loopPolygon))
    : signalLength * searchMm
  // Half-loop estimate with the board's transverse span as an effective current-spreading width.
  const inductanceH =
    (2 * Math.PI * 1e-10 * projectedAreaMm2) /
    transverseWidth({ outline, start, end, heightMm })
  return {
    points: path,
    status: path.length ? "detour" : "disconnected",
    loopPolygon,
    detourLengthMm,
    projectedAreaMm2,
    inductanceH,
  }
}
