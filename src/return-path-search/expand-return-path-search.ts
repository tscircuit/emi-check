import { tolerance } from "../return-coverage"
import { finishReturnPathSearch } from "./finish-return-path-search"
import { isVisible } from "./is-visible"
import { spatialLength } from "./spatial-length"
import type { ReturnPathSearch } from "./types"

/** Expands the lowest-cost open vertex of an A* search over the reference-copper visibility graph. */
export function expandReturnPathSearch(search: ReturnPathSearch) {
  if (search.path) return
  const { ctx, points, nodeCount, endIndex, costs, previous, pending, end } =
    search
  let current = -1
  let best = Infinity
  for (const [index, score] of pending) {
    if (score < best) {
      best = score
      current = index
    }
  }
  if (!pending.size || best >= search.bestCost) {
    finishReturnPathSearch(search)
    return
  }
  pending.delete(current)
  const from = points[current]
  if (current >= endIndex) {
    search.bestEnd = current
    search.bestCost = best
    return
  }
  const { vertical, visibility } = ctx.graph!
  for (const [index, to] of points.entries()) {
    if (index === current || (index >= nodeCount && index < endIndex)) continue
    const candidate =
      costs[current] + spatialLength({ a: from, b: to }, ctx.depths)
    if (candidate >= costs[index] - tolerance) continue
    if (from.layer === to.layer) {
      const low = Math.min(current, index),
        high = Math.max(current, index)
      if (high < nodeCount && !visibility.has(low))
        visibility.set(low, new Map())
      const cache = high < nodeCount ? visibility.get(low) : undefined
      let connected = cache?.get(high)
      if (connected === undefined) {
        connected = isVisible({ a: from, b: to }, ctx.byLayer)
        cache?.set(high, connected)
      }
      if (!connected) continue
    } else if (!vertical.get(current)?.has(index)) continue
    costs[index] = candidate
    previous[index] = current
    pending.set(index, candidate + spatialLength({ a: to, b: end }, ctx.depths))
  }
}
