import type { ReferenceCopper } from "../copper"
import { visibilityVertices } from "../return-coverage"
import type { ReturnPoint } from "../types"
import { addGraphNode } from "./add-graph-node"
import type { CopperByLayer, GraphNodeKey, VisibilityGraph } from "./types"

export function buildVisibilityGraph(
  copper: ReferenceCopper,
  byLayer: CopperByLayer,
): VisibilityGraph {
  const nodes: ReturnPoint[] = []
  const nodeIndex = { nodes, indices: new Map<GraphNodeKey, number>() }
  const vertical = new Map<number, Set<number>>()
  for (const [layer, shapes] of byLayer) {
    visibilityVertices(shapes, (point) =>
      addGraphNode({ point, layer }, nodeIndex),
    )
  }
  for (const barrel of copper.barrels) {
    const indices = barrel.layers.map((layer) =>
      addGraphNode({ point: barrel, layer }, nodeIndex),
    )
    for (const [i, index] of indices.entries()) {
      if (!vertical.has(index)) vertical.set(index, new Set())
      for (const other of indices.slice(Math.max(0, i - 1), i + 2)) {
        if (index !== other) vertical.get(index)!.add(other)
      }
    }
  }
  return {
    nodes,
    vertical,
    visibility: new Map<number, Map<number, boolean>>(),
  }
}
