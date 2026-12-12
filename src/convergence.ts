import { join } from "node:path"
import { isDeepStrictEqual } from "node:util"
import { type Field, summarize } from "./openems"

function bracket(axis: number[], value: number) {
  const hi = axis.findIndex((v, i) => i > 0 && v >= value)
  if (hi < 1 || value < axis[0]) throw new Error("Probe outside field volume")
  const t = (value - axis[hi - 1]) / (axis[hi] - axis[hi - 1])
  return [
    [hi - 1, 1 - t],
    [hi, t],
  ]
}

// Sample each complex component before taking magnitudes. E and H have
// different physical coordinates even on the same Yee grid.
export function probe(
  field: Field,
  data: Int16Array,
  frame: number,
  position: number[],
) {
  const { x, y, z, scale } = field
  const n = x.length * y.length * z.length
  const result = Array(6).fill(0)
  for (const [k, w] of bracket(z, position[2]))
    for (const [j, v] of bracket(y, position[1]))
      for (const [i, u] of bracket(x, position[0])) {
        const offset = (k * y.length + j) * x.length + i
        for (let c = 0; c < 6; c++)
          result[c] += u * v * w * scale * data[(frame * 6 + c) * n + offset]
      }
  return result
}

async function read(dir: string) {
  const summary = await summarize(dir)
  if (!summary.reachedDecayTarget) throw new Error("Unfinished solver run")
  const json = (name: string) => Bun.file(join(dir, name + ".json")).json()
  const { mesh, threads, dumps, lumped, max_timesteps, ...physics } =
    await json("sim")
  const { meshRes, pads, snapPassives, verifyConnectivity } = await json("job")
  const audit = Bun.file(join(dir, "connectivity.json"))
  if (
    (verifyConnectivity || (await audit.exists())) &&
    !(await audit.json()).passed
  )
    throw new Error("Open or bridged terminal nets")
  const { fields } = await json("results")
  const volumes = await Promise.all(
    ["E", "H"].map(async (q) => {
      const field: Field = fields[1].find((f: Field) => f.quantity === q)
      return {
        field,
        data: new Int16Array(
          await Bun.file(join(dir, field.file)).arrayBuffer(),
        ),
      }
    }),
  )
  const components = lumped.map(
    ({ name, kind, value, direction }: Record<string, unknown>) => ({
      name,
      kind,
      value,
      direction,
    }),
  )
  return {
    summary,
    meshRes,
    volumes,
    model: {
      physics,
      pads,
      snapPassives,
      components,
      frequencies: dumps.map((d: { freqs: number[] }) => d.freqs),
    },
  }
}

export async function compareMeshes(coarseDir: string, fineDir: string) {
  const [a, b] = await Promise.all([read(coarseDir), read(fineDir)])
  if (!isDeepStrictEqual(a.model, b.model))
    throw new Error("Board geometry, source, loads or sweep changed")
  if (!(a.meshRes > b.meshRes && a.summary.stats.cells < b.summary.stats.cells))
    throw new Error("Expected a finer mesh")
  const { start, stop } = b.model.physics.substrate
  const heightMm = 2
  const side = 21
  const ports: {
    frequencyHz: number
    impedanceOhm: { re: number; im: number }
  }[] = b.summary.portSamples
  const samples = ports.map((port, i) => {
    const prev = a.summary.portSamples[i]
    if (prev.frequencyHz !== port.frequencyHz)
      throw new Error("Port frequencies changed")
    const { re, im } = port.impedanceOhm
    const impedanceError =
      Math.hypot(re - prev.impedanceOhm.re, im - prev.impedanceOhm.im) /
      Math.hypot(re, im)
    const errors = b.volumes.map(({ field, data }, index) => {
      const coarse = a.volumes[index]
      let diff = 0,
        power = 0
      for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++) {
          const position = [
            start[0] + ((stop[0] - start[0]) * x) / (side - 1),
            start[1] + ((stop[1] - start[1]) * y) / (side - 1),
            stop[2] + heightMm,
          ]
          const fine = probe(field, data, i, position)
          const old = probe(coarse.field, coarse.data, i, position)
          for (let c = 0; c < 6; c++) {
            diff += (fine[c] - old[c]) ** 2
            power += fine[c] ** 2
          }
        }
      return Math.sqrt(diff / power)
    })
    if (![impedanceError, ...errors].every(Number.isFinite))
      throw new Error("Undefined relative error")
    return {
      fieldHz: b.volumes[0].field.frames[i].f,
      portHz: port.frequencyHz,
      impedanceError,
      eError: errors[0],
      hError: errors[1],
    }
  })
  const tolerance = { impedance: 0.05, field: 0.1 }
  const withinTolerance = samples.every(
    ({ impedanceError, eError, hError }) =>
      impedanceError <= tolerance.impedance &&
      Math.max(eError, hError) <= tolerance.field,
  )
  return {
    pads: b.model.pads,
    meshesMm: [a.meshRes, b.meshRes],
    heightMm,
    side,
    tolerance,
    samples,
    withinTolerance,
    maxS11: [a.summary.maxS11, b.summary.maxS11],
  }
}

if (import.meta.main) {
  const dirs = Bun.argv.slice(2)
  if (dirs.length !== 2)
    throw new Error("Specify coarse and fine source directories")
  const result = await compareMeshes(dirs[0], dirs[1])
  console.log(JSON.stringify(result, null, 2))
  if (!result.withinTolerance) process.exitCode = 1
}
