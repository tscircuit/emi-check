import { mkdir, open } from "node:fs/promises"
import { join, resolve } from "node:path"

export type Field = {
  quantity: "E" | "H"
  file: string
  x: number[]
  y: number[]
  z: number[]
  scale: number
  components: number
  frames: { f: number }[]
}

// run_sim.py writes [frequency][realX,imagX,...][z][y][x].
export function fieldPeaks(field: Field, data: Int16Array) {
  const { x, y, z, frames, scale } = field
  const size = x.length * y.length * z.length
  if (
    !size ||
    ![x, y, z].every((axis) => axis.every(Number.isFinite)) ||
    frames.some(({ f }) => !Number.isFinite(f) || f <= 0) ||
    !frames.length ||
    field.components !== 6 ||
    data.length !== frames.length * 6 * size ||
    !Number.isFinite(scale) ||
    scale <= 0
  )
    throw new Error("Invalid frequency-domain field volume")
  return frames.map(({ f }, frame) => {
    let max = 0
    let index = 0
    for (let i = 0; i < size; i++) {
      let power = 0
      for (let c = 0; c < 6; c++) power += data[(frame * 6 + c) * size + i] ** 2
      if (power > max) {
        max = power
        index = i
      }
    }
    return {
      frequencyHz: f,
      peakMagnitude: Math.sqrt(max) * scale,
      positionMm:
        max === 0
          ? null
          : [
              x[index % x.length],
              y[Math.floor(index / x.length) % y.length],
              z[Math.floor(index / (x.length * y.length))],
            ],
    }
  })
}

export async function summarize(dir: string) {
  const log = await Bun.file(join(dir, "solver.log")).text()
  // openEMS can exit zero and print "end-criteria ... reached" on NaN.
  if (/^(?:.*Energy:|RunFDTD:).*?(?:nan|inf(?:inity)?)(?:dB|\b)/im.test(log))
    throw new Error(
      `Non-finite openEMS energy in ${dir}. Discard these fields and review the mesh and component models.`,
    )
  const results = await Bun.file(join(dir, "results.json")).json()
  const sim = await Bun.file(join(dir, "sim.json")).json()
  const fields: Field[] = results.fields["1"] ?? []
  const peaks = await Promise.all(
    ["E", "H"].map(async (quantity) => {
      const field = fields.find((f) => f.quantity === quantity)
      if (!field) throw new Error(`Missing ${quantity} volume in ${dir}`)
      const requested: number[] = sim.dumps.find(
        (d: Field) => d.quantity === quantity,
      )?.freqs
      if (
        !requested?.length ||
        field.frames.length !== requested.length ||
        requested.some((f, i) => Math.abs(field.frames[i].f - f) > f * 1e-6)
      )
        throw new Error(`Unexpected ${quantity} field frequencies in ${dir}`)
      const bytes = await Bun.file(join(dir, field.file)).arrayBuffer()
      return { quantity, samples: fieldPeaks(field, new Int16Array(bytes)) }
    }),
  )
  const timing = /Time for (\d+) iterations with ([\d.]+) cells/.exec(log)
  const decay =
    /end-criteria of [-\d.]+dB reached after \d+ timesteps \(([-\d.]+)dB\)/.exec(
      log,
    )
  const freq: number[] = results.freq
  const reflection = results.s["1_1"]
  const impedance = results.zin["1"]
  if (
    !freq.length ||
    !freq.every(Number.isFinite) ||
    ![reflection.re, reflection.im, impedance.re, impedance.im].every(
      (a) => a.length === freq.length && a.every(Number.isFinite),
    )
  )
    throw new Error(`Invalid openEMS port sweep in ${dir}`)
  const maxS11 = freq.reduce(
    (max, _, i) =>
      Math.max(max, Math.hypot(reflection.re[i], reflection.im[i])),
    0,
  )
  const portSamples = peaks[0].samples.map(({ frequencyHz }) => {
    const i = freq.reduce(
      (best, f, j) =>
        Math.abs(f - frequencyHz) < Math.abs(freq[best] - frequencyHz)
          ? j
          : best,
      0,
    )
    return {
      frequencyHz: freq[i],
      impedanceOhm: { re: impedance.re[i], im: impedance.im[i] },
      s11Magnitude: Math.hypot(reflection.re[i], reflection.im[i]),
    }
  })
  const hitStepLimit = /timesteps was reached before/i.test(log)
  const finalDecayDb = decay ? Number(decay[1]) : null
  const reachedDecayTarget =
    !hitStepLimit &&
    finalDecayDb !== null &&
    finalDecayDb <= sim.end_criteria_db
  const warnings = [
    ...new Set(log.split("\n").filter((line) => /warning/i.test(line))),
  ]
  if (maxS11 > 1)
    warnings.push(
      "Reflection magnitude exceeds one. Check port setup and mesh convergence.",
    )
  return {
    ...(await Bun.file(join(dir, "plan.json")).json()),
    seconds: results.runs[0].seconds,
    iterations: timing ? Number(timing[1]) : null,
    solverCells: timing ? Number(timing[2]) : null,
    finalDecayDb,
    reachedDecayTarget,
    hitStepLimit,
    maxS11,
    portSamples,
    unusedPrimitives: log.match(/Unused primitive/g)?.length ?? 0,
    solverWarnings: warnings,
    peaks,
  }
}

export async function simulateEmi(
  board: string,
  config: string,
  mode: string,
  output: string,
  {
    planOnly = false,
    sourceNumber,
  }: { planOnly?: boolean; sourceNumber?: number } = {},
) {
  if (mode !== "local" && mode !== "full" && mode !== "auto")
    throw new Error("Choose auto, local or full mode")
  const root = process.env.OPENEMS_GUI
  if (!root) throw new Error("Set OPENEMS_GUI to the openems-gui checkout")
  const { sources, ...settings } = await Bun.file(config).json()
  if (!Array.isArray(sources) || !sources.length)
    throw new Error("Expected at least one source")
  if (
    sourceNumber !== undefined &&
    (!Number.isSafeInteger(sourceNumber) ||
      sourceNumber < 1 ||
      sourceNumber > sources.length)
  )
    throw new Error("Source number must be between 1 and " + sources.length)
  const out = resolve(output)
  await mkdir(out, { recursive: true })
  if (await Bun.file(join(out, "report.json")).exists())
    throw new Error(
      "Use a new output directory to preserve the previous report",
    )
  const jobs = []
  const metadata = {
    engine: "openEMS",
    mode,
    planOnly,
    expectedJobs: sourceNumber === undefined ? sources.length : 1,
  }
  for (const [i, source] of sources.entries()) {
    if (sourceNumber !== undefined && i + 1 !== sourceNumber) continue
    if (mode === "local" && !source.region)
      throw new Error("Local jobs require region bounds")
    const dir = join(out, `source-${i + 1}`)
    await mkdir(dir)
    const spec = join(dir, "job.json")
    const job = {
      ...settings,
      ...source,
      region: mode === "full" ? null : mode === "auto" ? "auto" : source.region,
    }
    await Bun.write(spec, JSON.stringify(job, null, 2))
    const planner = Bun.spawn(
      [
        process.execPath,
        join(root, "scripts/plan-fields.ts"),
        board,
        spec,
        dir,
      ],
      { stderr: "inherit", stdout: "inherit" },
    )
    if (await planner.exited) throw new Error(`Planning failed for ${dir}`)
    let result = await Bun.file(join(dir, "plan.json")).json()
    if (!planOnly) {
      const log = join(dir, "solver.log")
      console.error(`Solving ${dir} (${result.stats.cells} cells). See ${log}`)
      const file = await open(log, "wx")
      try {
        const solver = Bun.spawn(
          [
            process.env.OPENEMS_PYTHON || "python3",
            join(root, "engine/run_sim.py"),
            dir,
          ],
          { stdout: file.fd, stderr: file.fd },
        )
        if (await solver.exited) throw new Error(`openEMS failed. See ${log}`)
      } finally {
        await file.close()
      }
      result = await summarize(dir)
      if (job.verifyConnectivity) {
        const audit = Bun.spawn(
          [
            process.execPath,
            join(root, "scripts/check-returns.ts"),
            board,
            dir,
          ],
          {
            stdout: "inherit",
            stderr: "inherit",
          },
        )
        const code = await audit.exited
        result.connectivity = await Bun.file(
          join(dir, "connectivity.json"),
        ).json()
        if (code && result.connectivity.passed)
          throw new Error("Connectivity audit failed")
      }
    }
    jobs.push({ dir, job, ...result })
    await Bun.write(
      join(out, "report.json"),
      JSON.stringify({ ...metadata, jobs }, null, 2),
    )
    if (!planOnly && job.verifyConnectivity && !result.connectivity?.passed)
      throw new Error(
        `Open or bridged terminal nets. Review ${dir}/connectivity.json`,
      )
    if (!planOnly && !result.reachedDecayTarget)
      throw new Error(
        `Solver did not reach the decay target. Partial results saved in ${dir}`,
      )
  }
  return { ...metadata, jobs }
}
