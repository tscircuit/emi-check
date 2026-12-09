import type { LayerRef, Point } from "circuit-json"
import type { ReturnPoint } from "./types"

export type VectorArea = { x: number; y: number; z: number }

export function addLoopArea(
  {
    signal,
    signalDepth,
    path,
    vectorArea,
  }: {
    signal: Point[]
    signalDepth: number
    path: ReturnPoint[]
    vectorArea: VectorArea
  },
  depths: Map<LayerRef, number>,
) {
  const origin = signal[0]
  const loop = [
    ...signal.map((p) => ({ ...p, z: signalDepth })),
    ...path
      .toReversed()
      .map(({ x, y, layer }) => ({ x, y, z: depths.get(layer)! })),
  ].map(({ x, y, z }) => ({
    x: x - origin.x,
    y: y - origin.y,
    z: z - signalDepth,
  }))
  for (const [i, a] of loop.entries()) {
    const b = loop[(i + 1) % loop.length]
    vectorArea.x += (a.y * b.z - a.z * b.y) / 2
    vectorArea.y += (a.z * b.x - a.x * b.z) / 2
    vectorArea.z += (a.x * b.y - a.y * b.x) / 2
  }
}
