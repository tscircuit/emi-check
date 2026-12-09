import { distance } from "@tscircuit/math-utils"
import type { Point } from "circuit-json"
import { tolerance } from "./return-coverage"

export function transverseWidth({
  outline,
  start,
  end,
  heightMm,
}: { outline: Point[]; start: Point; end: Point; heightMm: number }) {
  const chord = distance(start, end)
  if (!outline.length || chord <= tolerance) return Math.max(heightMm, chord)
  const across = outline.map(
    (p) =>
      ((end.x - start.x) * (p.y - start.y) -
        (end.y - start.y) * (p.x - start.x)) /
      chord,
  )
  return Math.max(heightMm, chord, Math.max(...across) - Math.min(...across))
}
