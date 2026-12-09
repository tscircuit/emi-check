import { expect, test } from "bun:test"
import {
  commonModeField,
  dbuvM,
  differentialField,
  harmonicCurrent,
  limitAt,
  limits,
  lineImpedance,
  microstrip,
  spectrum,
} from "../src/emission"
import { resolveOptions } from "../src/options"
import { sourceModel } from "../src/clock-source"
import type { ClockSource } from "../src"

test("Ott's 10 cm² loop gives 197.4 µV/m over a reflecting ground plane (2 × 98.7 µV/m free space)", () => {
  const field = differentialField({
    frequencyHz: 30e6,
    areaM2: 0.001,
    currentA: 0.025,
    distanceM: 3,
  })
  expect(field * 1e6).toBeCloseTo(197.4, 8)
  expect(dbuvM(field)).toBeCloseTo(45.907, 3)
  expect(dbuvM(0)).toBeNull()
})

test("a short capacitive line can draw more than the launched wave", () => {
  // At 100 MHz, 1 mm at εeff = 4 is λ/150, and a 100 pF load has 15.9 Ω reactance.
  expect(
    lineImpedance({
      frequencyHz: 100e6,
      driverOhms: 25,
      capacitanceF: 100e-12,
      z0: 50,
      electricalLength: 1 / 150,
    }),
  ).toBeCloseTo(29.636, 3)
  expect(
    lineImpedance({
      frequencyHz: 3e9,
      driverOhms: 25,
      capacitanceF: 10e-12,
      z0: 50,
      electricalLength: 0.25,
    }),
  ).toBe(75)
})

test("the odd current envelope and cable field have the expected SI magnitudes", () => {
  expect(
    harmonicCurrent({
      order: 1,
      frequencyHz: 25e6,
      riseTimeS: 20e-9,
      swing: 0.01,
    }),
  ).toBeCloseTo(0.004052847, 9)
  expect(
    harmonicCurrent({
      order: 2,
      frequencyHz: 25e6,
      riseTimeS: 20e-9,
      swing: 0.01,
    }),
  ).toBe(0)
  expect(
    harmonicCurrent({
      order: 3,
      frequencyHz: 10e6,
      riseTimeS: 1 / 30e6,
      swing: 0.01,
    }),
  ).toBe(0)
  expect(
    commonModeField({
      frequencyHz: 100e6,
      lengthM: 0.1,
      currentA: 10e-6,
      distanceM: 3,
    }) * 1e6,
  ).toBeCloseTo(41.9, 8)
})

test("microstrip impedance, guided quarter-wave cap, and distance scaling", () => {
  expect(
    microstrip({ widthMm: 1, heightMm: 1, relativePermittivity: 1 }).ohms,
  ).toBeCloseTo(126.6128, 3)
  expect(
    microstrip({ widthMm: 3, heightMm: 1, relativePermittivity: 4.5 }).ohms,
  ).toBeLessThan(
    microstrip({ widthMm: 0.1, heightMm: 1, relativePermittivity: 4.5 }).ohms,
  )
  const { harmonics, worstMargin } = spectrum(
    {
      source: {
        kind: "annotated",
        frequencyHz: 1e8,
        riseTimeS: 1e-9,
        amplitudeV: 1,
        driverOhms: 25,
        loadCapacitanceF: 5e-12,
        crystalHarmonicDbc: -30,
        cable: { lengthM: 2, commonModeFraction: 0.001 },
      },
      route: {
        lengthMm: 1000,
        loopAreaMm2: 2000,
        ohms: 50,
        effectivePermittivity: 4,
        traceCapacitanceF: 0,
      },
    },
    { maxFrequencyHz: 3e9, maxHarmonics: 1, standards: ["fcc-b", "cispr-b"] },
  )
  const [harmonic] = harmonics
  expect(harmonic.effectiveLoopAreaMm2).toBeCloseTo(749.481145, 5)
  expect(
    harmonic.fields[0].differentialVm / harmonic.fields[1].differentialVm,
  ).toBeCloseTo(10 / 3)
  expect(harmonic.fields[0].commonModeVm).toBeCloseTo(
    commonModeField({
      frequencyHz: 1e8,
      lengthM: 0.749481145,
      currentA: harmonic.currentA * 0.001,
      distanceM: 3,
    }),
    12,
  )
  expect(worstMargin?.marginDb).toBeCloseTo(
    worstMargin!.limitDbuvM - worstMargin!.emissionDbuvM!,
    10,
  )
})

test("limits change at the specified frequency edges and use their native distances", () => {
  const [fccB, fccA, cisprB, cisprA] = limits
  expect(limits.map(({ distanceM }) => distanceM)).toEqual([3, 10, 10, 10])
  expect(
    [88e6, 88e6 + 1, 216e6, 216e6 + 1, 960e6, 960e6 + 1].map((f) =>
      limitAt(fccB, f),
    ),
  ).toEqual([100, 150, 150, 200, 200, 500].map((uv) => 20 * Math.log10(uv)))
  expect([30e6, 100e6, 300e6, 1e9].map((f) => limitAt(fccA, f))).toEqual(
    [90, 150, 210, 300].map((uv) => 20 * Math.log10(uv)),
  )
  expect(
    [29e6, 230e6, 230e6 + 1, 1e9, 1e9 + 1].map((f) => limitAt(cisprB, f)),
  ).toEqual([undefined, 30, 37, 37, undefined])
  expect([70e6, 500e6].map((f) => limitAt(cisprA, f))).toEqual([40, 47])
})

test("stackup resolves default adjacent references and explicit depth overrides", () => {
  expect(resolveOptions({}).references.top).toEqual({
    layer: "bottom",
    netName: "GND",
    heightMm: 1.6,
  })
  const options = resolveOptions({
    stackup: {
      layers: [
        { layer: "top", zMm: 0 },
        { layer: "inner1", zMm: 0.2 },
        { layer: "inner2", zMm: 1.4 },
        { layer: "bottom", zMm: 1.6 },
      ],
      references: { bottom: { layer: "inner1", netName: "GND" } },
    },
  })
  expect(options.references.top).toEqual({
    layer: "inner1",
    netName: "GND",
    heightMm: 0.2,
  })
  expect(options.references.bottom?.heightMm).toBeCloseTo(1.4)
})

test("Paul's 5 V trapezoid example gives peak coefficients and converts to RMS once", () => {
  const source = {
    kind: "annotated" as const,
    frequencyHz: 100e6,
    riseTimeS: 1e-9,
    amplitudeV: 5,
    driverOhms: 25,
    loadCapacitanceF: 0,
    crystalHarmonicDbc: -30,
    driveCurrentA: 5,
  }
  const route = {
    lengthMm: 10,
    loopAreaMm2: 10,
    ohms: 50,
    effectivePermittivity: 4,
    traceCapacitanceF: 0,
  }
  const { harmonics } = spectrum(
    { source, route },
    { maxFrequencyHz: 1e9, maxHarmonics: 4, standards: ["fcc-b"] },
  )
  for (const [i, peakDb] of [129.9, 119.19, 112.16, 104.47].entries()) {
    expect(dbuvM(harmonics[i].currentA * Math.SQRT2)).toBeCloseTo(peakDb, 1)
  }
})

test("the board dipole uses half its physical length and an explicit load scales current", () => {
  const source = {
    kind: "annotated" as const,
    frequencyHz: 100e6,
    riseTimeS: 1e-9,
    amplitudeV: 1,
    driverOhms: 25,
    loadCapacitanceF: 0,
    crystalHarmonicDbc: -30,
    driveCurrentA: 0.01,
  }
  const route = {
    lengthMm: 10,
    loopAreaMm2: 10,
    ohms: 50,
    effectivePermittivity: 4,
    traceCapacitanceF: 0,
    returnInductanceH: 1e-9,
  }
  const first = (model: ClockSource = source, boardLengthM = 0) =>
    spectrum(
      { source: model, route: { ...route, boardLengthM } },
      { maxFrequencyHz: 1e9, maxHarmonics: 1, standards: ["fcc-b"] },
    ).harmonics[0]
  const board = first(source, 0.1)
  expect(first().commonModeCurrentA).toBe(0)
  expect(board.commonModeCurrentA * 150).toBeCloseTo(
    board.commonModeVoltageV,
    12,
  )
  const loaded = first({ ...source, antennaImpedanceOhms: 300 }, 0.1)
  expect(board.commonModeCurrentA / loaded.commonModeCurrentA).toBeCloseTo(
    2,
    12,
  )
  const { commonModeVm, differentialVm, totalDbuvM } = board.fields[0]
  expect(commonModeVm).toBeCloseTo(
    commonModeField({
      frequencyHz: 100e6,
      lengthM: 0.05,
      currentA: board.commonModeCurrentA,
      distanceM: 3,
    }),
    12,
  )
  expect(totalDbuvM).toBeCloseTo(dbuvM(differentialVm + commonModeVm)!, 12)
})

test("the 50% trapezoid needs both ramps to fit within one period", () => {
  const clock = { netName: "CLK", frequencyHz: 1e9 }
  expect(sourceModel(undefined, clock)?.riseTimeS).toBe(0.5e-9)
  expect(() =>
    resolveOptions({ nets: [{ ...clock, riseTimeS: 0.6e-9 }] }),
  ).toThrow("half the clock period")
})
