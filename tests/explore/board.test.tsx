import { expect, test } from "bun:test"
import { exploreBoard, type ExploreConfig } from "../../src"
import { PowerBoard, SignalBoard, renderBoard } from "./boards"

const clock = {
  netName: "CLK",
  frequencyHz: 250e6,
  riseTimeS: 0.5e-9,
  amplitudeV: 3.3,
}
const config: ExploreConfig = {
  nets: [clock],
  maxFrequencyHz: 800e6,
  stackup: { relativePermittivity: 4 },
  cables: { J1: 0.5 },
  differentialPairs: { DATA: { ...clock, amplitudeV: 0.8 } },
  railCurrents: [{ netName: "VDD", frequencyHz: 250e6, currentRmsA: 0.01 }],
}

test("segmented antiparallel routes give one 30 mm connector exposure and a distinct harmonic field", async () => {
  const board = await renderBoard(<SignalBoard />)
  const { crosstalk: hits } = exploreBoard(board, config)
  expect(hits).toHaveLength(1)
  const [hit] = hits
  expect([hit.aggressor, hit.victim, ...hit.connectors]).toEqual([
    "CLK",
    "DP",
    "J1",
  ])
  expect(hit.parallelMm).toBeCloseTo(30, 6)
  expect(hit.minVictimEdgeMm).toBeCloseTo(8.925, 4)
  expect(hit.gapMm).toBeCloseTo(0.3, 6)
  expect(hit.sampledReference).toBe(true)
  expect(hit.edgeNoiseV).toBeCloseTo(0.369, 4)
  const cable = hit.cables[0].worstAt3m
  expect(cable.frequencyHz).toBe(250e6)
  expect(cable.coupledVrms).toBeCloseTo(0.12562, 5)
  expect(cable.dbuvM).toBeCloseTo(92.84, 2)
  const saturated = exploreBoard(board, {
    ...config,
    nets: [{ ...clock, riseTimeS: 0.1e-9 }],
    cables: {},
  }).crosstalk[0]
  expect(saturated.edgeNoiseV).toBeCloseTo(hit.kb * clock.amplitudeV, 9)
  expect(saturated.cables).toEqual([])
  const longCable = exploreBoard(board, {
    ...config,
    maxHarmonics: 1,
    cables: { J1: 2 },
  }).crosstalk[0].cables[0]
  expect(longCable.worstAt3m.effectiveLengthM).toBeCloseTo(0.599585, 6)
  expect(
    exploreBoard(board, { ...config, minParallelMm: 31 }).crosstalk,
  ).toEqual([])
  expect(
    exploreBoard(await renderBoard(<SignalBoard clockGap={1} />), config)
      .crosstalk,
  ).toEqual([])
  const uncovered = exploreBoard(
    await renderBoard(<SignalBoard noPlane />),
    config,
  ).crosstalk[0]
  expect(uncovered.edgeNoiseV).toBeNull()
  expect(uncovered.cables).toEqual([])
})

test("native pair metadata identifies matched and skewed legs and checks the longest uncoupled run", async () => {
  const matched = exploreBoard(await renderBoard(<SignalBoard />), config)
    .differentialPairs[0]
  expect(matched.name).toBe("DATA")
  expect([
    matched.skewMm,
    matched.skewS,
    matched.uncoupledMm,
    matched.edgeCommonModeV,
  ]).toEqual([0, 0, 0, 0])
  expect(matched.cables[0].worstAt3m.dbuvM).toBeNull()
  const board = await renderBoard(<SignalBoard detour={4} />)
  const {
    differentialPairs: [skewed],
    skippedPairs,
  } = exploreBoard(board, config)
  expect(skippedPairs).toEqual([])
  expect([skewed.positiveMm, skewed.negativeMm, skewed.uncoupledMm]).toEqual([
    42, 50, 15,
  ])
  expect(skewed.exceedsLengthSkew && skewed.exceedsUncoupledLength).toBe(true)
  expect(skewed.skewS * 1e12).toBeCloseTo(45.19, 2)
  expect(skewed.edgeCommonModeV).toBeCloseTo(0.018075, 6)
  expect(skewed.cables[0].worstAt3m.dbuvM).toBeCloseTo(66.75, 2)
  expect(exploreBoard(board).differentialPairs[0].edgeCommonModeV).toBeNull()
  expect(
    exploreBoard(board, {
      ...config,
      nets: [{ ...clock, netName: "DP" }],
    }).crosstalk.some((hit) => hit.victim === "DN"),
  ).toBe(false)
})

test("same-rail grounded decap, actual copper legs, ground vias and specified harmonic current", async () => {
  const near = exploreBoard(await renderBoard(<PowerBoard />), config)
    .decoupling[0]
  const far = exploreBoard(await renderBoard(<PowerBoard capX={12} />), config)
    .decoupling[0]
  const via = exploreBoard(
    await renderBoard(<PowerBoard capX={12} groundVias />),
    config,
  ).decoupling[0]
  const absent = exploreBoard(await renderBoard(<PowerBoard noCap />), config)
    .decoupling[0]
  expect([near.chip, near.pin, near.capacitor, near.distanceMm]).toEqual([
    "U1",
    "VDD",
    "C1",
    2,
  ])
  expect(near.exceeds3mm || near.exceeds2nh).toBe(false)
  expect(near.loop?.inductanceNh).toBeCloseTo(1.3921, 4)
  expect(far.exceeds3mm && far.exceeds2nh).toBe(true)
  expect(far.loop?.traceMm).toBe(24)
  expect(far.inductiveNoise[0].reactanceOhms).toBeCloseTo(13.12045, 5)
  expect(far.inductiveNoise[0].voltsRms).toBeCloseTo(0.1312, 4)
  expect(far.inductiveNoise[1].reactanceOhms).toBeCloseTo(
    3 * far.inductiveNoise[0].reactanceOhms,
    5,
  )
  expect(far.inductiveNoise[1].voltsRms).toBeNull()
  expect(via.loop?.viaCount).toBe(2)
  expect(via.loop?.inductanceNh).toBeCloseTo(11.21081, 5)
  expect(absent.capacitor).toBeNull()
  expect(absent.loop).toBeNull()
  expect(absent.inductiveNoise).toEqual([])
})

test("a four-layer plane overlap meets the third harmonic; detuning and a notched rail remove the match", async () => {
  const board = await renderBoard(<PowerBoard />)
  const { cavityMatches, skippedPours } = exploreBoard(board, config)
  expect(skippedPours).toEqual([])
  expect(cavityMatches).toHaveLength(1)
  const [mode] = cavityMatches
  expect([mode.m, mode.n, mode.rail, mode.harmonicHz]).toEqual([
    1,
    0,
    "VDD",
    750e6,
  ])
  expect(mode.modeHz / 1e6).toBeCloseTo(752.491, 3)
  expect(mode.decapCount).toBe(1)
  expect(mode.decapsPerCm2).toBeCloseTo(0.02024, 5)
  expect(mode.sparseDecoupling).toBe(true)
  expect(
    exploreBoard(board, { ...config, nets: [{ ...clock, frequencyHz: 200e6 }] })
      .cavityMatches,
  ).toEqual([])
  const notched = exploreBoard(await renderBoard(<PowerBoard notch />), config)
  expect(notched.skippedPours).toHaveLength(1)
  expect(notched.cavityMatches).toEqual([])
})
