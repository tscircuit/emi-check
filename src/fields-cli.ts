import { parseArgs } from "node:util"
import { simulateEmi } from "./openems"

const { positionals, values } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: {
    source: { type: "string" },
    mode: { type: "string", default: "local" },
    "plan-only": { type: "boolean" },
  },
})
if (positionals.length !== 3)
  throw new Error(
    "Usage: bun src/fields-cli.ts board.json config.json output-dir [--mode auto|local|full] [--source 1] [--plan-only]",
  )
const [board, config, output] = positionals
await simulateEmi(board, config, values.mode, output, {
  planOnly: values["plan-only"],
  sourceNumber: values.source === undefined ? undefined : Number(values.source),
})
console.log(`Saved ${output}/report.json`)
