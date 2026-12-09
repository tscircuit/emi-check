import { distance } from "@tscircuit/math-utils"
import { cju } from "@tscircuit/circuit-json-util"
import type { CircuitJson, PcbPort, PcbTrace } from "circuit-json"
import { connect, type ConnectedNet, isGround } from "../connectivity"
import { type ComponentsById, sourceModel } from "../clock-source"
import { harmonicCurrent } from "../emission"
import { boardOutline, traceGeometry } from "../geometry"
import { resolveOptions } from "../options"
import type { EmiConfig, NetAnnotation } from "../types"

export interface Waveform {
  frequencyHz: number
  riseTimeS: number
  /** Full voltage swing. For differentialPairs this is differential Vpp, twice one leg's swing. */
  amplitudeV: number
}

export interface ExploreConfig
  extends Pick<
    EmiConfig,
    "nets" | "stackup" | "groundNet" | "maxHarmonics" | "maxFrequencyHz"
  > {
  /** Cable length in metres, keyed by connector reference designator. */
  cables?: Record<string, number>
  differentialPairs?: Record<string, Waveform>
  /** RMS switching currents at individual harmonics. */
  railCurrents?: { netName: string; frequencyHz: number; currentRmsA: number }[]
  powerNetNames?: string[]
  minParallelMm?: number
}

export const nameOf = (n: ConnectedNet) =>
  n.names[0] ??
  n.traces[0]?.source_trace_id ??
  n.nets[0]?.source_net_id ??
  n.pcbTraces[0].pcb_trace_id

function wireMatchesPad(
  pad: PcbPort,
  point: PcbTrace["route"][number] | undefined,
) {
  return (
    point?.route_type === "wire" &&
    pad.layers.includes(point.layer) &&
    (point.start_pcb_port_id === pad.pcb_port_id ||
      point.end_pcb_port_id === pad.pcb_port_id ||
      distance(pad, point) < 1e-5)
  )
}

export function joinsPads({
  trace,
  a,
  b,
}: { trace: PcbTrace; a?: PcbPort; b?: PcbPort }) {
  if (!a || !b) return false
  const start = trace.route[0],
    end = trace.route.at(-1)
  return (
    (wireMatchesPad(a, start) && wireMatchesPad(b, end)) ||
    (wireMatchesPad(b, start) && wireMatchesPad(a, end))
  )
}

function finite(quantity: number, zero = false) {
  if (!Number.isFinite(quantity) || (zero ? quantity < 0 : quantity <= 0))
    throw new Error("Invalid exploration parameter: " + quantity)
}

function isPowerNet(
  net: ConnectedNet,
  { groundNet, powerNetNames }: { groundNet: string; powerNetNames?: string[] },
) {
  return (
    !isGround(net, groundNet) &&
    (net.nets.some((s) => s.is_power || s.is_positive_voltage_source) ||
      net.ports.some((p) => p.requires_power || p.provides_power) ||
      net.names.some((s) => powerNetNames?.includes(s)))
  )
}

function findConnectors(net: ConnectedNet, components: ComponentsById) {
  return [
    ...new Set(
      net.ports.flatMap((p) => {
        const component = components.get(p.source_component_id ?? "")
        return component?.ftype === "simple_connector" ||
          component?.ftype === "simple_pin_header"
          ? [component.name]
          : []
      }),
    ),
  ]
}

export function prepareBoard(elements: CircuitJson, config: ExploreConfig) {
  const circuit = cju(elements)
  const boards = circuit.pcb_board.list().filter((e) => !e.is_subcircuit)
  if (boards.length > 1) throw new Error("Pass one PCB at a time")
  const board = boards[0]
  const options = resolveOptions(config, board)
  const outline = boardOutline(board)
  const conn = connect(elements)
  const traces = new Map(
    conn.all
      .flatMap((n) => n.pcbTraces)
      .map((t) => [t.pcb_trace_id, traceGeometry(t)]),
  )
  const vias = circuit.pcb_via.list()
  const components = new Map(
    circuit.source_component.list().map((c) => [c.source_component_id, c]),
  )
  const pads = new Map(
    circuit.pcb_port.list().map((p) => [p.source_port_id, p]),
  )
  const powerNets = {
    groundNet: options.groundNet,
    powerNetNames: config.powerNetNames,
  }
  const annotations = new Map<ConnectedNet, NetAnnotation>()
  for (const annotation of config.nets ?? []) {
    const matches = conn.annotatedNet(annotation)
    if (matches.length !== 1 || annotations.has(matches[0]))
      throw new Error("Expected one unique clock net per annotation")
    annotations.set(matches[0], annotation)
  }
  const clocks = conn.all.flatMap((net) => {
    const source = sourceModel(
      conn.sources(net, options.groundNet)[0],
      annotations.get(net),
    )
    if (!source) return []
    const gain =
      source.kind === "crystal" ? 10 ** (source.crystalHarmonicDbc / 20) : 1
    return [
      {
        net,
        source,
        lines: voltageSpectrum(
          { waveform: source, higherHarmonicScale: gain },
          options,
        ),
      },
    ]
  })
  for (const length of Object.values(config.cables ?? {})) finite(length)
  for (const w of Object.values(config.differentialPairs ?? {})) {
    finite(w.frequencyHz)
    finite(w.riseTimeS)
    finite(w.amplitudeV, true)
  }
  for (const h of config.railCurrents ?? []) {
    finite(h.frequencyHz)
    finite(h.currentRmsA, true)
  }
  finite(config.minParallelMm ?? 5)
  return {
    circuit,
    config,
    options,
    outline,
    conn,
    components,
    pads,
    traces,
    vias,
    clocks,
    isPower: (net: ConnectedNet) => isPowerNet(net, powerNets),
    isGround: (net: ConnectedNet) => isGround(net, options.groundNet),
    connectors: (net: ConnectedNet) => findConnectors(net, components),
  }
}
export type ExplorationBoard = ReturnType<typeof prepareBoard>

export function voltageSpectrum(
  {
    waveform,
    higherHarmonicScale = 1,
  }: { waveform: Waveform; higherHarmonicScale?: number },
  options: ReturnType<typeof resolveOptions>,
) {
  const spectrum = []
  for (let i = 0; i < options.maxHarmonics; i++) {
    const order = 2 * i + 1
    const frequencyHz = order * waveform.frequencyHz
    if (frequencyHz > options.maxFrequencyHz) break
    const v =
      harmonicCurrent({
        order,
        frequencyHz: waveform.frequencyHz,
        riseTimeS: waveform.riseTimeS,
        swing: waveform.amplitudeV,
      }) / Math.SQRT2
    if (v > 0)
      spectrum.push({
        frequencyHz,
        voltsRms: v * (order === 1 ? 1 : higherHarmonicScale),
      })
  }
  return spectrum
}
