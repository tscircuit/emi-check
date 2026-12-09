import { expect, test } from "bun:test"
import { commonModeField, dbuvM, differentialField } from "../../src/emission"
import measurements from "./calibration.json"

test("published measurements against the exported field kernels", () => {
  const amp = (dbua: number) => 1e-6 * 10 ** (dbua / 20)
  const cm = measurements.commonMode,
    dm = measurements.differential,
    change = measurements.loopDelta
  const cable = (currentA: number) =>
    commonModeField({
      frequencyHz: cm.frequencyHz,
      lengthM: cm.cableM,
      currentA,
      distanceM: cm.distanceM,
    })
  const clampAmps = amp(cm.totalProbeCurrentDbua)
  const loop = differentialField({
    frequencyHz: dm.frequencyHz,
    areaM2: dm.lengthMm * dm.referenceHeightMm * 1e-6,
    currentA: amp(dm.estimatedCurrentDbua),
    distanceM: dm.distanceM,
  })
  // Any common harmonic current and distance cancel in this same-frequency ratio.
  const tem = (perimeterIn: number) =>
    differentialField({
      frequencyHz: change.frequencyHz,
      areaM2: (perimeterIn * 0.0254) ** 2 / (4 * Math.PI),
      currentA: 1,
      distanceM: 1,
    })
  const rows = [
    {
      case: cm.case + " (per conductor)",
      unit: "dBuV/m",
      measured: cm.measuredDbuvM,
      predicted: dbuvM(cable(clampAmps / 2))!,
    },
    {
      case: cm.case + " (total clamp)",
      unit: "dBuV/m",
      measured: cm.measuredDbuvM,
      predicted: dbuvM(cable(clampAmps))!,
    },
    {
      case: dm.case,
      unit: "dBuV/m",
      measured: dm.measuredDbuvM,
      predicted: dbuvM(loop)!,
    },
    {
      case: change.case,
      unit: "delta dB",
      measured: change.afterMeasuredDbuv - change.beforeMeasuredDbuv,
      predicted:
        20 *
        Math.log10(
          tem(change.afterPerimeterIn) / tem(change.beforePerimeterIn),
        ),
    },
  ]
  console.table(
    rows.map(({ predicted, measured, ...rest }) => ({
      ...rest,
      measured,
      predicted: +predicted.toFixed(2),
      residualDb: +(predicted - measured).toFixed(2),
    })),
  )
  for (const r of rows)
    expect(Number.isFinite(r.predicted) && Number.isFinite(r.measured)).toBe(
      true,
    )
})
