import { parseArgs } from "node:util"
import type { CircuitJson } from "circuit-json"
import { analyze, renderSvg, type EmiConfig } from "./index"

const usage =
  "Usage: bun run src/cli.ts <circuit.json> [--config cfg.json] [--out report.json] [--svg out.svg]"

try {
  const { positionals, values } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: {
      config: { type: "string" },
      out: { type: "string" },
      svg: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  })
  if (values.help) {
    console.log(usage)
  } else {
    if (positionals.length !== 1) throw new Error(usage)
    const circuit: CircuitJson = await Bun.file(positionals[0]).json()
    const config: EmiConfig = values.config
      ? await Bun.file(values.config).json()
      : {}
    const report = analyze(circuit, config)
    const json = JSON.stringify(report, null, 2) + "\n"
    if (values.out) await Bun.write(values.out, json)
    else process.stdout.write(json)
    if (values.svg) await Bun.write(values.svg, renderSvg(circuit, report))
  }
} catch (error) {
  console.error(
    "emi-check: " + (error instanceof Error ? error.message : String(error)),
  )
  process.exitCode = 1
}
