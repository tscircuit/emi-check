import type { ReturnPoint } from "../types"
import type { ReturnPathSearch } from "./types"

export function finishReturnPathSearch(search: ReturnPathSearch) {
  const route: ReturnPoint[] = []
  for (let next = search.bestEnd; next !== -1; next = search.previous[next])
    route.push(search.points[next])
  search.path = route.reverse()
}
