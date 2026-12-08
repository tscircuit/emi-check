import { beforeAll, expect, test } from "bun:test"
import { cju } from "@tscircuit/circuit-json-util"
import type { CircuitJson, Point } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { makeClockBoard } from "./clock-board"
import { PowerBoard, SignalBoard, renderBoard } from "./explore/boards"

async function renderFixtures() {
  return {
    good: await makeClockBoard(),
    split: await makeClockBoard({ bad: true }),
    solid: await makeClockBoard({ bad: true, plane: "solid" }),
    bridged: await makeClockBoard({ bad: true, plane: "bridged" }),
    slot: await makeClockBoard({ bad: true, plane: "slot" }),
    crosstalk: await renderBoard(<SignalBoard />),
    separated: await renderBoard(<SignalBoard clockGap={1} />),
    skew: await renderBoard(<SignalBoard detour={4} />),
    near: await renderBoard(<PowerBoard />),
    far: await renderBoard(<PowerBoard capX={12} />),
    notched: await renderBoard(<PowerBoard notch />),
  }
}

let boards: Awaited<ReturnType<typeof renderFixtures>>
beforeAll(async () => {
  boards = await renderFixtures()
}, 15_000)

const signalViewport = { minX: -25, minY: -6, maxX: 25, maxY: 7 }
const decapViewport = { minX: -10, minY: -4, maxX: 15, maxY: 5 }
const snapshots = [
  { name: "clock-good", board: "good" },
  { name: "clock-bad-split", board: "split" },
  { name: "return-solid", board: "solid" },
  { name: "return-bridged", board: "bridged" },
  { name: "return-slot", board: "slot" },
  { name: "crosstalk", board: "crosstalk", viewport: signalViewport },
  { name: "crosstalk-separated", board: "separated", viewport: signalViewport },
  { name: "diff-pair-skew", board: "skew", viewport: signalViewport },
  { name: "decap-near", board: "near", viewport: decapViewport },
  { name: "decap-far", board: "far", viewport: decapViewport },
  { name: "plane-cavity", board: "near" },
  { name: "plane-cavity-notched", board: "notched" },
] as const

test.each(snapshots)("$name PCB snapshot", async (fixture) => {
  const svg =
    convertCircuitJsonToPcbSvg(boards[fixture.board], {
      width: 900,
      matchBoardAspectRatio: true,
      viewport: "viewport" in fixture ? fixture.viewport : undefined,
      backgroundColor: "#f8fafc",
      colorOverrides: {
        copper: {
          top: "#a62727",
          bottom: "#3979ae",
          inner1: "#3979ae",
          inner2: "#e1a545",
        },
        soldermask: { top: "#e2e8f0", bottom: "#e2e8f0" },
        substrate: "#e2e8f0",
        boardOutline: "#64748b",
      },
      includeVersion: false,
      showSolderMask: false,
      shouldDrawErrors: false,
    }).replaceAll("><", ">\n<") + "\n"

  expect(svg).toContain('data-type="pcb_trace"')
  expect(svg).toContain('data-type="pcb_copper_pour"')
  await expect(svg).toMatchSvgSnapshot(import.meta.path, fixture.name)
})

function namedTopRoute(board: CircuitJson, name: string) {
  const circuit = cju(board)
  const source = circuit.source_trace.getWhere({ name })
  if (!source) throw new Error("Missing source trace " + name)
  const trace = circuit.pcb_trace.getWhere({
    source_trace_id: source.source_trace_id,
  })
  if (!trace) throw new Error("Missing routed fixture trace " + name)
  return trace.route.map((point) => {
    if (point.route_type !== "wire" || point.layer !== "top") {
      throw new Error("Expected a top-layer wire point on " + name)
    }
    return point
  })
}

function distance(a: Point, b: Point) {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

function length(route: Point[]) {
  return route
    .slice(1)
    .reduce((total, point, i) => total + distance(route[i], point), 0)
}

test("a routed 25 MHz crystal crosses a 12.4 mm bottom GND split without a render error", () => {
  for (const board of [boards.good, boards.split]) {
    expect(board.filter((e) => e.type.endsWith("_error"))).toEqual([])
  }

  const split = cju(boards.split)
  const gnd = split.source_net.getWhere({ name: "GND" })
  if (!gnd) throw new Error("Missing fixture ground net")
  const pours = split.pcb_copper_pour.list({
    layer: "bottom",
    source_net_id: gnd.source_net_id,
  })
  expect(pours).toHaveLength(2)
  const [left, right] = pours
    .map((pour) => {
      if (pour.shape !== "brep") throw new Error("Expected a BREP copper pour")
      const points = pour.brep_shape.outer_ring.vertices
      const xs = points.map((point) => point.x)
      const ys = points.map((point) => point.y)
      return {
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minY: Math.min(...ys),
        maxY: Math.max(...ys),
      }
    })
    .sort((a, b) => a.minX - b.minX)
  expect(right.minX - left.maxX).toBeCloseTo(12.4, 6)

  const short = namedTopRoute(boards.good, "XIN")
  const long = namedTopRoute(boards.split, "XIN")
  const [, start, end] = long
  expect(start.y).toBe(end.y)
  expect(start.x).toBeWithin(left.minX, left.maxX)
  expect(end.x).toBeWithin(right.minX, right.maxX)
  for (const pour of [left, right])
    expect(start.y).toBeWithin(pour.minY, pour.maxY)
  expect(length(short)).toBeCloseTo(5.2, 6)
  expect(length(long)).toBeCloseTo(77.2, 6)
  expect(distance(short[0], short.at(-1)!)).toBeCloseTo(3.2, 6)
  expect(distance(long[0], long.at(-1)!)).toBeCloseTo(61.2, 6)
})

test("the return variants share the same long XIN route", () => {
  const split = namedTopRoute(boards.split, "XIN")
  for (const board of [boards.solid, boards.bridged, boards.slot]) {
    expect(namedTopRoute(board, "XIN")).toEqual(split)
  }
  expect(cju(boards.bridged).pcb_plated_hole.list()).toHaveLength(4)
})

test("the differential pair detour adds 8 mm to DN", () => {
  expect(length(namedTopRoute(boards.crosstalk, "DP"))).toBe(42)
  expect(length(namedTopRoute(boards.crosstalk, "DN"))).toBe(42)
  expect(length(namedTopRoute(boards.skew, "DP"))).toBe(42)
  expect(length(namedTopRoute(boards.skew, "DN"))).toBe(50)
})
