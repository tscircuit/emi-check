import { cju } from "@tscircuit/circuit-json-util"
import type { CircuitJson, LayerRef } from "circuit-json"
import { version } from "../package.json"
import { cacheHash, netCache } from "./cache"
import { connect } from "./connectivity"
import { sourceModel } from "./clock-source"
import { spectrum } from "./emission"
import { readCopper, type ReferenceNetName } from "./copper"
import { boardOutline, bounds, traceGeometry } from "./geometry"
import { resolveOptions } from "./options"
import { collectNetVias } from "./net-vias"
import { makeReturnSolver, type ReturnSolver } from "./return-solver"
import { checkRoutes } from "./rules"
import type { EmiConfig, EmiReport, NetAnnotation } from "./types"

const estimate =
  "Analytic ranking estimate with no hardware calibration. Compliance requires measurements."

export function analyze(
  circuitJson: CircuitJson,
  config: EmiConfig = {},
): EmiReport {
  if (!Array.isArray(circuitJson))
    throw new Error("Circuit JSON must be an array of elements")
  const boards = cju(circuitJson)
    .pcb_board.list()
    .filter((e) => !e.is_subcircuit)
  if (boards.length > 1)
    throw new Error("Pass Circuit JSON for one PCB at a time")
  const board = boards[0]
  const outline = boardOutline(board)
  const options = resolveOptions(config, board)
  const connectivity = connect(circuitJson)
  type Net = (typeof connectivity.all)[number]
  const annotated = new Map<Net, NetAnnotation>()
  for (const annotation of config.nets ?? []) {
    const matches = connectivity.annotatedNet(annotation)
    const selector = annotation.netName ?? annotation.source_trace_id
    if (matches.length !== 1) {
      throw new Error(
        matches.length
          ? `Clock annotation ${selector} is ambiguous. Use source_trace_id.`
          : `Clock annotation ${selector} matched no net`,
      )
    }
    if (annotated.has(matches[0]))
      throw new Error("Multiple clock annotations match net " + selector)
    annotated.set(matches[0], annotation)
  }
  const copper = readCopper(circuitJson, { connectivity, options })
  const hashes = new Map(
    [...copper].map(([name, geometry]) => [name, cacheHash(geometry)]),
  )
  const solvers = new Map<ReferenceNetName, ReturnSolver>()
  const depth = new Map(
    options.layers.map((layer, index) => [layer.layer, index]),
  )
  const box = bounds(outline)
  const boardLengthM = outline.length
    ? Math.max(box.maxX - box.minX, box.maxY - box.minY) * 1e-3
    : 0

  const cache = netCache(config.cacheDir ?? ".emi-cache")
  const nets: EmiReport["nets"] = []
  for (const net of connectivity.all) {
    const drivers = connectivity.sources(net, options.groundNet)
    const annotation = annotated.get(net)
    const sources = (annotation || !drivers.length ? [drivers[0]] : drivers)
      .flatMap((driver) => sourceModel(driver, annotation) ?? [])
      .filter(
        (source, i, all) =>
          all.findIndex(
            ({ frequencyHz, kind }) =>
              frequencyHz === source.frequencyHz && kind === source.kind,
          ) === i,
      )
    if (!sources.length) continue
    const sourceTraceIds = [
      ...new Set([
        ...net.traces.map((trace) => trace.source_trace_id),
        ...net.pcbTraces.flatMap((trace) => trace.source_trace_id ?? []),
      ]),
    ].sort()
    const traces = net.pcbTraces.map(traceGeometry)
    const pcbTraceIds = traces.map((trace) => trace.id)
    const id = net.nets[0]?.source_net_id ?? sourceTraceIds[0] ?? pcbTraceIds[0]
    const name = net.names[0] ?? id
    const connections = connectivity.clockConnections(net, drivers)
    const detectedSources = new Set(
      drivers.map(({ port }) => port.source_component_id),
    ).size
    const { vias, stitching } = collectNetVias(
      { net, traces },
      { depth, copper, options },
    )
    const references = [
      ...new Set(
        traces.flatMap(({ segments }) =>
          segments.flatMap(({ layer }) => {
            const reference = options.references[layer]
            return reference ? [reference.netName.toLowerCase()] : []
          }),
        ),
      ),
    ].sort()
    const usedLayers = new Set([
      ...traces.flatMap(({ segments }) => segments.map(({ layer }) => layer)),
      ...vias.flatMap(({ layers }) => layers),
    ])
    const input = {
      id,
      name,
      sourceTraceIds,
      traces,
      vias,
      stitching: [...stitching],
      outline,
      connections,
      sources,
      detectedSources,
      options: {
        ...options,
        groundNet: undefined,
        references: Object.fromEntries(
          Object.entries(options.references).filter(([layer]) =>
            usedLayers.has(layer as LayerRef),
          ),
        ),
      },
      returnCopper: references.map((name) => [name, hashes.get(name)]),
    }
    nets.push(
      cache.get(input, () => {
        for (const name of references) {
          if (!solvers.has(name))
            solvers.set(name, makeReturnSolver(copper.get(name)!, options))
        }
        const ranked = sources
          .map((source) => {
            const route = checkRoutes(
              { traces, vias, connections, source },
              { stitching, solvers, outline, options },
            )
            return {
              source,
              route,
              ...spectrum(
                { source, route: { ...route, boardLengthM } },
                options,
              ),
            }
          })
          .sort(
            (a, b) =>
              (a.worstMargin?.marginDb ?? Infinity) -
              (b.worstMargin?.marginDb ?? Infinity),
          )
        const { source, route, harmonics, worstMargin } = ranked[0]
        const notes: string[] = []
        if (source.kind === "crystal")
          notes.push(
            "Crystal overtones use the trapezoid envelope with additional attenuation (crystalHarmonicDbc, default -30 dB).",
          )
        if (detectedSources > 1) {
          notes.push(
            annotation
              ? "Multiple clock components share the net. The annotation overrides the frequency."
              : "Multiple clock components share the net. The spectrum with the tightest modeled margin is shown.",
          )
        }
        if (!outline.length)
          notes.push("Board outline unavailable. Edge clearance was skipped.")
        if (!route.lengthMm)
          notes.push(
            "No routed planar trace geometry. The PCB loop estimate is unavailable.",
          )
        if (route.talliedLayers.length)
          notes.push(
            "No stackup reference defined for: " +
              route.talliedLayers.join(", "),
          )
        if (route.returnPaths.some(({ status }) => status === "disconnected")) {
          notes.push(
            "Disconnected returns use the configured fallback offset for loop area and inductance.",
          )
        }
        if (source.cable?.commonModeFraction !== undefined) {
          notes.push(
            "Low-confidence common-mode cable estimate uses the supplied current fraction.",
          )
        } else if (route.returnInductanceH && (source.cable || boardLengthM)) {
          notes.push(
            source.cable
              ? "Low-confidence cable estimate driven by the return detour voltage."
              : "Low-confidence board-as-dipole estimate driven by the return detour voltage.",
          )
        }
        if (
          (2 * options.maxHarmonics + 1) * source.frequencyHz <=
          options.maxFrequencyHz
        ) {
          notes.push(
            "Harmonic count cap reached before the requested frequency ceiling.",
          )
        }
        return {
          id,
          name,
          sourceTraceIds,
          pcbTraceIds,
          source,
          traceLengthMm: route.lengthMm,
          impedanceOhms: route.ohms,
          kneeFrequencyHz: route.kneeFrequencyHz,
          lengthLimitMm: route.lengthLimitMm,
          loopAreaMm2: route.loopAreaMm2,
          gapAreaMm2: route.gapAreaMm2,
          uncoveredLengthMm: route.uncoveredLengthMm,
          returnDetourMm: route.returnDetourMm,
          returnInductanceH: route.returnInductanceH,
          returnPaths: route.returnPaths,
          violations: route.violations,
          harmonics,
          worstMargin,
          notes,
        }
      }),
    )
  }
  nets.sort(
    (a, b) =>
      (a.worstMargin?.marginDb ?? Infinity) -
        (b.worstMargin?.marginDb ?? Infinity) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  )
  const notes: string[] = []
  if (!nets.length)
    notes.push(
      "No clock nets were detected. Use config.nets to annotate the signals of interest.",
    )
  if (
    !config.stackup?.layers &&
    board?.num_layers !== 2 &&
    board?.num_layers !== 4
  ) {
    notes.push(
      board?.num_layers
        ? "Assumed equal layer spacing. Supply stackup.layers for measured depths."
        : "Assumed a two-layer board because a layer count was unavailable.",
    )
  }
  return {
    version,
    estimate,
    nets,
    standards: options.standards,
    cache: cache.stats,
    notes,
  }
}
