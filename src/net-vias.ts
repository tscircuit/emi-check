import { distance } from "@tscircuit/math-utils"
import type { LayerRef } from "circuit-json"
import type { ConnectedNet } from "./connectivity"
import type { ReferenceCopper, ReferenceNetName } from "./copper"
import { viaGeometry, type TraceGeometry } from "./geometry"
import type { resolveOptions } from "./options"

export function collectNetVias(
  { net, traces }: { net: ConnectedNet; traces: TraceGeometry[] },
  {
    depth,
    copper,
    options,
  }: {
    depth: Map<LayerRef, number>
    copper: Map<ReferenceNetName, ReferenceCopper>
    options: ReturnType<typeof resolveOptions>
  },
) {
  const boardVias = net.pcbVias.map(viaGeometry)
  const routeVias = traces.flatMap((trace) => trace.vias)
  const vias = [...routeVias]
  for (const via of boardVias) {
    if (via.layers.length < 2) continue
    const ordered = via.layers.sort(
      (a, b) => (depth.get(a) ?? Infinity) - (depth.get(b) ?? Infinity),
    )
    const layers = [ordered[0], ordered.at(-1)!]
    if (
      !routeVias.some(
        (other) =>
          distance(via, other) < 1e-6 &&
          layers.every((layer) => other.layers.includes(layer)),
      )
    ) {
      vias.push({ ...via, layers })
    }
  }
  const stitching = new Map<ReferenceNetName, typeof vias>()
  for (const via of vias) {
    const [from, to] = via.layers.map((layer) => options.references[layer])
    const key = from?.netName.toLowerCase()
    if (
      !from ||
      !key ||
      !to ||
      key !== to.netName.toLowerCase() ||
      from.layer === to.layer ||
      stitching.has(key)
    )
      continue
    const nearby = copper
      .get(key)!
      .barrels.filter((barrel) =>
        vias.some((via) => distance(via, barrel) <= options.stitchingViaMm),
      )
    stitching.set(key, nearby)
  }
  return { vias, stitching }
}
