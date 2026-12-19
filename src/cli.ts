import { reportError } from "./emi-error"
import { parseArgs } from "node:util"
import { simulateEmi } from "./openems"

const usage =
  "Usage: bun src/cli.ts board.json --config config.json --out output-dir [--mode full|auto|local] [--source 1] [--plan-only]"

try {
  const { positionals, values } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: {
      config: { type: "string" },
      out: { type: "string" },
      source: { type: "string" },
      mode: { type: "string", default: "full" },
      "plan-only": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  })
  if (values.help) console.log(usage)
  else {
    const [board, config = values.config, output = values.out] = positionals
    if (
      !board ||
      !config ||
      !output ||
      (positionals.length !== 1 &&
        (positionals.length !== 3 || values.config || values.out))
    )
      throw new Error(usage)
    const report = await simulateEmi(board, config, values.mode, output, {
      planOnly: values["plan-only"],
      sourceNumber:
        values.source === undefined
          ? undefined
          : values.source.trim() === ""
            ? Number.NaN
            : Number(values.source),
    })
    for (const job of report.jobs) {
      const source = job.job.pads.join(" → ")
      console.log(
        report.planOnly
          ? `${source}: ${job.stats.cells} planned cells`
          : `${source}: ${job.iterations} steps, ${job.finalDecayDb} dB final decay, ${job.seconds.toFixed(1)} s`,
      )
      for (const warning of [...job.warnings, ...(job.solverWarnings ?? [])])
        console.warn(warning)
      if (job.selection?.possibleCutNets.length)
        console.warn(
          "Possible copper cuts:",
          job.selection.possibleCutNets.join(", "),
        )
    }
    console.log(
      `Saved ${values["plan-only"] ? "mesh plan" : "openEMS results"} in ${output}/report.json`,
    )
  }
} catch (error) {
  reportError(error)
}
