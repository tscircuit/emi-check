import { expect, test } from "bun:test"
import { analyze, RadiatedEmissionPipelineSolver } from "../src"
import { makeClockBoard } from "./clock-board"

test("the radiated-emission pipeline steps through each stage and matches analyze", async () => {
  const circuitJson = await makeClockBoard({ bad: true })
  const config = { cacheDir: false as const }
  const pipeline = new RadiatedEmissionPipelineSolver({ circuitJson, config })
  pipeline.solve()

  expect(pipeline.solved).toBe(true)
  expect(pipeline.getOutput().report).toEqual(analyze(circuitJson, config))
  const uncoveredRuns = pipeline
    .getOutput()
    .nets.flatMap(({ traces }) => traces.flatMap(({ runs }) => runs))
    .filter(({ covered }) => !covered)
  expect(uncoveredRuns.length).toBeGreaterThan(0)
  expect(
    pipeline.getSolver("returnPathVisibilityGraphSolver")!.iterations,
  ).toBeGreaterThan(10 * uncoveredRuns.length)
})
