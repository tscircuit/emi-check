import { isPointInsidePolygon } from "@tscircuit/math-utils"
import type { LayerRef, Point } from "circuit-json"
import { type Segment, between, boundaryDistance } from "../geometry"

export interface EdgeClearance {
  point: Point
  layer: LayerRef
  clearance: number
  threshold: number
}

export function closestEdge(
  {
    segment,
    threshold,
    outline,
    sampleCount,
  }: {
    segment: Segment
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
    const edgeDistance = boundaryDistance(point, outline)
    const clearance =
      (isPointInsidePolygon(point, outline) ? edgeDistance : -edgeDistance) -
      width / 2
    if (
      clearance < threshold &&
      (!edge || clearance - threshold < edge.clearance - edge.threshold)
    ) {
      edge = { point, layer, clearance, threshold }
    }
  }
  return edge
}
