import type { ReturnPoint } from "../types"
import type { Depths } from "./types"

export function spatialLength(
  { a, b }: { a: ReturnPoint; b: ReturnPoint },
  depths: Depths,
) {
  return Math.hypot(
    a.x - b.x,
    a.y - b.y,
    depths.get(a.layer)! - depths.get(b.layer)!,
  )
}
