import type { LayerRef, Point } from "circuit-json"
import { tolerance } from "../return-coverage"
import type { ReturnPoint } from "../types"
import type { GraphNodeKey } from "./types"

export function addGraphNode(
  { point: { x, y }, layer }: { point: Point; layer: LayerRef },
  {
    nodes,
    indices,
  }: {
    nodes: ReturnPoint[]
    indices: Map<GraphNodeKey, number>
  },
) {
  const key: GraphNodeKey = `${layer}/${Math.round(x / tolerance)}/${Math.round(y / tolerance)}`
  const existing = indices.get(key)
  if (existing !== undefined) return existing
  const index = nodes.push({ x, y, layer }) - 1
  indices.set(key, index)
  return index
}
