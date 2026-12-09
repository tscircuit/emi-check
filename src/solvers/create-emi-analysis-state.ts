import { cju } from "@tscircuit/circuit-json-util"
import type { CircuitJson } from "circuit-json"
import { netCache } from "../cache"
import { boardOutline, bounds } from "../geometry"
import { resolveOptions } from "../options"
import type { EmiConfig } from "../types"
import type { EmiAnalysisState } from "./EmiAnalysisState"

export function createEmiAnalysisState({
  circuitJson,
  config = {},
}: {
  circuitJson: CircuitJson
  config?: EmiConfig
}): EmiAnalysisState {
  if (!Array.isArray(circuitJson))
    throw new Error("Circuit JSON must be an array of elements")
  const boards = cju(circuitJson)
    .pcb_board.list()
    .filter((e) => !e.is_subcircuit)
  if (boards.length > 1)
    throw new Error("Pass Circuit JSON for one PCB at a time")
  const board = boards[0]
  const outline = boardOutline(board)
  const options = resolveOptions(config, board)
  const box = bounds(outline)
  return {
    circuitJson,
    config,
    board,
    outline,
    boardLengthM: outline.length
      ? Math.max(box.maxX - box.minX, box.maxY - box.minY) * 1e-3
      : 0,
    options,
    layerOrder: new Map(
      options.layers.map((layer, index) => [layer.layer, index]),
    ),
    layerDepthsMm: new Map(
      options.layers.map(({ layer, zMm }) => [layer, zMm]),
    ),
    returnSolvers: new Map(),
    cache: netCache(config.cacheDir ?? ".emi-cache"),
    nets: [],
  }
}
