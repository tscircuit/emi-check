import type {
  LayerRef,
  PcbBoard,
  PcbCopperPour,
  PcbTrace,
  PcbTraceRoutePoint,
  PcbVia,
  Point,
} from "circuit-json"

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const between = ({
  a,
  b,
  fraction,
}: { a: Point; b: Point; fraction: number }): Point => ({
  x: a.x + (b.x - a.x) * fraction,
  y: a.y + (b.y - a.y) * fraction,
})

export interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export function bounds(points: Point[]): Box {
  const box = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  }
  for (const p of points) {
    box.minX = Math.min(box.minX, p.x)
    box.minY = Math.min(box.minY, p.y)
    box.maxX = Math.max(box.maxX, p.x)
    box.maxY = Math.max(box.maxY, p.y)
  }
  return box
}

export function intersects({
  a,
  b,
  margin,
}: { a: Box; b: Box; margin: number }) {
  return (
    a.minX <= b.maxX + margin &&
    a.maxX >= b.minX - margin &&
    a.minY <= b.maxY + margin &&
    a.maxY >= b.minY - margin
  )
}

export function rectangle({
  center,
  width,
  height,
  ccwRotationDegrees = 0,
}: {
  center: Point
  width: number
  height: number
  ccwRotationDegrees?: number
}): Point[] {
  const radians = (ccwRotationDegrees * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([x, y]) => ({
    x: center.x + ((x * width) / 2) * cos - ((y * height) / 2) * sin,
    y: center.y + ((x * width) / 2) * sin + ((y * height) / 2) * cos,
  }))
}

export function boardOutline(board?: PcbBoard): Point[] {
  if (board?.outline && board.outline.length >= 3)
    return board.outline.map(({ x, y }) => ({ x, y }))
  return board?.width && board?.height
    ? rectangle({
        center: board.center ?? { x: 0, y: 0 },
        width: board.width,
        height: board.height,
      })
    : []
}

export function inside(p: Point, ring: Point[]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const { x, y } = ring[i]
    const previous = ring[j]
    if (
      y > p.y !== previous.y > p.y &&
      p.x < ((previous.x - x) * (p.y - y)) / (previous.y - y) + x
    ) {
      inside = !inside
    }
  }
  return inside
}

export function nearestOnSegment(
  p: Point,
  { a, b }: { a: Point; b: Point },
): Point {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSquared = dx * dx + dy * dy
  if (!lengthSquared) return a
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared
  return between({ a, b, fraction: Math.max(0, Math.min(1, t)) })
}

export function boundaryDistance(p: Point, ring: Point[]) {
  let nearest = Infinity
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    nearest = Math.min(
      nearest,
      distance(p, nearestOnSegment(p, { a: ring[j], b: ring[i] })),
    )
  }
  return nearest
}

// Circuit JSON bulge is tan(sweep/4), attached to the arc's starting vertex.
function flattenRing(vertices: (Point & { bulge?: number })[]): Point[] {
  return vertices.flatMap(({ x, y, bulge }, index) => {
    const a = { x, y }
    const b = vertices[(index + 1) % vertices.length]
    const chord = distance(a, b)
    if (!bulge || !chord || Math.abs(bulge) < 1e-8) return [a]
    const sweep = 4 * Math.atan(bulge)
    const offset = (chord * (1 / bulge - bulge)) / 4
    const mid = between({ a, b, fraction: 0.5 })
    const cx = mid.x - ((b.y - a.y) / chord) * offset
    const cy = mid.y + ((b.x - a.x) / chord) * offset
    const radius = Math.hypot(x - cx, y - cy)
    const start = Math.atan2(y - cy, x - cx)
    const step = Math.min(
      Math.PI / 12,
      2 * Math.acos(Math.max(-1, 1 - 0.02 / radius)),
    )
    const pieces = Math.min(2048, Math.ceil(Math.abs(sweep) / step))
    return [
      a,
      ...Array.from({ length: pieces - 1 }, (_, i) => {
        const angle = start + (sweep * (i + 1)) / pieces
        return {
          x: cx + radius * Math.cos(angle),
          y: cy + radius * Math.sin(angle),
        }
      }),
    ]
  })
}

export function pourRings(pour: PcbCopperPour): Point[][] {
  if (pour.shape === "rect")
    return [
      rectangle({
        center: pour.center,
        width: pour.width,
        height: pour.height,
        ccwRotationDegrees: pour.rotation,
      }),
    ]
  if (pour.shape === "polygon")
    return [pour.points.map(({ x, y }) => ({ x, y }))]
  const { outer_ring, inner_rings = [] } = pour.brep_shape
  return [outer_ring, ...inner_rings].map(({ vertices }) =>
    flattenRing(vertices),
  )
}

export function distanceToCopper(p: Point, rings: Point[][]) {
  const [outer, ...holes] = rings
  if (!inside(p, outer)) return boundaryDistance(p, outer)
  const hole = holes.find((ring) => inside(p, ring))
  return hole ? boundaryDistance(p, hole) : 0
}

export interface Segment {
  a: Point
  b: Point
  width: number
  layer: LayerRef
}
export interface Transition extends Point {
  layers: LayerRef[]
  holeMm?: number
  diameterMm?: number
  throughPad?: true
}

function routeEnd(
  point: PcbTraceRoutePoint,
  exit: boolean,
): Point & { layer: LayerRef } {
  if (point.route_type === "through_pad")
    return exit
      ? { ...point.end, layer: point.end_layer }
      : { ...point.start, layer: point.start_layer }
  const { x, y } = point
  return {
    x,
    y,
    layer:
      point.route_type === "wire"
        ? point.layer
        : exit
          ? point.to_layer
          : point.from_layer,
  }
}

export function traceGeometry(trace: PcbTrace) {
  const segments: Segment[] = []
  const vias: Transition[] = []
  for (let i = 0; i < trace.route.length; i++) {
    const point = trace.route[i]
    if (point.route_type === "via" && point.from_layer !== point.to_layer) {
      const { x, y, from_layer, to_layer, hole_diameter, outer_diameter } =
        point
      vias.push({
        x,
        y,
        layers: [from_layer, to_layer],
        holeMm: hole_diameter,
        diameterMm: outer_diameter,
      })
    } else if (
      point.route_type === "through_pad" &&
      point.start_layer !== point.end_layer
    ) {
      vias.push({
        ...between({ a: point.start, b: point.end, fraction: 0.5 }),
        layers: [point.start_layer, point.end_layer],
        throughPad: true,
      })
    }
    const next = trace.route[i + 1]
    if (!next) continue
    const { x: ax, y: ay, layer } = routeEnd(point, true)
    const { x: bx, y: by, layer: nextLayer } = routeEnd(next, false)
    if (layer !== nextLayer || (ax === bx && ay === by)) continue
    const width =
      point.route_type === "wire" && point.start_width && point.end_width
        ? (point.start_width + point.end_width) / 2
        : point.route_type !== "via"
          ? point.width
          : next.route_type !== "via"
            ? next.width
            : 0.15
    segments.push({
      a: { x: ax, y: ay },
      b: { x: bx, y: by },
      width: width > 0 ? width : 0.15,
      layer,
    })
  }
  return { id: trace.pcb_trace_id, segments, vias }
}

export function viaGeometry(via: PcbVia): Transition {
  const {
    x,
    y,
    from_layer,
    to_layer,
    topmost_drill_layer,
    bottommost_drill_layer,
    hole_diameter,
    outer_diameter,
  } = via
  const layers =
    via.layers?.length >= 2
      ? via.layers
      : [
          topmost_drill_layer ?? from_layer,
          bottommost_drill_layer ?? to_layer,
        ].filter((layer): layer is LayerRef => Boolean(layer))
  return {
    x,
    y,
    layers: [...new Set(layers)],
    holeMm: hole_diameter,
    diameterMm: outer_diameter,
  }
}

export type TraceGeometry = ReturnType<typeof traceGeometry>
