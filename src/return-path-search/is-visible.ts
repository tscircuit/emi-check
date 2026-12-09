import { distance } from "@tscircuit/math-utils"
import { coverage, tolerance } from "../return-coverage"
import type { ReturnPoint } from "../types"
import type { CopperByLayer } from "./types"

export function isVisible(
  { a, b }: { a: ReturnPoint; b: ReturnPoint },
  byLayer: CopperByLayer,
) {
  if (distance(a, b) <= tolerance) return true
  const ranges = coverage({ a, b }, byLayer.get(a.layer)!)
  return (
    ranges.length === 1 &&
    ranges[0][0] <= tolerance &&
    ranges[0][1] >= 1 - tolerance
  )
}
