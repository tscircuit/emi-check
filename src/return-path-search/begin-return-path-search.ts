import { distance } from "@tscircuit/math-utils"
import { copperAnchors } from "../return-coverage"
import { buildVisibilityGraph } from "./build-visibility-graph"
import { isVisible } from "./is-visible"
import type { ReturnPathSearch, ReturnSearch, SolverContext } from "./types"

export function beginReturnPathSearch(
  { layer, start, end, searchMm }: ReturnSearch,
  ctx: SolverContext,
): ReturnPathSearch {
  const shapes = ctx.byLayer.get(layer) ?? []
  const a = { ...start, layer },
    b = { ...end, layer }
  const starts = copperAnchors({ point: a, limit: searchMm }, shapes)
  const ends = copperAnchors({ point: b, limit: searchMm }, shapes)
  const search: ReturnPathSearch = {
    ctx,
    end: b,
    points: [],
    nodeCount: 0,
    endIndex: 0,
    costs: [],
    previous: new Int32Array(0),
    pending: new Map(),
    bestEnd: -1,
    bestCost: Infinity,
  }
  if (!starts.length || !ends.length) {
    search.path = []
    return search
  }
  if (starts[0] === a && ends[0] === b && isVisible({ a, b }, ctx.byLayer)) {
    search.path = [a, b]
    return search
  }
  const { nodes } = (ctx.graph ??= buildVisibilityGraph(
    ctx.copper,
    ctx.byLayer,
  ))
  search.points = [
    ...nodes,
    ...[...starts, ...ends].map(({ x, y }) => ({ x, y, layer })),
  ]
  search.nodeCount = nodes.length
  search.endIndex = nodes.length + starts.length
  search.costs = search.points.map(() => Infinity)
  search.previous = new Int32Array(search.points.length).fill(-1)
  for (const [i, point] of starts.entries()) {
    const index = nodes.length + i
    search.costs[index] = distance(a, point)
    search.pending.set(index, search.costs[index] + distance(point, b))
  }
  return search
}
