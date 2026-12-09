import type { EmiNetReport } from "../types"
import type { AnalyzedClockNet, EmiAnalysisState } from "./EmiAnalysisState"
import { netNotes } from "./net-notes"

export function netReport({
  net,
  state,
}: { net: AnalyzedClockNet; state: EmiAnalysisState }): EmiNetReport {
  return {
    id: net.id,
    name: net.name,
    sourceTraceIds: net.sourceTraceIds,
    pcbTraceIds: net.pcbTraceIds,
    source: net.source!,
    traceLengthMm: net.lengthMm,
    impedanceOhms: net.ohms,
    kneeFrequencyHz: net.kneeFrequencyHz,
    lengthLimitMm: net.lengthLimitMm,
    loopAreaMm2: net.loopAreaMm2,
    gapAreaMm2: net.gapAreaMm2,
    uncoveredLengthMm: net.uncoveredLengthMm,
    returnDetourMm: net.returnDetourMm,
    returnInductanceH: net.returnInductanceH,
    returnPaths: net.returnPaths,
    violations: net.violations,
    harmonics: net.harmonics,
    worstMargin: net.worstMargin,
    notes: netNotes({ net, state }),
  }
}
