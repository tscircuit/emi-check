import type { CircuitJson } from "circuit-json"
import { RadiatedEmissionPipelineSolver } from "./solvers/RadiatedEmissionPipelineSolver"
import type { EmiConfig, EmiReport } from "./types"

export function analyze(
  circuitJson: CircuitJson,
  config: EmiConfig = {},
): EmiReport {
  const solver = new RadiatedEmissionPipelineSolver({ circuitJson, config })
  solver.solve()
  return solver.getOutput().report!
}
