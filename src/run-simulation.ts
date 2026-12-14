import { asEmiError, failure, processFailure } from "./emi-error"
import { readStackup, checkMaterial } from "./stackup"
import { mkdir, open } from "node:fs/promises"
import { join, resolve } from "node:path"
import { isDeepStrictEqual } from "node:util"
import { summarize } from "./summarize"

// Keep stderr bounded for API callers. The complete solver log stays on disk.
const diagnosticTailBytes = 16 * 1024

export async function runSimulation(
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
    throw failure(
      "invalid_arguments",
      "Choose auto, local or full mode",
      "mode",
    )
  const data = await Bun.file(config)
    .json()
    .catch((error) => {
      throw asEmiError(error, "invalid_config", config)
    })
  const { sources, ...settings } = data ?? {}
  if (!Array.isArray(sources) || !sources.length)
    throw failure(
      "invalid_excitation",
      "Expected at least one source",
      "sources",
    )
  if (
    sourceNumber !== undefined &&
    (!Number.isSafeInteger(sourceNumber) ||
      sourceNumber < 1 ||
      sourceNumber > sources.length)
  )
    throw failure(
      "invalid_arguments",
      "Source number must be between 1 and " + sources.length,
      "sourceNumber",
    )
  const layers = readStackup(
    await Bun.file(board)
      .json()
      .catch((error) => {
        throw asEmiError(error, "invalid_board", board)
      }),
  )
  const root = process.env.OPENEMS_GUI
  const plans = []
  const out = resolve(output)
  if (await Bun.file(join(out, "report.json")).exists())
    throw failure(
      "output_error",
      "Use a new output directory to preserve the previous report",
    )
  const jobs = []
  const metadata = {
    engine: "openEMS",
    mode,
    planOnly,
    expectedJobs: sourceNumber === undefined ? sources.length : 1,
  }
  const selected = []
  for (const [i, source] of sources.entries()) {
    if (sourceNumber !== undefined && i + 1 !== sourceNumber) continue
    if (!source || typeof source !== "object" || Array.isArray(source))
      throw failure(
        "invalid_config",
        "Expected a source object",
        "sources[" + i + "]",
      )
    if (mode === "local" && !source.region)
      throw failure("invalid_job", "Local jobs require region bounds", "region")
    const job = {
      ...settings,
      ...source,
      region: mode === "full" ? null : mode === "auto" ? "auto" : source.region,
    }
    if (!job.model)
      throw failure(
        "missing_physical_property",
        "Supply model for source " + (i + 1),
        "model",
      )
    if (!job.components)
      throw failure(
        "invalid_component_model",
        "Supply components for source " + (i + 1),
        "components",
      )
    checkMaterial(layers, job.model)
    selected.push({ sourceNumber: i + 1, job })
  }
  if (!root)
    throw failure(
      "missing_environment",
      "Set OPENEMS_GUI to the openems-gui checkout",
      "OPENEMS_GUI",
    )
  await mkdir(out, { recursive: true })
  for (const { sourceNumber: selectedNumber, job } of selected) {
    const dir = join(out, `source-${selectedNumber}`)
    await mkdir(dir)
    const spec = join(dir, "job.json")
    await Bun.write(spec, JSON.stringify(job, null, 2))
    const planner = Bun.spawn(
      [
        process.execPath,
        join(root, "scripts/plan-fields.ts"),
        board,
        spec,
        dir,
        "--json-errors",
      ],
      { stderr: "pipe", stdout: "inherit" },
    )
    const diagnostics = await new Response(planner.stderr).text()
    const status = await planner.exited
    if (status)
      throw processFailure(
        "planner_failed",
        selectedNumber,
        status,
        diagnostics,
      )
    if (diagnostics) console.error(diagnostics)
    const plan = await Bun.file(join(dir, "plan.json"))
      .json()
      .catch((error) => {
        throw asEmiError(error, "planner_failed", dir)
      })
    if (
      !isDeepStrictEqual(plan?.model, job.model) ||
      !isDeepStrictEqual(plan.components, job.components)
    )
      throw failure(
        "planner_failed",
        "Planner did not confirm model and components. Check OPENEMS_GUI revision.",
      )
    plans.push({ dir, job, plan, root, sourceNumber: selectedNumber })
  }
  // Check every selected source before starting a potentially expensive solve.
  for (const { dir, job, plan, root, sourceNumber } of plans) {
    let result = plan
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
        const code = await solver.exited
        if (code)
          throw processFailure(
            "solver_failed",
            sourceNumber,
            code,
            await Bun.file(log).slice(-diagnosticTailBytes).text(),
          )
      } catch (error) {
        throw asEmiError(error, "solver_failed", log)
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
            stderr: "pipe",
          },
        )
        const diagnostics = await new Response(audit.stderr).text()
        const code = await audit.exited
        if (code && !(await Bun.file(join(dir, "connectivity.json")).exists()))
          throw processFailure(
            "connectivity_failed",
            sourceNumber,
            code,
            diagnostics,
          )
        result.connectivity = await Bun.file(join(dir, "connectivity.json"))
          .json()
          .catch((error) => {
            throw asEmiError(error, "connectivity_failed", dir)
          })
        if (code && result.connectivity.passed)
          throw processFailure(
            "connectivity_failed",
            sourceNumber,
            code,
            diagnostics,
          )
      }
    }
    jobs.push({ dir, job, ...result })
    await Bun.write(
      join(out, "report.json"),
      JSON.stringify({ ...metadata, jobs }, null, 2),
    )
    if (!planOnly && job.verifyConnectivity && !result.connectivity?.passed)
      throw failure(
        "connectivity_failed",
        `Open or bridged terminal nets. Review ${dir}/connectivity.json`,
      )
    if (!planOnly && !result.reachedDecayTarget)
      throw failure(
        "convergence_failed",
        `Solver did not reach the decay target. Partial results saved in ${dir}`,
      )
  }
  return { ...metadata, jobs }
}
