import type { LayerRef, Point } from "circuit-json"
import type { AnalyzedTrace } from "./EmiAnalysisState"

export interface OpenRun {
  points: Point[]
  layer: LayerRef
  lengthMm: number
  covered: boolean
}

export function closeRun(
  { trace, coveredAfter }: { trace: AnalyzedTrace; coveredAfter: boolean },
  cursor: { run?: OpenRun; coveredBefore: boolean },
) {
  if (!cursor.run) return
  trace.runs.push({
    ...cursor.run,
    coveredBefore: cursor.coveredBefore,
    coveredAfter,
  })
  cursor.coveredBefore = cursor.run.covered
  cursor.run = undefined
}
