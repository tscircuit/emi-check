import { parseArgs } from "node:util"
import { simulateEmi } from "./openems"

const { positionals, values } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: {
    mode: { type: "string", default: "local" },
    "plan-only": { type: "boolean" },
  },
})
if (positionals.length !== 3)
  throw new Error(
    "Usage: bun src/fields-cli.ts board.json config.json output-dir [--mode local|full] [--plan-only]",
  )
const [board, config, output] = positionals
await simulateEmi(board, config, values.mode, output, values["plan-only"])
console.log(`Saved ${output}/report.json`)
