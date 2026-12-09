import { distance } from "@tscircuit/math-utils"
import type { PcbPort, PcbTrace, SourcePort } from "circuit-json"
import { microstrip, SPEED_OF_LIGHT } from "../emission"
import { joinsPads, nameOf, type ExplorationBoard } from "./board"

function directLeg(
  { traces, from, to }: { traces: PcbTrace[]; from: PcbPort; to: PcbPort },
  board: ExplorationBoard,
) {
  const z = new Map(board.options.layers.map((l) => [l.layer, l.zMm]))
  for (const trace of traces) {
    if (
      !joinsPads({ trace, a: from, b: to }) ||
      trace.route.some((p) => p.route_type === "through_pad")
    )
      continue
    const { segments, vias } = board.traces.get(trace.pcb_trace_id)!
    let traceMm = 0,
      inductanceNh = 0
    for (const s of segments) {
      const ref = board.options.references[s.layer]
      if (!ref || (s.layer !== "top" && s.layer !== "bottom")) return null
      const line = microstrip({
        widthMm: s.width,
        heightMm: ref.heightMm,
        relativePermittivity: board.options.er,
      })
      const mm = distance(s.a, s.b)
      traceMm += mm
      inductanceNh +=
        (1e6 * mm * line.ohms * Math.sqrt(line.effectivePermittivity)) /
        SPEED_OF_LIGHT
    }
    for (const v of vias) {
      const a = z.get(v.layers[0]),
        b = z.get(v.layers.at(-1)!)
      const holeMm =
        v.holeMm ??
        board.vias.find(
          (e) =>
            e.pcb_trace_id === trace.pcb_trace_id &&
            distance(e, v) < 1e-5 &&
            e.layers.includes(v.layers[0]) &&
            e.layers.includes(v.layers.at(-1)!),
        )?.hole_diameter
      if (a === undefined || b === undefined || !holeMm) return null
      const span = Math.abs(a - b)
      // Isolated barrel approximation in mm/nH, outside its slender-via range omit the estimate.
      if (span < holeMm) return null
      inductanceNh += 0.2 * span * (Math.log((4 * span) / holeMm) + 1)
    }
    return { traceMm, viaCount: vias.length, inductanceNh }
  }
  return null
}

function isChipGroundPin(ground: SourcePort, supply: SourcePort) {
  return (
    ground.source_component_id === supply.source_component_id &&
    (ground.requires_ground ||
      [ground.name, ...(ground.port_hints ?? [])].some((n) =>
        /^(?:[AD]?GND|VSS)\d*$/i.test(n),
      ))
  )
}

export function powerChecks(board: ExplorationBoard) {
  const { conn, components, pads } = board
  const ground = conn.all.filter(board.isGround)
  const groundPins = ground.flatMap((net) =>
    net.ports.map((port) => ({
      net,
      port,
      pad: pads.get(port.source_port_id),
    })),
  )
  const clockHz = board.clocks.flatMap((c) => c.lines.map((h) => h.frequencyHz))
  const decoupling = []
  const caps = []
  for (const rail of conn.all.filter(board.isPower)) {
    const railName = nameOf(rail)
    const current = new Map(
      (board.config.railCurrents ?? [])
        .filter((h) => rail.names.includes(h.netName))
        .map((h) => [h.frequencyHz, h.currentRmsA]),
    )
    const frequencies = [...new Set([...clockHz, ...current.keys()])].sort(
      (a, b) => a - b,
    )
    const localCaps = rail.ports.flatMap((port) => {
      const component = components.get(port.source_component_id ?? "")
      const powerPad = pads.get(port.source_port_id)
      if (component?.ftype !== "simple_capacitor" || !powerPad) return []
      return groundPins.flatMap(({ net, port: g, pad }) =>
        g.source_component_id === component.source_component_id && pad
          ? [
              {
                rail,
                name: component.name,
                powerPad,
                groundPad: pad,
                ground: net,
                id: component.source_component_id,
              },
            ]
          : [],
      )
    })
    caps.push(...localCaps)
    for (const pin of rail.ports) {
      const chip = components.get(pin.source_component_id ?? "")
      const pad = pads.get(pin.source_port_id)
      const looksLikeSupply = [pin.name, ...(pin.port_hints ?? [])].some(
        (n) =>
          /^(?:[AD]?V(?:DD|CC|BAT|BUS|IN)|VREF)(?:[_0-9A-Z]*)$/i.test(n) ||
          rail.names.includes(n),
      )
      if (
        !pad ||
        chip?.ftype !== "simple_chip" ||
        pin.provides_power ||
        !(pin.requires_power || looksLikeSupply)
      )
        continue
      const cap = localCaps.reduce<(typeof localCaps)[number] | undefined>(
        (best, c) =>
          !best || distance(pad, c.powerPad) < distance(pad, best.powerPad)
            ? c
            : best,
        undefined,
      )
      const distanceMm = cap ? distance(pad, cap.powerPad) : null
      const supplyLeg =
        cap &&
        directLeg(
          { traces: rail.pcbTraces, from: pad, to: cap.powerPad },
          board,
        )
      const groundLeg =
        cap &&
        groundPins
          .flatMap((g) => {
            if (g.net !== cap.ground || !g.pad || !isChipGroundPin(g.port, pin))
              return []
            const leg = directLeg(
              { traces: g.net.pcbTraces, from: cap.groundPad, to: g.pad },
              board,
            )
            return leg ? [leg] : []
          })
          .sort((a, b) => a.inductanceNh - b.inductanceNh)[0]
      const loop =
        supplyLeg && groundLeg
          ? {
              inductanceNh: supplyLeg.inductanceNh + groundLeg.inductanceNh,
              traceMm: supplyLeg.traceMm + groundLeg.traceMm,
              viaCount: supplyLeg.viaCount + groundLeg.viaCount,
            }
          : null
      const inductiveNoise = loop
        ? frequencies.map((frequencyHz) => {
            const reactanceOhms =
              2 * Math.PI * frequencyHz * loop.inductanceNh * 1e-9
            const amps = current.get(frequencyHz)
            return {
              frequencyHz,
              reactanceOhms,
              voltsRms: amps === undefined ? null : reactanceOhms * amps,
            }
          })
        : []
      decoupling.push({
        chip: chip.name,
        pin: pin.name,
        rail: railName,
        capacitor: cap?.name ?? null,
        distanceMm,
        loop,
        exceeds3mm: distanceMm === null ? null : distanceMm > 3,
        exceeds2nh: loop === null ? null : loop.inductanceNh > 2,
        inductiveNoise,
      })
    }
  }
  return { decoupling, caps }
}
