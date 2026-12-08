import { cju } from "@tscircuit/circuit-json-util"
import type {
  CircuitJson,
  PcbPlatedHole,
  PcbPort,
  PcbSmtPad,
  PcbTrace,
  PcbVia,
  SourceNet,
  SourcePort,
  SourceTrace,
} from "circuit-json"
import {
  type ClockDriver,
  findClockConnections,
  findClockDrivers,
} from "./clock-source"
import type { NetAnnotation } from "./types"

export interface ConnectedNet {
  names: string[]
  nets: SourceNet[]
  traces: SourceTrace[]
  ports: SourcePort[]
  pcbTraces: PcbTrace[]
  pcbVias: PcbVia[]
}

type ConnectivityKey = `connectivity:${string}`
type SignalNodeId =
  | SourceNet["source_net_id"]
  | SourceTrace["source_trace_id"]
  | SourcePort["source_port_id"]
  | ConnectivityKey
type PadId = PcbPlatedHole["pcb_plated_hole_id"] | PcbSmtPad["pcb_smtpad_id"]
type Parents = Map<SignalNodeId, SignalNodeId>

function root(id: SignalNodeId, parents: Parents): SignalNodeId {
  let key = id
  while (parents.has(key)) key = parents.get(key)!
  if (key !== id) parents.set(id, key)
  return key
}

function join(
  { a, b }: { a: SignalNodeId; b: SignalNodeId },
  parents: Parents,
) {
  const rootA = root(a, parents)
  const rootB = root(b, parents)
  if (rootA !== rootB)
    parents.set(rootA < rootB ? rootB : rootA, rootA < rootB ? rootA : rootB)
}

function connectivityKey(key: string): ConnectivityKey {
  return `connectivity:${key}`
}

function getOrCreateNet(
  key: SignalNodeId,
  nets: Map<SignalNodeId, ConnectedNet>,
) {
  let net = nets.get(key)
  if (!net) {
    net = {
      names: [],
      nets: [],
      traces: [],
      ports: [],
      pcbTraces: [],
      pcbVias: [],
    }
    nets.set(key, net)
  }
  return net
}

function sortById<T>(items: T[], id: (item: T) => string) {
  items.sort((a, b) => id(a).localeCompare(id(b)))
}

export function isGround(net: ConnectedNet, groundName: string) {
  return net.nets.some(
    (n) => n.is_ground || n.name.toLowerCase() === groundName.toLowerCase(),
  )
}

export function connect(circuitJson: CircuitJson) {
  const parents: Parents = new Map()
  const circuit = cju(circuitJson)
  const sourceNets = circuit.source_net.list()
  const sourceTraces = circuit.source_trace.list()
  const sourcePorts = circuit.source_port.list()
  const pcbPorts = circuit.pcb_port
    .list()
    .sort((a, b) => a.pcb_port_id.localeCompare(b.pcb_port_id))
  const pcbPortBySource = new Map(
    pcbPorts.map((port) => [port.source_port_id, port]),
  )
  const sourceByPcbPort = new Map(
    pcbPorts.map((port) => [port.pcb_port_id, port.source_port_id]),
  )
  const components = new Map(
    circuit.source_component.list().map((e) => [e.source_component_id, e]),
  )
  const clockPins = { pcbPortBySource, components }

  for (const net of sourceNets) {
    if (net.subcircuit_connectivity_map_key)
      join(
        {
          a: net.source_net_id,
          b: connectivityKey(net.subcircuit_connectivity_map_key),
        },
        parents,
      )
  }
  for (const trace of sourceTraces) {
    const { source_trace_id, subcircuit_connectivity_map_key } = trace
    for (const id of [
      ...(trace.connected_source_net_ids ?? []),
      ...(trace.connected_source_port_ids ?? []),
    ]) {
      join({ a: source_trace_id, b: id }, parents)
    }
    if (subcircuit_connectivity_map_key)
      join(
        {
          a: source_trace_id,
          b: connectivityKey(subcircuit_connectivity_map_key),
        },
        parents,
      )
  }
  for (const port of sourcePorts) {
    if (port.subcircuit_connectivity_map_key)
      join(
        {
          a: port.source_port_id,
          b: connectivityKey(port.subcircuit_connectivity_map_key),
        },
        parents,
      )
  }

  const nets = new Map<SignalNodeId, ConnectedNet>()
  for (const net of sourceNets)
    getOrCreateNet(root(net.source_net_id, parents), nets).nets.push(net)
  for (const trace of sourceTraces)
    getOrCreateNet(root(trace.source_trace_id, parents), nets).traces.push(
      trace,
    )
  for (const port of sourcePorts)
    nets.get(root(port.source_port_id, parents))?.ports.push(port)

  const pcbTraceSource = new Map<PcbTrace["pcb_trace_id"], SignalNodeId>()
  const orphanTraceSource = new Set<SourceTrace["source_trace_id"]>()
  for (const element of circuit.pcb_trace.list()) {
    const { connection_name, source_net_id, connectsTo } =
      element as PcbTrace & {
        connection_name?: string
        source_net_id?: SourceNet["source_net_id"]
        connectsTo?: PcbPort["pcb_port_id"][]
      }
    const endpoints = element.route.flatMap((p) =>
      p.route_type === "wire" ? [p.start_pcb_port_id, p.end_pcb_port_id] : [],
    )
    const portId = [...(connectsTo ?? []), ...endpoints].find(
      (id) => id && sourceByPcbPort.has(id),
    )
    const id =
      element.source_trace_id ??
      source_net_id ??
      (connection_name && nets.has(root(connection_name, parents))
        ? connection_name
        : undefined) ??
      (portId ? sourceByPcbPort.get(portId) : undefined)
    if (!id) continue
    if (element.source_trace_id && !nets.has(root(id, parents)))
      orphanTraceSource.add(id)
    getOrCreateNet(root(id, parents), nets).pcbTraces.push(element)
    pcbTraceSource.set(element.pcb_trace_id, id)
  }
  for (const element of circuit.pcb_via.list()) {
    const owningTrace =
      element.pcb_trace_id && pcbTraceSource.get(element.pcb_trace_id)
    const id =
      element.source_net_id ??
      element.source_trace_id ??
      owningTrace ??
      (element.subcircuit_connectivity_map_key &&
        connectivityKey(element.subcircuit_connectivity_map_key)) ??
      element.pcb_port_ids
        ?.map((port) => sourceByPcbPort.get(port))
        .find(Boolean)
    if (id) nets.get(root(id, parents))?.pcbVias.push(element)
  }

  for (const net of nets.values()) {
    sortById(net.nets, (n) => n.source_net_id)
    sortById(net.traces, (t) => t.source_trace_id)
    sortById(net.ports, (p) => p.source_port_id)
    sortById(net.pcbTraces, (t) => t.pcb_trace_id)
    sortById(net.pcbVias, (v) => v.pcb_via_id)
    net.names = [
      ...new Set([
        ...net.nets.map((n) => n.name),
        ...net.traces.flatMap((t) => (t.name ? [t.name] : [])),
      ]),
    ]
  }
  const all = [...nets.values()].filter(
    (net) => net.traces.length || net.nets.length || net.pcbTraces.length,
  )
  const padNets = new Map<PadId, ConnectedNet>()
  for (const net of all) {
    for (const trace of net.pcbTraces) {
      for (const point of trace.route) {
        if (point.route_type !== "through_pad") continue
        const id = point.pcb_plated_hole_id ?? point.pcb_smtpad_id
        if (id) padNets.set(id, net)
      }
    }
  }

  return {
    all,
    sources: (net: ConnectedNet, groundName: string) =>
      isGround(net, groundName) ? [] : findClockDrivers(net, components),
    clockConnections: (net: ConnectedNet, drivers: ClockDriver[]) =>
      findClockConnections({ net, drivers }, clockPins),
    fromSourceNet: (id: SourceNet["source_net_id"]) =>
      nets.get(root(id, parents)),
    fromPcbPad(padId: PadId, portId?: PcbPort["pcb_port_id"]) {
      const sourcePort = portId && sourceByPcbPort.get(portId)
      return (
        (sourcePort ? nets.get(root(sourcePort, parents)) : undefined) ??
        padNets.get(padId)
      )
    },
    annotatedNet(annotation: NetAnnotation) {
      const { source_trace_id, netName } = annotation
      if (source_trace_id) {
        const net = nets.get(root(source_trace_id, parents))
        return net &&
          (net.traces.some(
            (trace) => trace.source_trace_id === source_trace_id,
          ) ||
            orphanTraceSource.has(source_trace_id))
          ? [net]
          : []
      }
      return all.filter((net) => netName && net.names.includes(netName))
    },
  }
}
