import { asEmiError, failure, reportError } from "./emi-error"
import { join } from "node:path"
import { isDeepStrictEqual } from "node:util"
import { type Field, summarize } from "./openems"

function bracket(axis: number[], value: number) {
  const hi = axis.findIndex((v, i) => i > 0 && v >= value)
  if (hi < 1 || value < axis[0])
    throw failure("invalid_comparison", "Probe outside field volume")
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

type Load = {
  name: string
  kind: string
  value: number
  direction: string
  start: number[]
  stop: number[]
}

type Span = {
  lo: number
  hi: number
  cell?: { prev: number; at: number; next: number }
}

// Invert the planner's XY snapping. Each end of a gap moves out to the
// next line. Both runs use the same edge offset, so it cancels when
// comparing spans. The shared transverse coordinate uses the nearest line.
function originalSpan(lines: number[], at: number, other: number): Span {
  const i = lines.indexOf(at)
  if (i < 0)
    throw failure("invalid_results", "Snapped load terminal is off the mesh")
  const prev = lines[i - 1] ?? -Infinity
  const next = lines[i + 1] ?? Infinity
  if (at < other) return { lo: at, hi: next }
  if (at > other) return { lo: prev, hi: at }
  return {
    lo: (prev + at) / 2,
    hi: (at + next) / 2,
    cell: { prev, at, next },
  }
}

function overlap(a: Span, b: Span) {
  const [left, right] = a.lo <= b.lo ? [a, b] : [b, a]
  if (left.hi > right.lo) return true
  const l = left.cell
  const r = right.cell
  // At a midpoint the same two lines always break a tie the same way.
  // With different spacings, rounded distances can favor opposite sides.
  if (!l || !r || (l.next === r.at && r.prev === l.at)) return false
  const scale = Math.max(1, Math.abs(l.at), Math.abs(r.at))
  return right.lo - left.hi <= 4 * Number.EPSILON * scale
}

async function read(dir: string) {
  const summary = await summarize(dir)
  if (!summary.reachedDecayTarget)
    throw failure("convergence_failed", "Unfinished solver run")
  const json = (name: string) => Bun.file(join(dir, name + ".json")).json()
  const { mesh, threads, dumps, lumped, max_timesteps, ...physics } =
    await json("sim")
  const { meshRes, pads, snapPassives, uniformXY, verifyConnectivity } =
    await json("job")
  const audit = Bun.file(join(dir, "connectivity.json"))
  if (
    (verifyConnectivity || (await audit.exists())) &&
    !(await audit.json()).passed
  )
    throw failure("connectivity_failed", "Open or bridged terminal nets")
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
  const spans: Span[] = []
  const components = lumped.map(
    ({ name, kind, value, direction, start, stop }: Load) => {
      const part = { name, kind, value, direction }
      if (!snapPassives && !uniformXY) return { ...part, start, stop }
      for (const [p, q] of [
        [start, stop],
        [stop, start],
      ]) {
        spans.push(
          originalSpan(mesh.x, p[0], q[0]),
          originalSpan(mesh.y, p[1], q[1]),
        )
      }
      return { ...part, startZ: start[2], stopZ: stop[2] }
    },
  )
  return {
    summary,
    meshRes,
    volumes,
    spans,
    model: {
      physics,
      pads,
      snapPassives,
      components,
      frequencies: dumps.map((d: { freqs: number[] }) => d.freqs),
    },
  }
}

type Criteria = {
  heightMm: number
  side: number
  tolerance: { impedance: number; field: number }
}

export async function compareMeshes(
  coarseDir: string,
  fineDir: string,
  criteria: Criteria,
) {
  const { heightMm, side, tolerance } = criteria ?? {}
  if (
    !Number.isFinite(heightMm) ||
    heightMm < 0 ||
    !Number.isSafeInteger(side) ||
    side < 2 ||
    ![tolerance?.impedance, tolerance?.field].every(
      (v) => Number.isFinite(v) && v >= 0,
    )
  )
    throw failure(
      "invalid_comparison",
      "Supply heightMm, side >= 2 and non-negative impedance and field tolerances",
    )
  const [a, b] = await Promise.all([read(coarseDir), read(fineDir)]).catch(
    (error) => {
      throw asEmiError(error, "invalid_results")
    },
  )
  if (
    !isDeepStrictEqual(a.model, b.model) ||
    a.spans.some((span, i) => !overlap(span, b.spans[i]))
  )
    throw failure(
      "invalid_comparison",
      "Board geometry, source, loads or sweep changed",
    )
  if (!(a.meshRes > b.meshRes && a.summary.stats.cells < b.summary.stats.cells))
    throw failure("invalid_comparison", "Expected a finer mesh")
  const { start, stop } = b.model.physics.substrate
  const ports: {
    frequencyHz: number
    impedanceOhm: { re: number; im: number }
  }[] = b.summary.portSamples
  const samples = ports.map((port, i) => {
    const prev = a.summary.portSamples[i]
    if (prev.frequencyHz !== port.frequencyHz)
      throw failure("invalid_comparison", "Port frequencies changed")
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
      throw failure("invalid_comparison", "Undefined relative error")
    return {
      fieldHz: b.volumes[0].field.frames[i].f,
      portHz: port.frequencyHz,
      impedanceError,
      eError: errors[0],
      hError: errors[1],
    }
  })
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
  try {
    const dirs = Bun.argv.slice(2)
    if (dirs.length !== 3)
      throw failure(
        "invalid_comparison",
        "Specify coarse and fine source directories and criteria JSON",
      )
    const result = await compareMeshes(
      dirs[0],
      dirs[1],
      await Bun.file(dirs[2]).json(),
    )
    console.log(JSON.stringify(result, null, 2))
    if (!result.withinTolerance)
      throw failure("convergence_failed", "Mesh comparison exceeded tolerance")
  } catch (error) {
    reportError(error)
  }
}
