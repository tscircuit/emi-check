import { cju } from "@tscircuit/circuit-json-util"
import type { CircuitJson, Point } from "circuit-json"
import {
  applyToPoint,
  compose,
  type Matrix,
  scale as scaleAxes,
  translate,
} from "transformation-matrix"
import { boardOutline, bounds, pourRings, traceGeometry } from "./geometry"
import {
  circle,
  escape,
  fmt,
  grid,
  label,
  line,
  marginColor,
  muted,
  panel,
  rect,
} from "./svg-elements"
import type { EmiReport, RuleId } from "./types"

type MarkerCell = `${number},${number}`

function svgCoordinates(points: Point[], boardToSvgTransform: Matrix) {
  return points.map((point) => {
    const { x, y } = applyToPoint(boardToSvgTransform, point)
    return `${fmt(x)},${fmt(y)}`
  })
}

function closedOutline(points: Point[], boardToSvgTransform: Matrix) {
  return points.length
    ? `M ${svgCoordinates(points, boardToSvgTransform).join(" L ")} Z`
    : ""
}

const ruleLabels: Record<RuleId, string> = {
  "plane-gap": "Reference gap",
  "missing-reference-plane": "Missing plane",
  "disconnected-return": "Disconnected return",
  "electrically-long": "Guided λ/20",
  "board-edge": "Board edge",
  "unstitched-layer-change": "Stitching via",
  "crystal-distance": "Clock separation",
}

export function boardPanel(circuitJson: CircuitJson, report: EmiReport) {
  const circuit = cju(circuitJson)
  const outline = boardOutline(
    circuit.pcb_board.list().find((board) => !board.is_subcircuit),
  )
  const pours = circuit.pcb_copper_pour.list().map(pourRings)
  const components = circuit.pcb_component.list()
  const componentNames = new Map(
    circuit.source_component
      .list()
      .map((component) => [component.source_component_id, component.name]),
  )
  const traces = circuit.pcb_trace.list().map(traceGeometry)
  const byTrace = new Map(
    report.nets.flatMap((net) =>
      net.pcbTraceIds.map((id) => [id, net] as const),
    ),
  )
  const returns = report.nets.flatMap((net) =>
    (net.returnPaths ?? []).map((route) => ({ net, route })),
  )
  const returnColor = "#613781"
  const extents = bounds([
    ...outline,
    ...components.map(({ center }) => center),
    ...pours.flatMap(([ring]) => ring),
    ...returns.flatMap(({ route }) => route.points),
    ...traces.flatMap((t) => t.segments.flatMap(({ a, b }) => [a, b])),
  ])
  const dx = Number.isFinite(extents.minX)
    ? Math.max(1, extents.maxX - extents.minX)
    : 1
  const dy = Number.isFinite(extents.minY)
    ? Math.max(1, extents.maxY - extents.minY)
    : 1
  const scale = Math.min(740 / dx, 238 / dy)
  const ox = Number.isFinite(extents.minX)
    ? (extents.minX + extents.maxX) / 2
    : 0
  const oy = Number.isFinite(extents.minY)
    ? (extents.minY + extents.maxY) / 2
    : 0
  const boardToSvgTransform = compose(
    translate(460, 192),
    scaleAxes(scale, -scale),
    translate(-ox, -oy),
  )
  const marks = report.nets.flatMap((net) => net.violations)
  const markerLocations = new Map<
    MarkerCell,
    Point & { messages: string[]; critical: boolean }
  >()
  for (const { location, message, rule, severity } of marks) {
    const { x: px, y: py } = applyToPoint(boardToSvgTransform, location)
    const key: MarkerCell = `${Math.round(px / 8)},${Math.round(py / 8)}`
    if (!markerLocations.has(key))
      markerLocations.set(key, { x: px, y: py, messages: [], critical: false })
    const mark = markerLocations.get(key)!
    mark.critical ||= severity === "critical"
    mark.messages.push(ruleLabels[rule] + " · " + message)
  }
  const tallies = [...new Set(marks.map(({ rule }) => rule))].map(
    (rule) =>
      `${ruleLabels[rule]} ×${marks.filter((finding) => finding.rule === rule).length}`,
  )
  const body = [
    label(
      { x: 32, y: 33, text: "Board view" },
      'font-size="21" font-weight="700"',
    ),
    label(
      {
        x: 32,
        y: 54,
        text: "PCB top view · Blue copper pours · Dashed returns and shaded loops",
      },
      `fill="${muted}"`,
    ),
    rect(
      { x: 32, y: 67, width: 856, height: 250 },
      `rx="8" fill="${panel}" stroke="${grid}"`,
    ),
    `<path d="${closedOutline(outline, boardToSvgTransform)}" fill="#e8edf2" stroke="#697d90" stroke-width="1.4"/>`,
    ...pours.map(
      (rings) =>
        `<path d="${rings.map((ring) => closedOutline(ring, boardToSvgTransform)).join(" ")}" fill="#b9dbe3" fill-opacity=".74" fill-rule="evenodd"/>`,
    ),
    ...returns
      .filter(
        ({ route }) => route.loopPolygon.length && route.projectedAreaMm2 > 0,
      )
      .map(
        ({ net, route }) =>
          `<path d="${closedOutline(route.loopPolygon, boardToSvgTransform)}" fill="${returnColor}" fill-opacity=".22" fill-rule="evenodd"><title>${escape(net.name)} · Loop projection ${fmt(route.projectedAreaMm2)} mm²</title></path>`,
      ),
    ...components.flatMap((component) => {
      const { x, y } = applyToPoint(boardToSvgTransform, component.center)
      const width = Math.max(3, component.width * scale)
      const height = Math.max(3, component.height * scale)
      const text = componentNames.get(component.source_component_id ?? "") ?? ""
      return [
        rect(
          { x: x - width / 2, y: y - height / 2, width, height },
          'rx="2" fill="#fafcfe" stroke="#9cacbb"',
        ),
        label(
          { x, y: y - height / 2 - 4, text },
          `fill="${muted}" text-anchor="middle" font-size="10"`,
        ),
      ]
    }),
    ...traces.flatMap((trace) => {
      const net = byTrace.get(trace.id)
      return trace.segments.map(({ a, b, width: mm }) => {
        const color = net ? marginColor(net.worstMargin?.marginDb) : "#9aabb8"
        const stroke = Math.max(net ? 2.6 : 0.7, mm * scale)
        return line(
          {
            from: applyToPoint(boardToSvgTransform, a),
            to: applyToPoint(boardToSvgTransform, b),
          },
          `stroke="${color}" stroke-width="${fmt(stroke)}" stroke-linecap="round"`,
        )
      })
    }),
    ...returns
      .filter(({ route }) => route.points.length)
      .map(({ net, route }) => {
        const style =
          route.status === "direct"
            ? 'stroke="#fff" stroke-width="1.3"'
            : `stroke="${returnColor}" stroke-width="2.4"`
        const title = `${net.name} · ${route.status === "direct" ? "Direct return" : `Return detour +${fmt(route.detourLengthMm)} mm`}`
        return `<polyline points="${svgCoordinates(route.points, boardToSvgTransform).join(" ")}" fill="none" ${style} stroke-dasharray="4 3"><title>${escape(title)}</title></polyline>`
      }),
    ...[...markerLocations.values()].map((mark) => {
      const color = mark.critical ? "#c73727" : "#42246c"
      return `<g><title>${escape(mark.messages.join("\n"))}</title>
        ${circle({ ...mark, radius: 5 }, `fill="#fff" stroke="${color}" stroke-width="2"`)}
        ${circle({ ...mark, radius: 1.7 }, `fill="${color}"`)}</g>`
    }),
    ...[
      ["#087d57", "≥ 25 dB"],
      ["#ba6504", "0 to < 25 dB"],
      ["#c73727", "< 0 dB"],
      ["#7b8794", "Unscored"],
    ].flatMap(([color, name], i) => [
      line(
        { from: { x: 32 + 130 * i, y: 340 }, to: { x: 50 + 130 * i, y: 340 } },
        `stroke="${color}" stroke-width="3"`,
      ),
      label({ x: 57 + 130 * i, y: 344, text: name }),
    ]),
    circle(
      { x: 568, y: 340, radius: 4 },
      'fill="#fff" stroke="#42246c" stroke-width="2"',
    ),
    label({
      x: 582,
      y: 344,
      text: marks.length ? `${marks.length} rule findings` : "No rule findings",
    }),
    label(
      { x: 32, y: 369, text: tallies.join("  ·  ") },
      `fill="${muted}" font-size="12"`,
    ),
  ].join("\n")
  return { body, height: 386 }
}
