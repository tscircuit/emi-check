import { expect, test } from "bun:test"
import type { Point } from "circuit-json"
import { bounds, rectangle } from "../src/geometry"
import { resolveOptions } from "../src/options"
import { makeReturnSolver } from "../src/return-solver"

function plane(rings: Point[][]) {
  return { layer: "bottom" as const, rings, box: bounds(rings[0]) }
}

test("an isolated land cannot hide another reachable return anchor", () => {
  const island = plane([
    rectangle({ center: { x: 0, y: 1 }, width: 1, height: 1 }),
  ])
  const reference = plane([
    rectangle({ center: { x: 0, y: -2 }, width: 10, height: 1 }),
  ])
  const solver = makeReturnSolver(
    { shapes: [island, reference], barrels: [] },
    resolveOptions({}),
  )

  const insideReference = { x: 4, y: -2 }
  expect(
    solver.find({
      layer: "bottom",
      start: { x: 0, y: 0 },
      end: insideReference,
      searchMm: 2,
    }),
  ).toEqual([
    { x: 0, y: -1.5, layer: "bottom" },
    { ...insideReference, layer: "bottom" },
  ])
  expect(
    solver.find({
      layer: "bottom",
      start: { x: 0, y: 0 },
      end: insideReference,
      searchMm: 1,
    }),
  ).toEqual([])
  expect(
    solver.find({
      layer: "bottom",
      start: { x: 0, y: 1 },
      end: insideReference,
      searchMm: 4,
    }),
  ).toEqual([])
})

test("a concave return can cross a shared boundary and follow either winding around a hole", () => {
  const west = rectangle({ center: { x: -2, y: 0 }, width: 4, height: 2 })
  const east = rectangle({ center: { x: 2, y: 0 }, width: 4, height: 4 })
  const hole = rectangle({ center: { x: 2, y: 0 }, width: 2, height: 1 })
  for (const winding of [hole, hole.toReversed()]) {
    const solver = makeReturnSolver(
      { shapes: [plane([west]), plane([east, winding])], barrels: [] },
      resolveOptions({}),
    )
    const start = { x: -3, y: 0 },
      end = { x: 3.5, y: 0 }
    expect(solver.coverage({ layer: "bottom", a: start, b: end })).toEqual([
      [0, 4 / 6.5],
      [6 / 6.5, 1],
    ])
    const path = solver.find({ layer: "bottom", start, end, searchMm: 0 })
    expect(path).toHaveLength(4)
    expect(path.slice(1, 3).map(({ x, y }) => [x, Math.abs(y)])).toEqual([
      [1, 0.5],
      [3, 0.5],
    ])
  }
})
