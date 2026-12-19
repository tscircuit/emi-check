import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { EmiError } from "../src"
import { type Field } from "../src/field-peaks"
import { readSummary } from "../src/read-summary"
import { readStackup } from "../src/stackup"

const eField: Field = {
  quantity: "E",
  file: "E.bin",
  components: 6,
  x: [1, 2],
  y: [3, 4],
  z: [5, 6],
  scale: 0.5,
  frames: [{ f: 1e8 }],
}
const hField: Field = { ...eField, quantity: "H", file: "H.bin" }
const validVolume = new Uint8Array(new Int16Array(48).buffer)

async function writeSummaryFixture(options: {
  log: string
  eBytes?: Uint8Array
  resultsOverride?: Record<string, unknown>
}) {
  const dir = await mkdtemp(join(tmpdir(), "emi-summary-"))
  await Bun.write(join(dir, "plan.json"), "{}")
  await Bun.write(
    join(dir, "sim.json"),
    JSON.stringify({
      end_criteria_db: -40,
      dumps: ["E", "H"].map((quantity) => ({ quantity, freqs: [1e8] })),
    }),
  )
  await Bun.write(join(dir, "solver.log"), options.log)
  await Bun.write(join(dir, "E.bin"), options.eBytes ?? validVolume)
  await Bun.write(join(dir, "H.bin"), validVolume)
  await Bun.write(
    join(dir, "results.json"),
    JSON.stringify({
      fields: { 1: [eField, hField] },
      runs: [{ seconds: 42 }],
      freq: [1e8],
      s: { "1_1": { re: [0.1], im: [0] } },
      zin: { 1: { re: [50], im: [0] } },
      ...options.resultsOverride,
    }),
  )
  return dir
}

test("readSummary parses scientific-notation openEMS cell counts and decay values", async () => {
  const dir = await writeSummaryFixture({
    log: "RunFDTD: end-criteria of -4.00e+01dB reached after 12345 timesteps (-5.12e+01dB)\nTime for 12345 iterations with 1.25e+06 cells",
  })
  try {
    const summary = await readSummary(dir)
    expect(summary.iterations).toBe(12345)
    expect(summary.solverCells).toBe(1_250_000)
    expect(summary.finalDecayDb).toBe(-51.2)
    expect(summary.reachedDecayTarget).toBe(true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("readSummary throws structured EmiError for odd-byte field volumes and malformed port sweeps", async () => {
  const oddDir = await writeSummaryFixture({
    log: "RunFDTD: end-criteria of -40.00dB reached after 100 timesteps (-41.00dB)",
    eBytes: new Uint8Array(95),
  })
  try {
    await expect(readSummary(oddDir)).rejects.toMatchObject({
      name: "EmiError",
      errorData: { error_type: "invalid_results" },
    })
  } finally {
    await rm(oddDir, { recursive: true, force: true })
  }

  const missingSweepDir = await writeSummaryFixture({
    log: "RunFDTD: end-criteria of -40.00dB reached after 100 timesteps (-41.00dB)",
    resultsOverride: { s: {} },
  })
  try {
    const err = await readSummary(missingSweepDir).catch((e) => e)
    expect(err).toBeInstanceOf(EmiError)
    expect(err.errorData.error_type).toBe("invalid_results")
  } finally {
    await rm(missingSweepDir, { recursive: true, force: true })
  }
})

test("readStackup rejects leading or trailing dielectric layers outside copper bounds", () => {
  const topCopper = {
    layer_type: "copper",
    layer: "top",
    thickness: 0.035,
  }
  const dielectric = {
    layer_type: "dielectric",
    thickness: 1.53,
    material: "fr4",
    relative_permittivity: 4.5,
  }
  const bottomCopper = {
    layer_type: "copper",
    layer: "bottom",
    thickness: 0.035,
  }
  const makeCircuit = (layers: unknown[]) => [
    {
      type: "pcb_board",
      pcb_board_id: "board_1",
      num_layers: 2,
    },
    {
      type: "pcb_stackup",
      pcb_stackup_id: "stackup_1",
      pcb_board_id: "board_1",
      layers,
    },
  ]

  expect(
    readStackup(makeCircuit([topCopper, dielectric, bottomCopper])),
  ).toHaveLength(3)
  expect(() =>
    readStackup(makeCircuit([dielectric, topCopper, dielectric, bottomCopper])),
  ).toThrow("Expected separated copper layers in board order")
  expect(() =>
    readStackup(makeCircuit([topCopper, dielectric, bottomCopper, dielectric])),
  ).toThrow("Expected separated copper layers in board order")
})
