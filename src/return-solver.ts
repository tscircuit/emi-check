import { distance } from "@tscircuit/math-utils"
import type { LayerRef, Point } from "circuit-json"
import type { Copper, ReferenceCopper } from "./copper"
import type { resolveOptions } from "./options"
import {
  copperAnchors,
  coverage,
  tolerance,
  visibilityVertices,
} from "./return-coverage"
import type { ReturnPoint } from "./types"

type CopperByLayer = Map<LayerRef, Copper[]>
type Depths = Map<LayerRef, number>
type GraphNodeKey = `${LayerRef}/${number}/${number}`

interface SolverContext {
  copper: ReferenceCopper
  byLayer: CopperByLayer
  depths: Depths
  graph?: ReturnType<typeof buildGraph>
}

export interface ReturnSearch {
  layer: LayerRef
  start: Point
  end: Point
  searchMm: number
}

function addNode(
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

function buildGraph(copper: ReferenceCopper, byLayer: CopperByLayer) {
  const nodes: ReturnPoint[] = []
  const nodeIndex = { nodes, indices: new Map<GraphNodeKey, number>() }
  const vertical = new Map<number, Set<number>>()
  for (const [layer, shapes] of byLayer) {
    visibilityVertices(shapes, (point) => addNode({ point, layer }, nodeIndex))
  }
  for (const barrel of copper.barrels) {
    const indices = barrel.layers.map((layer) =>
      addNode({ point: barrel, layer }, nodeIndex),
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

function visible(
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

function spatialLength(
  { a, b }: { a: ReturnPoint; b: ReturnPoint },
  depths: Depths,
) {
  return Math.hypot(
    a.x - b.x,
    a.y - b.y,
    depths.get(a.layer)! - depths.get(b.layer)!,
  )
}

export interface ReturnPathSearch {
  ctx: SolverContext
  start: ReturnPoint
  end: ReturnPoint
  points: ReturnPoint[]
  nodeCount: number
  endIndex: number
  costs: number[]
  previous: Int32Array
  pending: Map<number, number>
  bestEnd: number
  bestCost: number
  path?: ReturnPoint[]
}

function beginReturnPathSearch(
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
    start: a,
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
  if (starts[0] === a && ends[0] === b && visible({ a, b }, ctx.byLayer)) {
    search.path = [a, b]
    return search
  }
  const { nodes } = (ctx.graph ??= buildGraph(ctx.copper, ctx.byLayer))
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

function finishReturnPathSearch(search: ReturnPathSearch) {
  const route: ReturnPoint[] = []
  for (let next = search.bestEnd; next !== -1; next = search.previous[next])
    route.push(search.points[next])
  search.path = route.reverse()
}

/** Expands the lowest-cost open vertex of an A* search over the reference-copper visibility graph. */
export function expandReturnPathSearch(search: ReturnPathSearch) {
  if (search.path) return
  const { ctx, points, nodeCount, endIndex, costs, previous, pending, end } =
    search
  let current = -1
  let best = Infinity
  for (const [index, score] of pending) {
    if (score < best) {
      best = score
      current = index
    }
  }
  if (!pending.size || best >= search.bestCost) {
    finishReturnPathSearch(search)
    return
  }
  pending.delete(current)
  const from = points[current]
  if (current >= endIndex) {
    search.bestEnd = current
    search.bestCost = best
    return
  }
  const { vertical, visibility } = ctx.graph!
  for (const [index, to] of points.entries()) {
    if (index === current || (index >= nodeCount && index < endIndex)) continue
    const candidate =
      costs[current] + spatialLength({ a: from, b: to }, ctx.depths)
    if (candidate >= costs[index] - tolerance) continue
    if (from.layer === to.layer) {
      const low = Math.min(current, index),
        high = Math.max(current, index)
      if (high < nodeCount && !visibility.has(low))
        visibility.set(low, new Map())
      const cache = high < nodeCount ? visibility.get(low) : undefined
      let connected = cache?.get(high)
      if (connected === undefined) {
        connected = visible({ a: from, b: to }, ctx.byLayer)
        cache?.set(high, connected)
      }
      if (!connected) continue
    } else if (!vertical.get(current)?.has(index)) continue
    costs[index] = candidate
    previous[index] = current
    pending.set(index, candidate + spatialLength({ a: to, b: end }, ctx.depths))
  }
}

export function makeReturnSolver(
  copper: ReferenceCopper,
  options: ReturnType<typeof resolveOptions>,
) {
  const byLayer = new Map(
    options.layers.map(({ layer }) => [
      layer,
      copper.shapes.filter((shape) => shape.layer === layer),
    ]),
  )
  const depths = new Map(options.layers.map(({ layer, zMm }) => [layer, zMm]))
  const ctx: SolverContext = { copper, byLayer, depths }
  return {
    coverage: ({ layer, a, b }: { layer: LayerRef; a: Point; b: Point }) =>
      coverage({ a, b }, byLayer.get(layer) ?? []),
    begin: (search: ReturnSearch) => beginReturnPathSearch(search, ctx),
    find: (search: ReturnSearch) => {
      const pathSearch = beginReturnPathSearch(search, ctx)
      while (!pathSearch.path) expandReturnPathSearch(pathSearch)
      return pathSearch.path
    },
    length: (a: ReturnPoint, b: ReturnPoint) => spatialLength({ a, b }, depths),
  }
}

export type ReturnSolver = ReturnType<typeof makeReturnSolver>
