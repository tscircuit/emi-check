import { beforeAll, expect, test } from "bun:test"
import { cju } from "@tscircuit/circuit-json-util"
import type { CircuitJson } from "circuit-json"
import {
  analyze,
  renderBoardSvg,
  renderSpectrumSvg,
  renderSvg,
  type EmiReport,
} from "../src"
import { makeClockBoard } from "./clock-board"

const inspect = { cacheDir: false } as const
const byName = (report: EmiReport, name: string) =>
  report.nets.find((net) => net.name === name)!
let good: CircuitJson
let bad: CircuitJson

beforeAll(async () => {
  good = await makeClockBoard()
  bad = await makeClockBoard({ bad: true })
})

test("real TSX fixtures rank the long clock routes over split copper higher", async () => {
  const solid = analyze(good, inspect)
  const split = analyze(bad, inspect)
  expect(solid.nets.map((n) => n.name)).toEqual(["XIN", "XOUT"])
  expect(cju(good).pcb_copper_pour.list()).toHaveLength(1)
  expect(cju(bad).pcb_copper_pour.list()).toHaveLength(2)
  for (const circuit of [good, bad])
    expect(circuit.filter((e) => e.type.endsWith("_error"))).toEqual([])
  for (const name of ["XIN", "XOUT"]) {
    const a = byName(solid, name)
    const b = byName(split, name)
    expect(a.source.frequencyHz).toBe(25e6)
    expect(a.source.riseTimeS).toBe(2e-9)
    expect(a.pcbTraceIds).toHaveLength(2)
    expect(a.violations).toEqual([])
    expect(b.violations.map(({ rule }) => rule)).toEqual(
      name === "XIN"
        ? ["plane-gap", "board-edge", "electrically-long", "crystal-distance"]
        : ["plane-gap", "electrically-long", "crystal-distance"],
    )
    expect(b.uncoveredLengthMm).toBeGreaterThan(12)
    expect(a.worstMargin!.marginDb - b.worstMargin!.marginDb).toBeGreaterThan(
      20,
    )
  }
  expect(renderBoardSvg(good, solid)).toContain("Board view")
  expect(renderSpectrumSvg(split)).toContain("Spectrum · XIN")
  await expect(renderSvg(good, solid)).toMatchSvgSnapshot(
    import.meta.path,
    "good",
  )
  await expect(renderSvg(bad, split)).toMatchSvgSnapshot(
    import.meta.path,
    "bad",
  )
})

test("CMOS-like drive settings on the same clock layouts", async () => {
  const nets = ["XIN", "XOUT"].map((netName) => ({
    netName,
    frequencyHz: 25e6,
    riseTimeS: 1e-9,
    amplitudeV: 3.3,
  }))
  for (const [name, circuit] of [
    ["good", good],
    ["bad", bad],
  ] as const) {
    const report = analyze(circuit, { ...inspect, nets })
    await expect(renderSvg(circuit, report)).toMatchSvgSnapshot(
      import.meta.path,
      name + "-cmos-osc",
    )
  }
})

test("equal clock routes rank solid, bridged, slot and full-split reference copper", async () => {
  const [solid, bridged, slot] = await Promise.all([
    makeClockBoard({ bad: true, plane: "solid" }),
    makeClockBoard({ bad: true, plane: "bridged" }),
    makeClockBoard({ bad: true, plane: "slot" }),
  ])
  const boards = { solid, split: bad, bridged, slot }
  const reports = Object.entries(boards).map(([name, circuit]) => {
    expect(circuit.filter((e) => e.type.endsWith("_error"))).toEqual([])
    const report = analyze(circuit, inspect)
    return { name, circuit, report, net: byName(report, "XIN") }
  })
  const [a, b, c, d] = reports.map(({ net }) => net)
  for (const net of [b, c, d]) {
    expect(net.traceLengthMm).toBeCloseTo(a.traceLengthMm, 8)
    expect(net.worstMargin?.frequencyHz).toBe(a.worstMargin?.frequencyHz)
    expect(net.worstMargin?.standard).toBe(a.worstMargin?.standard)
  }

  const margin = (net: typeof a) => net.worstMargin!.marginDb
  const penalty = margin(a) - margin(b)
  expect(penalty).toBeWithin(10, 25)
  expect(reports.map(({ net }) => Number(margin(net).toFixed(2)))).toEqual([
    46.12, 25.64, 41.08, 36.91,
  ])
  expect(margin(a)).toBeGreaterThan(margin(c))
  expect(margin(c)).toBeGreaterThan(margin(d))
  expect(margin(d)).toBeGreaterThan(margin(b))
  expect(a.returnPaths.every(({ status }) => status === "direct")).toBe(true)
  expect(a.gapAreaMm2).toBe(0)
  // 61.2 mm main chord plus a ~2.11 mm load-branch chord, each 1.6 mm above the plane.
  expect(a.loopAreaMm2).toBeCloseTo(101.3, 1)
  expect(a.kneeFrequencyHz).toBeCloseTo(159_154_943.09, 1)
  expect(a.returnDetourMm).toBe(0)
  expect(
    a.harmonics.every(({ commonModeVoltageV }) => commonModeVoltageV === 0),
  ).toBe(true)
  expect(b.gapAreaMm2).toBeGreaterThan(300)
  expect(b.returnDetourMm).toBeGreaterThan(100)
  expect(c.returnDetourMm).toBeLessThan(15)
  const detour = (net: typeof a) =>
    net.returnPaths.find(({ status }) => status === "detour")!
  const layerChanges = (net: typeof a) =>
    detour(net).points.filter(
      (p, i, path) => i > 0 && p.layer !== path[i - 1].layer,
    )
  expect(layerChanges(b).map(({ x }) => x)).toEqual([-32.51, 31.8])
  expect(layerChanges(c).map(({ x, y }) => [x, y])).toEqual([
    [-6.8, 5.75],
    [6.8, 5.75],
  ])
  expect(layerChanges(d)).toEqual([])
  expect(Math.min(...detour(d).points.map(({ y }) => y))).toBeCloseTo(2.8, 6)

  const harmonic = b.harmonics.find(
    ({ order }) => order === b.worstMargin?.order,
  )!
  expect(harmonic.commonModeVoltageV / harmonic.currentA).toBeCloseTo(
    2 * Math.PI * harmonic.frequencyHz * b.returnInductanceH,
    10,
  )
  expect(harmonic.commonModeCurrentA * 150).toBeCloseTo(
    harmonic.commonModeVoltageV,
    12,
  )
  for (const { name, circuit, report } of reports) {
    const svg = renderSvg(circuit, report)
    expect(svg).toContain("<polyline")
    expect(svg.includes("Loop projection")).toBe(name !== "solid")
    await expect(svg).toMatchSvgSnapshot(import.meta.path, "return-" + name)
  }
}, 15_000)
