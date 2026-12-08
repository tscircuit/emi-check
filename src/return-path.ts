import type { LayerRef, Point } from "circuit-json"
import { distance } from "./geometry"
import { signedArea, tolerance } from "./return-coverage"
import type { ReturnSolver } from "./return-solver"
import type { ReturnPath } from "./types"

export function traceIntervals({
  solver,
  layer,
  a,
  b,
}: { solver?: ReturnSolver; layer: LayerRef; a: Point; b: Point }) {
  const covered = solver?.coverage({ layer, a, b }) ?? []
  const intervals: { end: number; covered: boolean }[] = []
  let last = 0
  for (const [start, end] of covered) {
    if (start - last > tolerance) intervals.push({ end: start, covered: false })
    intervals.push({ end, covered: true })
    last = end
  }
  if (1 - last > tolerance) intervals.push({ end: 1, covered: false })
  return intervals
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
  layer,
  solver,
  heightMm,
  searchMm,
  outline,
}: {
  signal: Point[]
  layer?: LayerRef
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
  const path =
    layer && solver ? solver.find({ layer, start, end, searchMm }) : []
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
