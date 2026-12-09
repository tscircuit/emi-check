import { SPEED_OF_LIGHT } from "../emission"
import { bounds, pourRings } from "../geometry"
import { nameOf, type ExplorationBoard } from "./board"
import type { powerChecks } from "./power"

export function cavityChecks(
  board: ExplorationBoard,
  caps: ReturnType<typeof powerChecks>["caps"],
) {
  const layers = board.options.layers.map((l) => l.layer)
  const skippedPours: string[] = []
  const rectangles = board.circuit.pcb_copper_pour.list().flatMap((p) => {
    const net = p.source_net_id && board.conn.fromSourceNet(p.source_net_id)
    if (!net || (!board.isPower(net) && !board.isGround(net))) return []
    const [outer, ...holes] = pourRings(p)
    const box = bounds(outer)
    const width = box.maxX - box.minX,
      height = box.maxY - box.minY
    // A bounding box is meaningful only for a filled axis-aligned rectangle. Ignore small via antipads.
    const area =
      Math.abs(
        outer.reduce((v, a, i) => {
          const b = outer[(i + 1) % outer.length]
          return (
            v +
            (a.x - box.minX) * (b.y - box.minY) -
            (b.x - box.minX) * (a.y - box.minY)
          )
        }, 0),
      ) / 2
    let holeBoxArea = 0
    const smallHoles = holes.every((r) => {
      const h = bounds(r),
        w = h.maxX - h.minX,
        l = h.maxY - h.minY
      holeBoxArea += w * l
      return Math.max(w, l) <= 2
    })
    if (
      !layers.includes(p.layer) ||
      !(width > 0 && height > 0) ||
      area < width * height * (1 - 1e-7) ||
      !smallHoles ||
      holeBoxArea > 0.01 * area
    ) {
      skippedPours.push(p.pcb_copper_pour_id)
      return []
    }
    return [{ net, box, layer: p.layer, id: p.pcb_copper_pour_id }]
  })
  const matches = []
  for (const p of rectangles.filter((r) => board.isPower(r.net))) {
    for (const g of rectangles.filter((r) => board.isGround(r.net))) {
      if (Math.abs(layers.indexOf(p.layer) - layers.indexOf(g.layer)) !== 1)
        continue
      const x = Math.max(p.box.minX, g.box.minX),
        y = Math.max(p.box.minY, g.box.minY)
      const a = Math.min(p.box.maxX, g.box.maxX) - x,
        b = Math.min(p.box.maxY, g.box.maxY) - y
      if (a <= 0 || b <= 0) continue
      const decaps = new Set(
        caps
          .filter(
            (c) =>
              c.rail === p.net &&
              c.ground === g.net &&
              c.powerPad.x >= x &&
              c.powerPad.x <= x + a &&
              c.powerPad.y >= y &&
              c.powerPad.y <= y + b,
          )
          .map((c) => c.id),
      )
      const decapsPerCm2 = (100 * decaps.size) / (a * b)
      const scale = (1000 * SPEED_OF_LIGHT) / (2 * Math.sqrt(board.options.er))
      for (const { net, lines } of board.clocks) {
        if (!lines.length) continue
        const maxHz = lines.at(-1)!.frequencyHz / 0.95
        for (
          let m = 0;
          m <= Math.min(8, Math.floor((maxHz * a) / scale));
          m++
        ) {
          for (
            let n = 0;
            n <= Math.min(8, Math.floor((maxHz * b) / scale));
            n++
          ) {
            if (!m && !n) continue
            const modeHz = scale * Math.hypot(m / a, n / b)
            for (const { frequencyHz } of lines) {
              if (Math.abs(frequencyHz - modeHz) > modeHz * 0.05) continue
              matches.push({
                powerPour: p.id,
                groundPour: g.id,
                rail: nameOf(p.net),
                widthMm: a,
                heightMm: b,
                clock: nameOf(net),
                harmonicHz: frequencyHz,
                m,
                n,
                modeHz,
                decapCount: decaps.size,
                decapsPerCm2,
                sparseDecoupling: decapsPerCm2 < 1,
              })
            }
          }
        }
      }
    }
  }
  return { cavityMatches: matches, skippedPours }
}
