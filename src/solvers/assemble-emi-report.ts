import { version } from "../../package.json"
import type { EmiAnalysisState } from "./EmiAnalysisState"
import { netReport } from "./net-report"

const estimate =
  "Analytic ranking estimate with no hardware calibration. Compliance requires measurements."

export function assembleEmiReport(state: EmiAnalysisState) {
  for (const net of state.nets) {
    if (net.report) continue
    net.report = netReport({ net, state })
    state.cache.store({ input: net.cacheInput, result: net.report })
  }
  const nets = state.nets
    .map(({ report }) => report!)
    .sort(
      (a, b) =>
        (a.worstMargin?.marginDb ?? Infinity) -
          (b.worstMargin?.marginDb ?? Infinity) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    )
  const notes: string[] = []
  if (!nets.length)
    notes.push(
      "No clock nets were detected. Use config.nets to annotate the signals of interest.",
    )
  const { board, config } = state
  if (
    !config.stackup?.layers &&
    board?.num_layers !== 2 &&
    board?.num_layers !== 4
  ) {
    notes.push(
      board?.num_layers
        ? "Assumed equal layer spacing. Supply stackup.layers for measured depths."
        : "Assumed a two-layer board because a layer count was unavailable.",
    )
  }
  state.report = {
    version,
    estimate,
    nets,
    standards: state.options.standards,
    cache: state.cache.stats,
    notes,
  }
}
