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
    await simulateEmi(board, config, values.mode, output, {
      planOnly: values["plan-only"],
      sourceNumber:
        values.source === undefined ? undefined : Number(values.source),
    })
    console.log(
      `Saved ${values["plan-only"] ? "mesh plan" : "openEMS results"} in ${output}/report.json`,
    )
  }
} catch (error) {
  console.error("emi-check:", error instanceof Error ? error.message : error)
  process.exitCode = 1
}
