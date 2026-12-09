import { distance } from "@tscircuit/math-utils"
import type { Point } from "circuit-json"
import type { Segment } from "../geometry"

const epsilon = 1e-7
const vector = (a: Point, b: Point) => ({ x: b.x - a.x, y: b.y - a.y })
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x
export const length = (s: Segment) => distance(s.a, s.b)

export function straightRuns(segments: Segment[]) {
  const runs: Segment[] = []
  for (const s of segments) {
    const last = runs.at(-1)
    if (
      last &&
      last.layer === s.layer &&
      last.width === s.width &&
      distance(last.b, s.a) < epsilon
    ) {
      const u = vector(last.a, last.b),
        v = vector(s.a, s.b)
      if (
        Math.abs(cross(u, v)) < epsilon * length(last) * length(s) &&
        dot(u, v) > 0
      ) {
        last.b = s.b
        continue
      }
    }
    runs.push({ ...s })
  }
  return runs
}

/** Projection in mm along a; handles either trace direction and partial overlaps. */
export function overlap(a: Segment, b: Segment) {
  if (a.layer !== b.layer) return
  const u = vector(a.a, a.b),
    l = length(a)
  const p = vector(a.a, b.a),
    q = vector(a.a, b.b)
  const offset = cross(u, p) / l
  if (Math.abs(cross(u, q) / l - offset) > epsilon) return
  const x = dot(u, p) / l,
    y = dot(u, q) / l
  const start = Math.max(0, Math.min(x, y)),
    end = Math.min(l, Math.max(x, y))
  if (end <= start + epsilon) return
  const centerMm = Math.abs(offset)
  return {
    start,
    end,
    centerMm,
    gapMm: centerMm - (a.width + b.width) / 2,
    offsetX: (-u.y * offset) / l,
    offsetY: (u.x * offset) / l,
  }
}

/** Longest continuous length beyond the specified copper gap, including turns. */
export function longestUncoupled({
  route,
  partner,
  gapMm,
}: { route: Segment[]; partner: Segment[]; gapMm: number }) {
  let position = 0
  const spans = []
  for (const a of route) {
    for (const b of partner) {
      const p = overlap(a, b)
      if (p && p.gapMm >= -epsilon && p.gapMm <= gapMm + epsilon)
        spans.push([position + p.start, position + p.end])
    }
    position += length(a)
  }
  let end = 0,
    longest = 0
  for (const [start, stop] of spans.sort((a, b) => a[0] - b[0])) {
    longest = Math.max(longest, start - end)
    end = Math.max(end, stop)
  }
  return Math.max(longest, position - end)
}
