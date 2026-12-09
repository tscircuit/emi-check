import type { LayerRef, Point } from "circuit-json"
import type { Copper, ReferenceCopper } from "../copper"
import type { ReturnPoint } from "../types"

export type CopperByLayer = Map<LayerRef, Copper[]>
export type Depths = Map<LayerRef, number>
export type GraphNodeKey = `${LayerRef}/${number}/${number}`

export interface VisibilityGraph {
  nodes: ReturnPoint[]
  vertical: Map<number, Set<number>>
  visibility: Map<number, Map<number, boolean>>
}

export interface SolverContext {
  copper: ReferenceCopper
  byLayer: CopperByLayer
  depths: Depths
  graph?: VisibilityGraph
}

export interface ReturnSearch {
  layer: LayerRef
  start: Point
  end: Point
  searchMm: number
}

export interface ReturnPathSearch {
  ctx: SolverContext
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
