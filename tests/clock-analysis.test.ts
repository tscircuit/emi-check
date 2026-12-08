import { beforeAll, expect, test } from "bun:test"
import { cju } from "@tscircuit/circuit-json-util"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import type { CircuitJson } from "circuit-json"
import { analyze, type EmiReport, type Stackup } from "../src"
import { makeClockBoard } from "./clock-board"
import { makeCmosNetBoard, makeSharedClockBoard } from "./clock-source-boards"

const inspect = { cacheDir: false } as const
const byName = (report: EmiReport, name: string) =>
  report.nets.find((net) => net.name === name)!
let good: CircuitJson
let bad: CircuitJson

beforeAll(async () => {
  good = await makeClockBoard()
  bad = await makeClockBoard({ bad: true })
})

test("isolated ground islands report a critical return failure and use the configured fallback", async () => {
  const isolated = await makeClockBoard({ bad: true, plane: "isolated" })
  expect(isolated.filter((e) => e.type.endsWith("_error"))).toEqual([])
  const xin = byName(
    analyze(isolated, { ...inspect, returnSearchMm: 7 }),
    "XIN",
  )
  expect(
    xin.violations
      .filter(({ severity }) => severity === "critical")
      .map(({ rule }) => rule),
  ).toEqual(["disconnected-return"])
  expect(
    xin.returnPaths.find(({ status }) => status === "disconnected")?.points,
  ).toEqual([])
  expect(xin.returnDetourMm).toBeCloseTo(14, 8)
  expect(xin.gapAreaMm2).toBeCloseTo(7 * xin.uncoveredLengthMm, 8)
})

test("separate TSX outputs exercise missing-plane and stitching checks", async () => {
  const missing = analyze(await makeClockBoard({ noPlane: true }), inspect)
  const xin = byName(missing, "XIN")
  expect(xin.violations.map(({ rule }) => rule)).toEqual([
    "missing-reference-plane",
    "missing-reference-plane",
  ])
  expect(xin.uncoveredLengthMm).toBeCloseTo(xin.traceLengthMm, 8)
  const [unstitched, stitched] = await Promise.all([
    makeClockBoard({ layerChange: true, noPlane: true }),
    makeClockBoard({ layerChange: true, stitched: true, noPlane: true }),
  ])
  for (const circuit of [unstitched, stitched])
    expect(circuit.filter((e) => e.type.endsWith("_error"))).toEqual([])
  const stitchingHits = (circuit: CircuitJson, stackup?: Stackup) =>
    byName(
      analyze(circuit, {
        ...inspect,
        stackup,
        nets: [{ netName: "XIN", frequencyHz: 25e6 }],
      }),
      "XIN",
    ).violations.filter(({ rule }) => rule === "unstitched-layer-change")
  expect(stitchingHits(unstitched)).toHaveLength(2)
  expect(stitchingHits(stitched)).toHaveLength(0)
  // A saved route can express the same layer change as a through-pad point without a pcb_via.
  const padTransitions = unstitched.flatMap<CircuitJson[number]>((element) => {
    if (element.type === "pcb_via" && element.pcb_trace_id) return []
    if (element.type !== "pcb_trace") return [element]
    return [
      {
        ...element,
        route: element.route.map((point) =>
          point.route_type === "via"
            ? {
                route_type: "through_pad" as const,
                start: { x: point.x, y: point.y },
                end: { x: point.x, y: point.y },
                width: 0.15,
                start_layer: point.from_layer,
                end_layer: point.to_layer,
              }
            : point,
        ),
      },
    ]
  })
  expect(stitchingHits(padTransitions)).toHaveLength(2)
  const layers: Stackup["layers"] = [
    { layer: "top", zMm: 0 },
    { layer: "inner1", zMm: 0.2 },
    { layer: "inner2", zMm: 1.4 },
    { layer: "bottom", zMm: 1.6 },
  ]
  expect(stitchingHits(stitched, { layers })).toHaveLength(2)
  expect(
    stitchingHits(unstitched, {
      layers,
      references: { bottom: { layer: "inner1", netName: "GND" } },
    }),
  ).toHaveLength(0)
})

test("per-net cache survives unrelated TSX placement and invalidates relevant changes", async () => {
  const directory = mkdtempSync(join(import.meta.dir, ".cache-"))
  try {
    const config = { cacheDir: directory }
    const first = analyze(good, config)
    expect(first.cache).toEqual({ hits: 0, misses: 2 })
    const second = analyze(good, config)
    expect(second.cache).toEqual({ hits: 2, misses: 0 })
    expect(second.nets).toStrictEqual(first.nets)
    expect(analyze(good.toReversed(), config).cache).toEqual({
      hits: 2,
      misses: 0,
    })
    expect(
      analyze(good, {
        ...config,
        stackup: {
          references: { bottom: { layer: "top", netName: "UNUSED" } },
        },
      }).cache,
    ).toEqual({ hits: 2, misses: 0 })
    const moved = await makeClockBoard({ unrelatedX: -15 })
    const r1 = (circuit: CircuitJson) => {
      const board = cju(circuit)
      const source = board.source_component.getWhere({ name: "R1" })
      return (
        source &&
        board.pcb_component.getWhere({
          source_component_id: source.source_component_id,
        })
      )
    }
    expect(r1(moved)).not.toEqual(r1(good))
    expect(analyze(moved, config).cache).toEqual({ hits: 2, misses: 0 })
    expect(
      analyze(good, {
        ...config,
        nets: [{ netName: "XIN", frequencyHz: 25e6, riseTimeS: 1e-9 }],
      }).cache,
    ).toEqual({ hits: 1, misses: 1 })
    const changedPour = await makeClockBoard({ planeEdgeMargin: 0.35 })
    expect(cju(changedPour).pcb_trace.list()).toEqual(
      cju(good).pcb_trace.list(),
    )
    expect(analyze(changedPour, config).cache).toEqual({ hits: 0, misses: 2 })
    const originalSplit = analyze(bad, config)
    expect(originalSplit.cache).toEqual({ hits: 0, misses: 2 })
    const movedVia = await makeClockBoard({ bad: true, rightViaX: 30 })
    expect(cju(movedVia).pcb_trace.list()).toEqual(cju(bad).pcb_trace.list())
    const changedSplit = analyze(movedVia, config)
    expect(changedSplit.cache).toEqual({ hits: 0, misses: 2 })
    expect(byName(changedSplit, "XIN").returnDetourMm).toBeLessThan(
      byName(originalSplit, "XIN").returnDetourMm,
    )
    expect(analyze(movedVia.toReversed(), config).cache).toEqual({
      hits: 2,
      misses: 0,
    })
    expect(
      readdirSync(directory).every((file) => /^[0-9a-f]{64}\.json$/.test(file)),
    ).toBe(true)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}, 15_000)

test("annotation by trace ID overrides the source and enables optional cable scoring", () => {
  const xin = byName(analyze(good, inspect), "XIN")
  const report = analyze(good, {
    ...inspect,
    standards: ["fcc-b"],
    maxHarmonics: 4,
    nets: [
      {
        source_trace_id: xin.sourceTraceIds[1],
        frequencyHz: 50e6,
        amplitudeV: 1.8,
        driveCurrentA: 0.002,
        cable: { lengthM: 0.3, commonModeFraction: 0.01 },
      },
    ],
  })
  const overridden = byName(report, "XIN")
  expect(overridden.source.frequencyHz).toBe(50e6)
  expect(overridden.source.driveCurrentA).toBe(0.002)
  expect(overridden.harmonics.map(({ order }) => order)).toEqual([1, 3, 5, 7])
  expect(overridden.harmonics[0].fields[0].commonModeVm).toBeGreaterThan(0)
  expect(
    overridden.harmonics[0].comparisons.map(({ standard }) => standard),
  ).toEqual(["fcc-b"])
  expect(report.nets.find((n) => n.name === "XOUT")?.source.frequencyHz).toBe(
    25e6,
  )
  expect(() =>
    analyze(good, {
      ...inspect,
      nets: [{ netName: "unlisted", frequencyHz: 1e6 }],
    }),
  ).toThrow("matched no net")
})

test("cable length alone uses the return voltage and a zero fraction overrides it", () => {
  const noCable = byName(analyze(bad, inspect), "XIN")
  const withCable = (commonModeFraction?: number) =>
    byName(
      analyze(bad, {
        ...inspect,
        nets: [
          {
            netName: "XIN",
            frequencyHz: 25e6,
            cable: { lengthM: 0.3, commonModeFraction },
          },
        ],
      }),
      "XIN",
    )
  const board = noCable.harmonics[0]
  const cable = withCable().harmonics[0]
  const manual = withCable(0).harmonics[0]
  expect(
    cable.fields[0].commonModeVm / board.fields[0].commonModeVm,
  ).toBeCloseTo(8, 8)
  expect(manual.commonModeVoltageV).toBe(cable.commonModeVoltageV)
  expect(manual.fields[0].commonModeVm).toBe(0)
})

test("a named source net can select a routed signal without a crystal component", async () => {
  const circuit = await makeCmosNetBoard()
  expect(analyze(circuit, inspect).nets).toEqual([])
  const report = analyze(circuit, {
    ...inspect,
    nets: [{ netName: "SYS_CLK", frequencyHz: 20e6 }],
  })
  const net = byName(report, "SYS_CLK")
  expect(net.source).toEqual({
    kind: "annotated",
    frequencyHz: 20e6,
    riseTimeS: 1e-9,
    amplitudeV: 3.3,
    driverOhms: 25,
    loadCapacitanceF: 5e-12,
    crystalHarmonicDbc: -30,
  })
  expect(net.sourceTraceIds).toHaveLength(2)
  expect(net.traceLengthMm).toBeGreaterThan(0)
})

test("a lower-frequency crystal on a shared net can produce the tightest margin", async () => {
  const circuit = await makeSharedClockBoard()
  expect(circuit.filter((e) => e.type.endsWith("_error"))).toEqual([])
  const report = analyze(circuit, { ...inspect, maxFrequencyHz: 30e6 })
  const xin = byName(report, "XIN")
  expect(
    xin.notes.some((note) => note.includes("Multiple clock components")),
  ).toBe(true)
  expect(xin.source.frequencyHz).toBe(10e6)
  expect(xin.worstMargin?.frequencyHz).toBe(30e6)
  expect(byName(report, "XOUT").worstMargin).toBeNull()
})

test("routing, edge clearance and score handle absent geometry independently", () => {
  const noOutline = analyze(
    good.filter((e) => e.type !== "pcb_board"),
    inspect,
  )
  const xin = byName(noOutline, "XIN")
  expect(xin.traceLengthMm).toBeCloseTo(7.317178, 6)
  expect(xin.notes).toContain(
    "Board outline unavailable. Edge clearance was skipped.",
  )
  const noTraces = analyze(
    good.filter((e) => e.type !== "pcb_trace"),
    inspect,
  )
  expect(byName(noTraces, "XIN").worstMargin).toBeNull()
  expect(byName(noTraces, "XIN").traceLengthMm).toBe(0)
  const repeatedRoutePoints = good.map((e) =>
    e.type === "pcb_trace"
      ? {
          ...e,
          route: e.route.flatMap<(typeof e.route)[number]>((point) =>
            point.route_type === "wire" ? [point, point] : [point],
          ),
        }
      : e,
  )
  expect(analyze(repeatedRoutePoints, inspect).nets).toEqual(
    analyze(good, inspect).nets,
  )
})
