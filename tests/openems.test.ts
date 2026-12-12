import { compareMeshes, probe } from "../src/convergence"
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
      join(dir, "sim.json"),
      JSON.stringify({
        end_criteria_db: -40,
        dumps: ["E", "H"].map((quantity) => ({ quantity, freqs: [1e8, 5e8] })),
      }),
    )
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
        JSON.stringify({
          fields: { 1: fields },
          runs: [{ seconds: 123 }],
          freq: [1e8, 5e8],
          s: { "1_1": { re: [0, 1.002], im: [0, 0] } },
          zin: { 1: { re: [50, 100], im: [0, 0] } },
        }),
      )
    await write()
    expect(await summarize(dir)).toMatchObject({
      iterations: 50000,
      solverCells: 273240,
      finalDecayDb: null,
      hitStepLimit: true,
      reachedDecayTarget: false,
      maxS11: 1.002,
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
    expect(await summarize(dir)).toMatchObject({
      finalDecayDb: -40.08,
      reachedDecayTarget: true,
    })
    fields[1] = { ...fields[1], frames: [{ f: 1e8 }] }
    await write()
    await expect(summarize(dir)).rejects.toThrow("frequencies")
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
    const { makeBoard } = await import("./board")
    const { simulateEmi } = await import("../src/openems")
    const dir = await mkdtemp(join(tmpdir(), "emi-plan-"))
    try {
      const board = join(dir, "board.json")
      const config = join(dir, "config.json")
      await Bun.write(board, JSON.stringify(await makeBoard()))
      const region = { minX: -6, maxX: 6, minY: -3, maxY: 3 }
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
      expect(auto.jobs[0].selection.fullBoard).toBe(true)
      expect(auto.jobs[1].stats.region).toEqual(full.jobs[0].stats.region)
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

test.skipIf(!process.env.OPENEMS_GUI || !process.env.OPENEMS_PYTHON)(
  "the default CLI solves a full TSX board and rejects an incomplete solve",
  async () => {
    const { makeBoard } = await import("./board")
    const dir = await mkdtemp(join(tmpdir(), "emi-engine-"))
    try {
      const board = join(dir, "board.json")
      await Bun.write(board, JSON.stringify(await makeBoard()))
      async function run(maxTimesteps: number, meshRes = 0.4) {
        const output = join(dir, maxTimesteps + "-" + meshRes)
        const config = output + ".json"
        await Bun.write(
          config,
          JSON.stringify({
            meshRes,
            fStopGHz: 6,
            freqsGHz: [0.1, 0.5, 1],
            threads: 2,
            maxTimesteps,
            sources: [{ pads: ["C1.pin1", "C1.pin2"], impedance: 50 }],
          }),
        )
        const proc = Bun.spawn(
          [
            process.execPath,
            join(import.meta.dir, "../src/cli.ts"),
            board,
            "--config",
            config,
            "--out",
            output,
          ],
          { stderr: "pipe" },
        )
        const message = await new Response(proc.stderr).text()
        const code = await proc.exited
        const report = await Bun.file(join(output, "report.json")).json()
        return { code, message, report, output }
      }
      const solved = await run(50000)
      expect(solved.code, solved.message).toBe(0)
      expect(solved.report.mode).toBe("full")
      const job = solved.report.jobs[0]
      expect(job.reachedDecayTarget).toBe(true)
      expect(job.job.region).toBeNull()
      expect(job.peaks.map((p: { quantity: string }) => p.quantity)).toEqual([
        "E",
        "H",
      ])
      for (const field of job.peaks) {
        expect(field.samples).toHaveLength(3)
        for (const sample of field.samples)
          expect(sample.peakMagnitude).toBeGreaterThan(0)
      }
      const refined = await run(50000, 0.3)
      expect(refined.code, refined.message).toBe(0)
      const coarse = join(solved.output, "source-1")
      const fine = join(refined.output, "source-1")
      const comparison = await compareMeshes(coarse, fine)
      expect(comparison.samples).toHaveLength(3)
      await expect(compareMeshes(fine, coarse)).rejects.toThrow("finer mesh")
      const partial = await run(1500)
      expect(partial.code).toBe(1)
      expect(partial.message).toContain("decay target")
      expect(partial.report.jobs[0].hitStepLimit).toBe(true)
    } finally {
      await rm(dir, { recursive: true })
    }
  },
  120000,
)

test("interpolates complex fields at a fixed physical position", () => {
  expect(probe(field, data, 0, [1.5, 3.5, 5.5])).toEqual([
    -3 / 16,
    0,
    0,
    0,
    0,
    4 / 16,
  ])
  expect(probe(field, data, 1, [1, 4, 5])).toEqual([-5, 0, 0, 0, 0, 0])
  expect(() => probe(field, data, 0, [1, 4, 7])).toThrow("outside")
})
