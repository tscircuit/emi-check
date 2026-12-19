import { failure } from "./emi-error"
import { join } from "node:path"
import { type Field, fieldPeaks } from "./field-peaks"

export async function readSummary(dir: string) {
  const log = await Bun.file(join(dir, "solver.log")).text()
  // openEMS can exit zero and print "end-criteria ... reached" on NaN.
  if (/^(?:.*Energy:|RunFDTD:).*?(?:nan|inf(?:inity)?)(?:dB|\b)/im.test(log))
    throw failure(
      "invalid_results",
      `Non-finite openEMS energy in ${dir}. Discard these fields and review the mesh and component models.`,
    )
  const results = await Bun.file(join(dir, "results.json")).json()
  const sim = await Bun.file(join(dir, "sim.json")).json()
  const fields: Field[] = results?.fields?.["1"] ?? []
  const peaks = await Promise.all(
    ["E", "H"].map(async (quantity) => {
      const field = fields.find((f) => f.quantity === quantity)
      if (!field)
        throw failure("invalid_results", `Missing ${quantity} volume in ${dir}`)
      const requested: number[] = sim?.dumps?.find(
        (d: Field) => d.quantity === quantity,
      )?.freqs
      if (
        !requested?.length ||
        field.frames.length !== requested.length ||
        requested.some((f, i) => field.frames[i].f !== f)
      )
        throw failure(
          "invalid_results",
          `Unexpected ${quantity} field frequencies in ${dir}`,
        )
      const bytes = await Bun.file(join(dir, field.file)).arrayBuffer()
      if (bytes.byteLength % Int16Array.BYTES_PER_ELEMENT !== 0)
        throw failure(
          "invalid_results",
          `Invalid frequency-domain field volume in ${dir}`,
        )
      return { quantity, samples: fieldPeaks(field, new Int16Array(bytes)) }
    }),
  )
  const timing =
    /Time for (\d+) iterations with (\d+(?:\.\d+)?(?:[eE][+-]?\d+)?) cells/.exec(
      log,
    )
  const decay =
    /end-criteria of [+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?dB reached after \d+ timesteps \(([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)dB\)/.exec(
      log,
    )
  const freq: unknown = results?.freq
  const reflection = results?.s?.["1_1"]
  const impedance = results?.zin?.["1"]
  if (
    !Array.isArray(freq) ||
    !freq.length ||
    !freq.every(
      (f): f is number => typeof f === "number" && Number.isFinite(f),
    ) ||
    ![reflection?.re, reflection?.im, impedance?.re, impedance?.im].every(
      (a) =>
        Array.isArray(a) &&
        a.length === freq.length &&
        a.every((v) => typeof v === "number" && Number.isFinite(v)),
    )
  )
    throw failure("invalid_results", `Invalid openEMS port sweep in ${dir}`)
  const maxS11 = freq.reduce(
    (max, _, i) =>
      Math.max(max, Math.hypot(reflection.re[i], reflection.im[i])),
    0,
  )
  const portSamples = peaks[0].samples.map(({ frequencyHz }) => {
    const i = freq.indexOf(frequencyHz)
    if (i < 0)
      throw failure(
        "invalid_results",
        "Missing exact port sample at " + frequencyHz + " Hz",
      )
    return {
      frequencyHz: freq[i],
      impedanceOhm: { re: impedance.re[i], im: impedance.im[i] },
      s11Magnitude: Math.hypot(reflection.re[i], reflection.im[i]),
    }
  })
  const hitStepLimit = /timesteps was reached before/i.test(log)
  const parsedDecay = decay ? Number(decay[1]) : null
  const finalDecayDb =
    parsedDecay !== null && Number.isFinite(parsedDecay) ? parsedDecay : null
  const reachedDecayTarget =
    !hitStepLimit &&
    finalDecayDb !== null &&
    typeof sim?.end_criteria_db === "number" &&
    Number.isFinite(sim.end_criteria_db) &&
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
