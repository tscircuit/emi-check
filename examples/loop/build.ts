import { join } from "node:path"
import { compareMeshes, probe } from "../../src/convergence"
import { summarize, type Field } from "../../src/openems"
import criteria from "../comparison.json"
const [coarse, fine] = Bun.argv.slice(2)
if (!fine) throw Error("Supply coarse and fine source directories")
const comparison = await compareMeshes(coarse, fine, criteria)
const { portSamples } = await summarize(fine)
const json = (file: string) => Bun.file(join(fine, file + ".json")).json()
const { substrate, mesh: fineMesh } = await json("sim")
const { fields, freq, s } = await json("results")
const coarseMesh = (await Bun.file(join(coarse, "sim.json")).json()).mesh
const [x0, y0] = substrate.start,
  [x1, y1] = substrate.stop
const lines = (m: { x: number[]; y: number[] }) => ({
  x: m.x.filter((v) => v >= x0 && v <= x1),
  y: m.y.filter((v) => v >= y0 && v <= y1),
})
const round = (v: number) => Math.round(v * 1e5) / 1e5
const sweep = freq.flatMap((f: number, i: number) =>
  f <= 1.5e9 ? [[f, round(s["1_1"].re[i]), round(s["1_1"].im[i])]] : [],
)
const h: Field = fields[1].find((f: Field) => f.quantity === "H")
const data = new Int16Array(await Bun.file(join(fine, h.file)).arrayBuffer())
const board = await Bun.file("loop.circuit.json").json()
const geometry = board.filter((x: { type: string }) =>
  ["pcb_board", "pcb_smtpad", "pcb_trace"].includes(x.type),
)
const map = h.frames.map((frame, i) => {
  const points = []
  for (let y = -8; y <= 8; y++)
    for (let x = -17; x <= 17; x++) {
      const v = probe(h, data, i, [x, y, substrate.stop[2] + criteria.heightMm])
      points.push([x, y, Math.hypot(v[4], v[5])])
    }
  return points
})
const build = await Bun.build({
  entrypoints: ["./viewer.js"],
  target: "browser",
  minify: true,
  define: {
    LAB_DATA: JSON.stringify({
      geometry,
      comparison,
      portSamples,
      map,
      sweep,
      mesh: [lines(coarseMesh), lines(fineMesh)],
    }),
  },
})
if (!build.success) throw new AggregateError(build.logs)
const license = await Promise.all(
  ["LICENSE", "examples/fonts/LICENSE"].map((name) =>
    Bun.file(join(import.meta.dir, "../../node_modules/three", name)).text(),
  ),
)
await Bun.write(
  "lab.html",
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Loop lab</title><style>body{margin:0}canvas{display:block;width:100%;touch-action:none;outline:none}</style><body><!--${license.join("\n")}--><script>${(await build.outputs[0].text()).replaceAll("</script", "<\\/script")}</script></body></html>`,
)
