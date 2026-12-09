import { distance } from "@tscircuit/math-utils"
import { between } from "../geometry"
import type { ReturnRun } from "./EmiAnalysisState"

export function runMidpoint({ points, lengthMm }: ReturnRun) {
  let remaining = lengthMm / 2
  for (let i = 1; i < points.length; i++) {
    const span = distance(points[i - 1], points[i])
    if (span >= remaining)
      return between({
        a: points[i - 1],
        b: points[i],
        fraction: remaining / span,
      })
    remaining -= span
  }
  return points[0]
}
