import { beforeAll, expect, test } from "bun:test"
import type { BaseSolver } from "@tscircuit/solver-utils"
import type { CircuitJson } from "circuit-json"
import { type GraphicsObject, getSvgFromGraphicsObject } from "graphics-debug"
import { RadiatedEmissionPipelineSolver } from "../src"
import { ReturnPathVisibilityGraphSolver } from "../src/solvers/ReturnPathVisibilityGraphSolver"
import { makeClockBoard } from "./clock-board"

let bridged: CircuitJson
beforeAll(async () => {
  bridged = await makeClockBoard({ bad: true, plane: "bridged" })
})

const graphicsSvg = (graphics: GraphicsObject) =>
  getSvgFromGraphicsObject(graphics, {
    backgroundColor: "white",
    includeTextLabels: false,
  })

test("each pipeline stage visualizes its contribution on the bridged split board", async () => {
  const pipeline = new RadiatedEmissionPipelineSolver({
    circuitJson: bridged,
    config: { cacheDir: false },
  })
  let searchSnapshotted = false
  for (const { solverName } of pipeline.pipelineDef) {
    let stage: BaseSolver | undefined
    while (pipeline.getCurrentStageName() === solverName) {
      pipeline.step()
      const active = pipeline.activeSubSolver
      stage = active ?? stage
      if (
        !searchSnapshotted &&
        active instanceof ReturnPathVisibilityGraphSolver &&
        (active.activeSearch?.pending.size ?? 0) > 3
      ) {
        searchSnapshotted = true
        await expect(graphicsSvg(pipeline.visualize())).toMatchSvgSnapshot(
          import.meta.path,
          "returnPathVisibilityGraphSolver-searching",
        )
      }
    }
    await expect(graphicsSvg(stage!.visualize())).toMatchSvgSnapshot(
      import.meta.path,
      solverName,
    )
  }
  expect(searchSnapshotted).toBe(true)
}, 30_000)
