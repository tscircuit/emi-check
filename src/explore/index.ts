import type { CircuitJson } from "circuit-json"
import { prepareBoard, type ExploreConfig } from "./board"
import { signalChecks } from "./signals"
import { powerChecks } from "./power"
import { cavityChecks } from "./cavity"

export type { ExploreConfig } from "./board"

/** Opt-in screening estimates; cable fields assume full conversion into a 150-ohm common-mode load. */
export function exploreBoard(
  elements: CircuitJson,
  config: ExploreConfig = {},
) {
  const board = prepareBoard(elements, config)
  const { caps, decoupling } = powerChecks(board)
  return { ...signalChecks(board), decoupling, ...cavityChecks(board, caps) }
}
