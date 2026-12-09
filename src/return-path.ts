import { distance } from "@tscircuit/math-utils"
import type { Point } from "circuit-json"
import { signedArea } from "./return-coverage"
import type { ReturnSolver } from "./return-solver"
import { transverseWidth } from "./transverse-width"
import type { ReturnPath, ReturnPoint } from "./types"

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
