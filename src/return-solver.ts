import type { LayerRef, Point } from "circuit-json"
import type { ReferenceCopper } from "./copper"
import type { resolveOptions } from "./options"
import { coverage } from "./return-coverage"
import { beginReturnPathSearch } from "./return-path-search/begin-return-path-search"
import { expandReturnPathSearch } from "./return-path-search/expand-return-path-search"
import { spatialLength } from "./return-path-search/spatial-length"
import type { ReturnSearch, SolverContext } from "./return-path-search/types"
import type { ReturnPoint } from "./types"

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
