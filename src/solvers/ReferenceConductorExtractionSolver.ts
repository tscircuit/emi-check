import type { LayerRef } from "circuit-json"
import { cacheHash } from "../cache"
import { readCopper } from "../copper"
import { collectNetVias } from "../net-vias"
import { ClockNetStageSolver } from "./ClockNetStageSolver"
import type { AnalyzedClockNet } from "./EmiAnalysisState"
import type { GraphicsObject } from "graphics-debug"
import { clockNetLines, stageColors } from "./visualize-board"

/** Extracts reference-net conductor polygons and barrels, then the return conductors each clock route relies on. */
export class ReferenceConductorExtractionSolver extends ClockNetStageSolver {
  override _setup() {
    const { circuitJson, connectivity, options } = this.state
    const copper = readCopper(circuitJson, {
      connectivity: connectivity!,
      options,
    })
    this.state.copper = copper
    this.state.copperHashes = new Map(
      [...copper].map(([name, geometry]) => [name, cacheHash(geometry)]),
    )
  }

  override analyzeNet(net: AnalyzedClockNet) {
    const { copper, copperHashes, layerOrder, options, outline } = this.state
    const traces = net.traces.map(({ geometry }) => geometry)
    const { vias, stitching } = collectNetVias(
      { net: net.net, traces },
      { depth: layerOrder, copper: copper!, options },
    )
    net.vias = vias
    net.stitching = stitching
    net.references = [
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
    net.cacheInput = {
      id: net.id,
      name: net.name,
      sourceTraceIds: net.sourceTraceIds,
      traces,
      vias,
      stitching: [...stitching],
      outline,
      connections: net.connections,
      sources: net.sources,
      detectedSources: net.detectedSources,
      options: {
        ...options,
        groundNet: undefined,
        references: Object.fromEntries(
          Object.entries(options.references).filter(([layer]) =>
            usedLayers.has(layer as LayerRef),
          ),
        ),
      },
      returnCopper: net.references.map((name) => [
        name,
        copperHashes!.get(name),
      ]),
    }
  }

  override visualizeStage(): GraphicsObject {
    const copper = [...(this.state.copper ?? [])]
    return {
      polygons: copper.flatMap(([netName, { shapes }]) =>
        shapes.flatMap(({ layer, rings }) =>
          rings.map((points, ring) => ({
            points,
            fill: ring ? "white" : stageColors.copper,
            stroke: stageColors.covered,
            label: `${netName} ${layer}`,
            layer: `reference-${layer}`,
          })),
        ),
      ),
      circles: [
        ...copper.flatMap(([netName, { barrels }]) =>
          barrels.map((barrel) => ({
            center: barrel,
            radius: (barrel.diameterMm ?? 0.6) / 2,
            fill: stageColors.covered,
            label: `${netName} barrel ${barrel.layers.join("/")}`,
            layer: "reference-barrels",
          })),
        ),
        ...this.state.nets.flatMap((net) =>
          net.vias.map((via) => ({
            center: via,
            radius: (via.diameterMm ?? 0.6) / 2,
            fill: stageColors.clock,
            label: `${net.name} via ${via.layers.join("/")}`,
            layer: "clock",
          })),
        ),
      ],
      lines: clockNetLines(this.state.nets, false),
    }
  }
}
