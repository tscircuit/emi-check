import { spectrum } from "../emission"
import { guidedLengthLimitMm } from "../guided-length-limit-mm"
import { ClockNetStageSolver } from "./ClockNetStageSolver"
import type { AnalyzedClockNet } from "./EmiAnalysisState"

/** Estimates differential- and common-mode far-field strength at each odd trapezoid harmonic and keeps the source with the tightest limit margin. */
export class FarFieldHarmonicEmissionSolver extends ClockNetStageSolver {
  override analyzeNet(net: AnalyzedClockNet) {
    const { options, boardLengthM } = this.state
    const [worst] = net.sources
      .map((source) => ({
        source,
        ...spectrum(
          {
            source,
            route: {
              lengthMm: net.lengthMm,
              loopAreaMm2: net.loopAreaMm2,
              ohms: net.ohms,
              effectivePermittivity: net.effectivePermittivity,
              traceCapacitanceF: net.traceCapacitanceF,
              returnInductanceH: net.returnInductanceH,
              boardLengthM,
            },
          },
          options,
        ),
      }))
      .sort(
        (a, b) =>
          (a.worstMargin?.marginDb ?? Infinity) -
          (b.worstMargin?.marginDb ?? Infinity),
      )
    net.source = worst.source
    net.harmonics = worst.harmonics
    net.worstMargin = worst.worstMargin
    // Intersection of the 1/f and 1/f² trapezoid envelopes (full linear ramp time).
    net.kneeFrequencyHz = 1 / (Math.PI * worst.source.riseTimeS)
    net.lengthLimitMm = guidedLengthLimitMm({
      frequencyHz: net.kneeFrequencyHz,
      effectivePermittivity: net.effectivePermittivity,
    })
  }
}
