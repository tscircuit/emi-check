import { distance, pointToSegmentClosestPoint } from "@tscircuit/math-utils"
import type { Point } from "circuit-json"
import type { Copper } from "./copper"
import { between, bounds, distanceToCopper, intersects } from "./geometry"

export const tolerance = 1e-8 // mm for point comparisons, fraction for interval endpoints
type Range = [number, number]

function* edges(rings: Point[][]): Generator<[Point, Point]> {
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++)
      yield [ring[i], ring[(i + 1) % ring.length]]
  }
}

function crossings([a, b]: [Point, Point], [c, d]: [Point, Point]): number[] {
  const dx = b.x - a.x,
    dy = b.y - a.y
  const ex = d.x - c.x,
    ey = d.y - c.y
  const cx = c.x - a.x,
    cy = c.y - a.y
  const cross = dx * ey - dy * ex
  const length = Math.hypot(dx, dy)
  if (Math.abs(cross) > tolerance * length) {
    const t = (cx * ey - cy * ex) / cross
    const u = (cx * dy - cy * dx) / cross
    return t >= -tolerance &&
      t <= 1 + tolerance &&
      u >= -tolerance &&
      u <= 1 + tolerance
      ? [Math.max(0, Math.min(1, t))]
      : []
  }
  if (!length || Math.abs(cx * dy - cy * dx) > tolerance * length) return []
  const [t, u] = [c, d].map(
    (p) => ((p.x - a.x) * dx + (p.y - a.y) * dy) / length ** 2,
  )
  const start = Math.max(0, Math.min(t, u)),
    end = Math.min(1, Math.max(t, u))
  return start < end ? [start, end] : start === end ? [start] : []
}

export function coverage(
  { a, b }: { a: Point; b: Point },
  shapes: Copper[],
): Range[] {
  const ranges: Range[] = []
  const box = bounds([a, b])
  for (const { box: shapeBox, rings } of shapes) {
    if (!intersects({ a: box, b: shapeBox, margin: tolerance })) continue
    const cuts = [0, 1]
    for (const [c, d] of edges(rings)) cuts.push(...crossings([a, b], [c, d]))
    cuts.sort((x, y) => x - y)
    for (let i = 1; i < cuts.length; i++) {
      const start = cuts[i - 1],
        end = cuts[i]
      if (
        end - start <= tolerance ||
        distanceToCopper(
          between({ a, b, fraction: (start + end) / 2 }),
          rings,
        ) > tolerance
      )
        continue
      ranges.push([start, end])
    }
  }
  return ranges
    .sort(([a], [b]) => a - b)
    .reduce<Range[]>((merged, range) => {
      const previous = merged.at(-1)
      if (previous && range[0] <= previous[1] + tolerance)
        previous[1] = Math.max(previous[1], range[1])
      else merged.push(range)
      return merged
    }, [])
}

export function copperAnchors(
  { point, limit }: { point: Point; limit: number },
  shapes: Copper[],
): Point[] {
  const candidates: Point[] = []
  const pointBox = bounds([point])
  for (const { box, rings } of shapes) {
    if (!intersects({ a: box, b: pointBox, margin: limit })) continue
    if (distanceToCopper(point, rings) <= tolerance) return [point]
    let nearest: Point | undefined
    let nearestDistance = limit
    for (const [a, b] of edges(rings)) {
      const candidate = pointToSegmentClosestPoint(point, a, b)
      const offset = distance(candidate, point)
      if (offset <= nearestDistance) {
        nearest = candidate
        nearestDistance = offset
      }
    }
    if (nearest) candidates.push(nearest)
  }
  return candidates
}

// The boundary of a copper union can turn at either a polygon vertex or an edge intersection.
export function visibilityVertices(
  shapes: Copper[],
  add: (point: Point) => void,
) {
  for (const [i, shape] of shapes.entries()) {
    // A shortest in-copper path can turn only at an inward corner or a shape junction.
    for (const [ringIndex, ring] of shape.rings.entries()) {
      const winding = Math.sign(signedArea(ring)) * (ringIndex ? -1 : 1)
      for (const [j, p] of ring.entries()) {
        const a = ring.at(j - 1)!
        const b = ring[(j + 1) % ring.length]
        const turn = (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)
        if (turn * winding < 0) add(p)
      }
    }
    for (let j = i + 1; j < shapes.length; j++) {
      const other = shapes[j]
      if (!intersects({ a: shape.box, b: other.box, margin: tolerance }))
        continue
      for (const [a, b] of edges(shape.rings)) {
        for (const [c, d] of edges(other.rings)) {
          for (const t of crossings([a, b], [c, d]))
            add(between({ a, b, fraction: t }))
        }
      }
    }
  }
}

export function signedArea(polygon: Point[]) {
  const origin = polygon[0]
  return (
    polygon.slice(1).reduce((area, b, i) => {
      const a = polygon[i]
      return (
        area +
        (a.x - origin.x) * (b.y - origin.y) -
        (a.y - origin.y) * (b.x - origin.x)
      )
    }, 0) / 2
  )
}
