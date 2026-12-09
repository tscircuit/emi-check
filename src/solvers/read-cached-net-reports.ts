import type { EmiAnalysisState } from "./EmiAnalysisState"

export function readCachedNetReports(state: EmiAnalysisState) {
  for (const net of state.nets) net.report = state.cache.lookup(net.cacheInput)
}
