import type { CircuitJson, PcbPort, Point, SourcePort } from "circuit-json"
import type { ConnectedNet } from "./connectivity"
import type { NetAnnotation, ClockSource } from "./types"

export interface ClockDriver {
  port: SourcePort
  kind: "crystal" | "oscillator"
  frequencyHz: number
}

interface ClockPin {
  label: string
  point: Point
}

export interface ClockConnection {
  source: ClockPin
  receiver: ClockPin
}

function clockFrequency(frequency: unknown): number {
  if (typeof frequency === "number") return frequency
  if (typeof frequency !== "string") return 0
  const match = frequency.trim().match(/^([\d.]+)\s*([kmg]?)Hz$/i)
  return match
    ? Number(match[1]) *
        ({ k: 1e3, m: 1e6, g: 1e9 }[match[2].toLowerCase()] ?? 1)
    : 0
}

type Component = Extract<CircuitJson[number], { type: "source_component" }>
export type ComponentsById = Map<Component["source_component_id"], Component>

interface ClockPins {
  components: ComponentsById
  pcbPortBySource: Map<SourcePort["source_port_id"], PcbPort>
}

export function findClockDrivers(
  net: ConnectedNet,
  components: ClockPins["components"],
): ClockDriver[] {
  if (net.nets.some((net) => net.is_power || net.is_positive_voltage_source))
    return []
  return net.ports
    .flatMap((port): ClockDriver[] => {
      const component = components.get(port.source_component_id ?? "")
      if (
        !component ||
        port.requires_ground ||
        port.provides_ground ||
        port.requires_power ||
        port.provides_power
      )
        return []
      const { ftype, frequency } = component as {
        ftype: string
        frequency?: unknown
      }
      const crystal = [
        "simple_crystal",
        "crystal",
        "simple_resonator",
        "resonator",
      ].includes(ftype)
      const oscillator = [
        "simple_oscillator",
        "oscillator",
        "simple_clock_oscillator",
        "clock_oscillator",
      ].includes(ftype)
      const frequencyHz = clockFrequency(frequency)
      const controlPin = [port.name, ...(port.port_hints ?? [])].some((name) =>
        /^(gnd|vss|vdd|vcc|nc|oe|en|enable)$/i.test(name),
      )
      if (
        (!crystal && !oscillator) ||
        !Number.isFinite(frequencyHz) ||
        frequencyHz <= 0 ||
        controlPin ||
        (oscillator && port.is_input && !port.is_output)
      )
        return []
      return [{ port, kind: crystal ? "crystal" : "oscillator", frequencyHz }]
    })
    .sort((a, b) => b.frequencyHz - a.frequencyHz)
}

function clockPin(
  port: SourcePort,
  { pcbPortBySource, components }: ClockPins,
): ClockPin | undefined {
  const pcb = pcbPortBySource.get(port.source_port_id)
  const component = components.get(port.source_component_id ?? "")
  if (pcb && component)
    return {
      point: { x: pcb.x, y: pcb.y },
      label: component.name + "." + port.name,
    }
}

export function findClockConnections(
  { net, drivers }: { net: ConnectedNet; drivers: ClockDriver[] },
  clockPins: ClockPins,
): ClockConnection[] {
  const { components } = clockPins
  return drivers.flatMap(({ port }) => {
    const source = clockPin(port, clockPins)
    if (!source) return []
    return net.ports.flatMap((endpoint) => {
      const component = components.get(endpoint.source_component_id ?? "")
      if (
        endpoint.source_component_id === port.source_component_id ||
        (component?.ftype !== "simple_chip" && !endpoint.is_input)
      )
        return []
      const receiver = clockPin(endpoint, clockPins)
      return receiver ? [{ source, receiver }] : []
    })
  })
}

export function sourceModel(
  detected: ClockDriver | undefined,
  annotation: NetAnnotation | undefined,
): ClockSource | undefined {
  if (!detected && !annotation) return
  const kind = detected?.kind ?? "annotated"
  const frequencyHz = annotation?.frequencyHz ?? detected!.frequencyHz
  return {
    kind,
    frequencyHz,
    riseTimeS:
      annotation?.riseTimeS ??
      Math.min(kind === "crystal" ? 2e-9 : 1e-9, 0.5 / frequencyHz),
    amplitudeV: annotation?.amplitudeV ?? (kind === "crystal" ? 1 : 3.3),
    driverOhms: annotation?.driverOhms ?? 25,
    loadCapacitanceF: annotation?.loadCapacitanceF ?? 5e-12,
    crystalHarmonicDbc: annotation?.crystalHarmonicDbc ?? -30,
    ...(annotation?.antennaImpedanceOhms !== undefined && {
      antennaImpedanceOhms: annotation.antennaImpedanceOhms,
    }),
    ...(annotation?.driveCurrentA !== undefined && {
      driveCurrentA: annotation.driveCurrentA,
    }),
    ...(annotation?.cable && { cable: annotation.cable }),
  }
}
