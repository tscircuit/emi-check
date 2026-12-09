import { sourceModel } from "../clock-source"
import type { ConnectedNet } from "../connectivity"
import { traceGeometry } from "../geometry"
import type { NetAnnotation } from "../types"
import { EmiStageSolver } from "./EmiStageSolver"
import type { GraphicsObject } from "graphics-debug"
import { clockNetLines, stageColors } from "./visualize-board"

/** Finds periodic clock aggressor nets and models each driver as a trapezoidal source. */
export class ClockAggressorExtractionSolver extends EmiStageSolver {
  annotations = new Map<ConnectedNet, NetAnnotation>()
  netIndex = 0

  matchAnnotations() {
    const connectivity = this.state.connectivity!
    for (const annotation of this.state.config.nets ?? []) {
      const matches = connectivity.annotatedNet(annotation)
      const selector = annotation.netName ?? annotation.source_trace_id
      if (matches.length !== 1) {
        throw new Error(
          matches.length
            ? `Clock annotation ${selector} is ambiguous. Use source_trace_id.`
            : `Clock annotation ${selector} matched no net`,
        )
      }
      if (this.annotations.has(matches[0]))
        throw new Error("Multiple clock annotations match net " + selector)
      this.annotations.set(matches[0], annotation)
    }
  }

  override _step() {
    if (this.netIndex === 0) this.matchAnnotations()
    const { connectivity, options } = this.state
    const net = connectivity!.all[this.netIndex++]
    if (!net) {
      this.solved = true
      return
    }
    const drivers = connectivity!.sources(net, options.groundNet)
    const annotation = this.annotations.get(net)
    const sources = (annotation || !drivers.length ? [drivers[0]] : drivers)
      .flatMap((driver) => sourceModel(driver, annotation) ?? [])
      .filter(
        (source, i, all) =>
          all.findIndex(
            ({ frequencyHz, kind }) =>
              frequencyHz === source.frequencyHz && kind === source.kind,
          ) === i,
      )
    if (!sources.length) return
    const sourceTraceIds = [
      ...new Set([
        ...net.traces.map((trace) => trace.source_trace_id),
        ...net.pcbTraces.flatMap((trace) => trace.source_trace_id ?? []),
      ]),
    ].sort()
    const geometries = net.pcbTraces.map(traceGeometry)
    const pcbTraceIds = geometries.map((trace) => trace.id)
    const id = net.nets[0]?.source_net_id ?? sourceTraceIds[0] ?? pcbTraceIds[0]
    this.state.nets.push({
      net,
      id,
      name: net.names[0] ?? id,
      annotation,
      sourceTraceIds,
      pcbTraceIds,
      traces: geometries.map((geometry) => ({
        geometry,
        lengthMm: 0,
        opticalLengthMm: 0,
        runs: [],
      })),
      sources,
      detectedSources: new Set(
        drivers.map(({ port }) => port.source_component_id),
      ).size,
      connections: connectivity!.clockConnections(net, drivers),
      vias: [],
      stitching: new Map(),
      references: [],
      lengthMm: 0,
      ohms: null,
      effectivePermittivity: options.er,
      traceCapacitanceF: 0,
      talliedLayers: [],
      loopAreaMm2: 0,
      gapAreaMm2: 0,
      uncoveredLengthMm: 0,
      returnDetourMm: 0,
      returnInductanceH: 0,
      returnPaths: [],
      kneeFrequencyHz: 0,
      lengthLimitMm: 0,
      harmonics: [],
      worstMargin: null,
      violations: [],
    })
  }

  override visualizeStage(): GraphicsObject {
    return {
      lines: clockNetLines(this.state.nets),
      points: this.state.nets.flatMap((net) =>
        net.connections.map(({ source, receiver }) => ({
          ...source.point,
          color: stageColors.clock,
          label: `${net.name} ${net.sources.map(({ kind, frequencyHz }) => `${kind} ${frequencyHz / 1e6} MHz`).join(", ")}: ${source.label} → ${receiver.label}`,
          layer: "clock",
        })),
      ),
    }
  }
}
