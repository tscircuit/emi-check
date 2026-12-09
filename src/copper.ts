import { distance } from "@tscircuit/math-utils"
import type { CircuitJson, LayerRef, Point, SourceNet } from "circuit-json"
import { canonicalJson } from "./cache"
import { type ConnectedNet, type connect, isGround } from "./connectivity"
import {
  between,
  bounds,
  pourRings,
  traceGeometry,
  viaGeometry,
  type Transition,
} from "./geometry"
import type { resolveOptions } from "./options"
import { padOutline, roundedRectangle, worldPoint } from "./copper-outline"

export interface Copper {
  layer: LayerRef
  rings: Point[][]
  box: ReturnType<typeof bounds>
}

export type ReferenceNetName = SourceNet["name"]

export interface ReferenceCopper {
  shapes: Copper[]
  barrels: Transition[]
}

function canonicalOrder<T>(items: T[]): T[] {
  const keyed = new Map(items.map((item) => [canonicalJson(item), item]))
  return [...keyed.keys()].sort().map((key) => keyed.get(key)!)
}

type CopperStackup = Pick<ReturnType<typeof resolveOptions>, "layers"> & {
  depths: Map<LayerRef, number>
}

function referenceNames(
  net: ConnectedNet,
  {
    names,
    groundNet,
  }: { names: Set<ReferenceNetName>; groundNet: ReferenceNetName },
) {
  const matches = new Set(
    net.nets
      .map(({ name }) => name.toLowerCase())
      .filter((name) => names.has(name)),
  )
  if (isGround(net, groundNet)) matches.add(groundNet.toLowerCase())
  return matches
}

function addShape(
  {
    copper,
    layer,
    rings,
  }: { copper: ReferenceCopper; layer: LayerRef; rings: Point[][] },
  depths: CopperStackup["depths"],
) {
  if (depths.has(layer) && rings[0]?.length >= 3)
    copper.shapes.push({ layer, rings, box: bounds(rings[0]) })
}

function addBarrel(
  {
    copper,
    transition,
    land,
    innerLand = land,
  }: {
    copper: ReferenceCopper
    transition: Transition
    land: Point[]
    innerLand?: Point[]
  },
  { layers: stackupLayers, depths }: CopperStackup,
) {
  const indices = transition.layers.flatMap((layer) => depths.get(layer) ?? [])
  if (indices.length < 2) return
  const layers = stackupLayers
    .slice(Math.min(...indices), Math.max(...indices) + 1)
    .map(({ layer }) => layer)
  for (const layer of layers) {
    addShape(
      {
        copper,
        layer,
        rings: [
          layer === layers[0] || layer === layers.at(-1) ? land : innerLand,
        ],
      },
      depths,
    )
  }
  copper.barrels.push({ ...transition, layers })
}

export function readCopper(
  circuit: CircuitJson,
  {
    connectivity,
    options,
  }: {
    connectivity: ReturnType<typeof connect>
    options: ReturnType<typeof resolveOptions>
  },
) {
  const references = new Map<ReferenceNetName, ReferenceCopper>()
  const depths = new Map(options.layers.map(({ layer }, i) => [layer, i]))
  const stackup = { layers: options.layers, depths }
  const names = new Set(
    [
      options.groundNet,
      ...Object.values(options.references).map(({ netName }) => netName),
    ].map((name) => name.toLowerCase()),
  )
  const referenceNets = { names, groundNet: options.groundNet }

  for (const name of names) references.set(name, { shapes: [], barrels: [] })
  for (const net of connectivity.all) {
    for (const name of referenceNames(net, referenceNets)) {
      const copper = references.get(name)!
      const traces = net.pcbTraces.map(traceGeometry)
      for (const { segments } of traces) {
        for (const { a, b, width, layer } of segments) {
          const ring = roundedRectangle({
            center: between({ a, b, fraction: 0.5 }),
            width: distance(a, b) + width,
            height: width,
            cornerRadius: width / 2,
            ccwRotationDegrees:
              (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
          })
          addShape({ copper, layer, rings: [ring] }, depths)
        }
      }
      const physicalVias = net.pcbVias.map(viaGeometry)
      const vias = [
        ...physicalVias,
        ...traces
          .flatMap(({ vias }) => vias)
          .filter(
            (via) =>
              !via.throughPad &&
              !physicalVias.some(
                (other) =>
                  distance(via, other) < 1e-6 &&
                  via.layers.every((layer) => other.layers.includes(layer)),
              ),
          ),
      ]
      for (const via of vias) {
        const diameter = via.diameterMm ?? 0.3
        const land = roundedRectangle({
          center: via,
          width: diameter,
          height: diameter,
          cornerRadius: Infinity,
        })
        addBarrel({ copper, transition: via, land }, stackup)
      }
    }
  }

  for (const element of circuit) {
    if (element.type === "pcb_copper_pour" && element.source_net_id) {
      const net = connectivity.fromSourceNet(element.source_net_id)
      if (!net) continue
      const [outer, ...holes] = pourRings(element)
      for (const name of referenceNames(net, referenceNets)) {
        addShape(
          {
            copper: references.get(name)!,
            layer: element.layer,
            rings: [outer, ...holes.filter((ring) => ring.length >= 3)],
          },
          depths,
        )
      }
    }
    if (element.type !== "pcb_smtpad" && element.type !== "pcb_plated_hole")
      continue
    const id =
      element.type === "pcb_smtpad"
        ? element.pcb_smtpad_id
        : element.pcb_plated_hole_id
    const net = connectivity.fromPcbPad(id, element.pcb_port_id)
    if (!net) continue
    for (const name of referenceNames(net, referenceNets)) {
      const copper = references.get(name)!
      const ring = padOutline(element)
      if (element.type === "pcb_smtpad") {
        addShape({ copper, layer: element.layer, rings: [ring] }, depths)
      } else {
        const { x, y, layers } = element
        const diameter =
          "hole_diameter" in element ? element.hole_diameter : undefined
        const width =
          diameter ??
          ("hole_width" in element ? element.hole_width : undefined) ??
          0.3
        const height =
          diameter ??
          ("hole_height" in element ? element.hole_height : undefined) ??
          width
        const padRotation =
          "ccw_rotation" in element ? element.ccw_rotation : undefined
        const hole =
          "hole_offset_x" in element
            ? worldPoint({
                center: element,
                local: { x: element.hole_offset_x, y: element.hole_offset_y },
                ccwRotationDegrees: padRotation,
              })
            : { x, y }
        const holeRotation =
          "hole_ccw_rotation" in element
            ? element.hole_ccw_rotation
            : padRotation
        // Through-hole land dimensions describe the external pads. Model the barrel at inner layers.
        const innerLand = roundedRectangle({
          center: hole,
          width,
          height,
          cornerRadius: Infinity,
          ccwRotationDegrees: holeRotation,
        })
        addBarrel(
          { copper, transition: { ...hole, layers }, land: ring, innerLand },
          stackup,
        )
      }
    }
  }
  for (const copper of references.values()) {
    copper.shapes = canonicalOrder(copper.shapes)
    copper.barrels = canonicalOrder(copper.barrels)
  }
  return references
}
