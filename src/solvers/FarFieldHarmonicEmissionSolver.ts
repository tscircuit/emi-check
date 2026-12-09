import type { GraphicsObject, Line } from "graphics-debug"
import type { Bounds } from "@tscircuit/math-utils"
import { bounds } from "../geometry"
import { spectrum } from "../emission"
import { guidedLengthLimitMm } from "../guided-length-limit-mm"
import { ClockNetStageSolver } from "./ClockNetStageSolver"
import type { AnalyzedClockNet } from "./EmiAnalysisState"
import { marginColor } from "../svg-elements"

const chartDbRange = { min: -40, max: 100 }

interface SpectrumChart {
  box: Bounds
  minHz: number
  maxHz: number
}

/** Maps a frequency and field strength to board coordinates inside a log-frequency chart below the board. */
function chartPoint(
  { frequencyHz, dbuvM }: { frequencyHz: number; dbuvM: number },
  { box, minHz, maxHz }: SpectrumChart,
) {
  const db = Math.min(chartDbRange.max, Math.max(chartDbRange.min, dbuvM))
  return {
    x:
      box.minX +
      ((box.maxX - box.minX) * Math.log(frequencyHz / minHz)) /
        Math.log(maxHz / minHz),
    y:
      box.minY +
      ((box.maxY - box.minY) * (db - chartDbRange.min)) /
        (chartDbRange.max - chartDbRange.min),
  }
}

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

  override visualizeStage(): GraphicsObject {
    const [net] = this.state.nets
      .filter(({ worstMargin }) => worstMargin)
      .sort((a, b) => a.worstMargin!.marginDb - b.worstMargin!.marginDb)
    if (!net) return {}
    const { standard, distanceM } = net.worstMargin!
    const board = bounds(this.state.outline)
    const height = (board.maxX - board.minX) * 0.3
    const scored = net.harmonics.flatMap(
      ({ order, frequencyHz, comparisons }) =>
        comparisons
          .filter((comparison) => comparison.standard === standard)
          .map((comparison) => ({ order, frequencyHz, ...comparison })),
    )
    const chart: SpectrumChart = {
      box: {
        minX: board.minX,
        maxX: board.maxX,
        maxY: board.minY - 4,
        minY: board.minY - 4 - height,
      },
      minHz: net.source!.frequencyHz * 0.8,
      maxHz: Math.max(...scored.map(({ frequencyHz }) => frequencyHz)) * 1.25,
    }
    const { box } = chart
    const lines: Line[] = [
      {
        points: [
          { x: box.minX, y: box.minY },
          { x: box.maxX, y: box.minY },
          { x: box.maxX, y: box.maxY },
          { x: box.minX, y: box.maxY },
          { x: box.minX, y: box.minY },
        ],
        strokeColor: "#94a3b8",
        layer: "spectrum",
      },
      {
        points: scored.map(({ frequencyHz, limitDbuvM }) =>
          chartPoint({ frequencyHz, dbuvM: limitDbuvM }, chart),
        ),
        strokeColor: "#dc2626",
        strokeDash: "1 0.5",
        label: `${standard} limit at ${distanceM} m`,
        layer: "spectrum",
      },
      ...scored.flatMap(
        ({ order, frequencyHz, emissionDbuvM, marginDb: margin }) =>
          emissionDbuvM === null
            ? []
            : [
                {
                  points: [
                    chartPoint({ frequencyHz, dbuvM: chartDbRange.min }, chart),
                    chartPoint({ frequencyHz, dbuvM: emissionDbuvM }, chart),
                  ],
                  strokeColor: marginColor(margin ?? undefined),
                  strokeWidth: 0.25,
                  label: `harmonic ${order}, ${(frequencyHz / 1e6).toFixed(0)} MHz: ${emissionDbuvM.toFixed(1)} dBµV/m, margin ${margin?.toFixed(1)} dB`,
                  layer: "spectrum",
                },
              ],
      ),
    ]
    return { lines }
  }
}
