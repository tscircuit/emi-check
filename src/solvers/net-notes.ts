import type { AnalyzedClockNet, EmiAnalysisState } from "./EmiAnalysisState"

export function netNotes({
  net,
  state,
}: { net: AnalyzedClockNet; state: EmiAnalysisState }) {
  const source = net.source!
  const notes: string[] = []
  if (source.kind === "crystal")
    notes.push(
      "Crystal overtones use the trapezoid envelope with additional attenuation (crystalHarmonicDbc, default -30 dB).",
    )
  if (net.detectedSources > 1) {
    notes.push(
      net.annotation
        ? "Multiple clock components share the net. The annotation overrides the frequency."
        : "Multiple clock components share the net. The spectrum with the tightest modeled margin is shown.",
    )
  }
  if (!state.outline.length)
    notes.push("Board outline unavailable. Edge clearance was skipped.")
  if (!net.lengthMm)
    notes.push(
      "No routed planar trace geometry. The PCB loop estimate is unavailable.",
    )
  if (net.talliedLayers.length)
    notes.push(
      "No stackup reference defined for: " + net.talliedLayers.join(", "),
    )
  if (net.returnPaths.some(({ status }) => status === "disconnected")) {
    notes.push(
      "Disconnected returns use the configured fallback offset for loop area and inductance.",
    )
  }
  if (source.cable?.commonModeFraction !== undefined) {
    notes.push(
      "Low-confidence common-mode cable estimate uses the supplied current fraction.",
    )
  } else if (net.returnInductanceH && (source.cable || state.boardLengthM)) {
    notes.push(
      source.cable
        ? "Low-confidence cable estimate driven by the return detour voltage."
        : "Low-confidence board-as-dipole estimate driven by the return detour voltage.",
    )
  }
  const { maxHarmonics, maxFrequencyHz } = state.options
  if ((2 * maxHarmonics + 1) * source.frequencyHz <= maxFrequencyHz) {
    notes.push(
      "Harmonic count cap reached before the requested frequency ceiling.",
    )
  }
  return notes
}
