import { expect, test } from "bun:test"
import { fieldPeaks, summarize } from "../src/openems"
import { mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"

const field = {
  quantity: "E" as const,
  file: "E.bin",
  components: 6,
  x: [1, 2],
  y: [3, 4],
  z: [5, 6],
  scale: 0.5,
  frames: [{ f: 1e8 }, { f: 5e8 }],
}
const data = new Int16Array(96)
data[5] = -3
data[5 + 5 * 8] = 4
data[48 + 2] = -10

test("combines complex vector components and decodes x-fastest positions per frequency", () => {
  expect(fieldPeaks(field, data)).toEqual([
    { frequencyHz: 1e8, peakMagnitude: 2.5, positionMm: [2, 3, 6] },
    { frequencyHz: 5e8, peakMagnitude: 5, positionMm: [1, 4, 5] },
  ])
  expect(() => fieldPeaks(field, data.slice(1))).toThrow("volume")
})

test("keeps solver limits visible and rejects incomplete E/H results", async () => {
  const dir = await mkdtemp(join(tmpdir(), "emi-fields-"))
  try {
    await Bun.write(join(dir, "plan.json"), "{}")
    await Bun.write(
      join(dir, "solver.log"),
      "Warning: Unused primitive\nWarning: Unused primitive\nRunFDTD: Warning: Max. number of timesteps was reached before the end-criteria\nTime for 50000 iterations with 273240.00 cells",
    )
    const fields = [field, { ...field, quantity: "H", file: "H.bin" }]
    for (const f of fields)
      await Bun.write(join(dir, f.file), new Uint8Array(data.buffer))
    const write = () =>
      Bun.write(
        join(dir, "results.json"),
        JSON.stringify({ fields: { 1: fields }, runs: [{ seconds: 123 }] }),
      )
    await write()
    expect(await summarize(dir)).toMatchObject({
      iterations: 50000,
      solverCells: 273240,
      finalDecayDb: null,
      hitStepLimit: true,
      unusedPrimitives: 2,
      seconds: 123,
    })
    const log = join(dir, "solver.log")
    await Bun.write(
      log,
      "RunFDTD: end-criteria of -40.00dB reached after 6513 timesteps (-nandB)",
    )
    await expect(summarize(dir)).rejects.toThrow("Non-finite")
    await Bun.write(log, "[@ 2s] Timestep: 4342 || Energy: ~  -nan (-  nandB)")
    await expect(summarize(dir)).rejects.toThrow("Non-finite")
    await Bun.write(
      log,
      "RunFDTD: end-criteria of -40.00dB reached after 133988 timesteps (-40.08dB)",
    )
    expect((await summarize(dir)).finalDecayDb).toBe(-40.08)
    fields.pop()
    await write()
    await expect(summarize(dir)).rejects.toThrow("Missing H")
  } finally {
    await rm(dir, { recursive: true })
  }
})

test.skipIf(!process.env.OPENEMS_GUI)(
  "plans independent local sources and selects a single full-board source from TSX",
  async () => {
    const { makeClockBoard } = await import("./clock-board")
    const { simulateEmi } = await import("../src/openems")
    const dir = await mkdtemp(join(tmpdir(), "emi-plan-"))
    try {
      const board = join(dir, "board.json")
      const config = join(dir, "config.json")
      await Bun.write(board, JSON.stringify(await makeClockBoard()))
      const region = { minX: 22, maxX: 35, minY: -5, maxY: 5 }
      await Bun.write(
        config,
        JSON.stringify({
          meshRes: 0.3,
          maxTimesteps: 50000,
          fStopGHz: 6,
          freqsGHz: [1],
          sources: ["C1", "C2"].map((name) => ({
            pads: [name + ".pin1", name + ".pin2"],
            impedance: 50,
            region,
          })),
        }),
      )
      const local = await simulateEmi(
        board,
        config,
        "local",
        join(dir, "local"),
        { planOnly: true },
      )
      const full = await simulateEmi(board, config, "full", join(dir, "full"), {
        planOnly: true,
        sourceNumber: 2,
      })
      const auto = await simulateEmi(board, config, "auto", join(dir, "auto"), {
        planOnly: true,
      })
      expect(auto.jobs).toHaveLength(2)
      expect(auto.jobs[0].selection.region).not.toEqual(region)
      expect(auto.jobs[0].stats.region).toEqual(auto.jobs[0].selection.region)
      expect(auto.jobs[0].stats.cells).toBeLessThan(full.jobs[0].stats.cells)
      expect(auto.jobs[0].stats.region).not.toEqual(auto.jobs[1].stats.region)
      expect(local.jobs).toHaveLength(2)
      expect(full.jobs).toHaveLength(1)
      expect(full.jobs[0].job.pads).toEqual(local.jobs[1].job.pads)
      expect(full.jobs[0].stats.cells).toBeGreaterThan(
        local.jobs[1].stats.cells,
      )
      await expect(
        simulateEmi(board, config, "full", dir, { sourceNumber: 0 }),
      ).rejects.toThrow("Source number")
    } finally {
      await rm(dir, { recursive: true })
    }
  },
)
