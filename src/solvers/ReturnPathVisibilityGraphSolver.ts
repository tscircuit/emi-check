import { expandReturnPathSearch } from "../return-path-search/expand-return-path-search"
import type { ReturnPathSearch } from "../return-path-search/types"
import type { ReturnRun } from "./EmiAnalysisState"
import { EmiStageSolver } from "./EmiStageSolver"
import type { GraphicsObject, Line, Point } from "graphics-debug"
import { stageColors } from "./visualize-board"

/** Finds each uncovered run's shortest return detour by A* over a multilayer visibility graph of reference copper, advancing the open search by one vertex expansion per step. */
export class ReturnPathVisibilityGraphSolver extends EmiStageSolver {
  pendingRuns: ReturnRun[] = []
  runIndex = 0
  activeRun?: ReturnRun
  activeSearch?: ReturnPathSearch

  override _setup() {
    this.pendingRuns = this.state.nets.flatMap((net) =>
      net.report
        ? []
        : net.traces.flatMap(({ runs }) =>
            runs.filter(
              ({ covered, layer }) =>
                !covered || !this.state.options.references[layer],
            ),
          ),
    )
  }

  override _step() {
    if (this.activeRun && this.activeSearch) {
      expandReturnPathSearch(this.activeSearch)
      if (this.activeSearch.path) {
        this.activeRun.returnPoints = this.activeSearch.path
        this.activeRun = this.activeSearch = undefined
      }
      return
    }
    const run = this.pendingRuns[this.runIndex++]
    if (!run) {
      this.solved = true
      return
    }
    const { options, returnSolvers } = this.state
    const reference = options.references[run.layer]
    const solver =
      reference && returnSolvers.get(reference.netName.toLowerCase())
    if (!reference || !solver) {
      run.returnPoints = []
      return
    }
    const search = solver.begin({
      layer: reference.layer,
      start: run.points[0],
      end: run.points.at(-1)!,
      searchMm: options.returnSearchMm,
    })
    if (search.path) {
      run.returnPoints = search.path
      return
    }
    this.activeRun = run
    this.activeSearch = search
  }

  override visualizeStage(): GraphicsObject {
    const runs = this.state.nets.flatMap(({ traces }) =>
      traces.flatMap(({ runs }) => runs),
    )
    const lines: Line[] = runs.flatMap(({ returnPoints }) =>
      returnPoints?.length
        ? [
            {
              points: returnPoints,
              strokeColor: stageColors.returnPath,
              strokeWidth: 0.3,
              strokeDash: "0.6 0.4",
              label: "shortest modeled return path",
              layer: "return",
            },
          ]
        : [],
    )
    const points: Point[] = runs.flatMap(({ returnPoints = [] }) =>
      returnPoints
        .filter(
          (point, i) => i > 0 && point.layer !== returnPoints[i - 1].layer,
        )
        .map(({ x, y, layer }) => ({
          x,
          y,
          color: stageColors.returnPath,
          label: `return moves to ${layer}`,
          layer: "return",
        })),
    )
    const search = this.activeSearch
    if (this.activeRun)
      lines.push({
        points: this.activeRun.points,
        strokeColor: stageColors.uncovered,
        strokeWidth: 0.4,
        label: "searching a return for this run",
        layer: "search",
      })
    for (const [index, point] of search?.points.entries() ?? []) {
      if (!search || !Number.isFinite(search.costs[index])) continue
      const frontier = search.pending.has(index)
      points.push({
        x: point.x,
        y: point.y,
        color: frontier ? stageColors.frontier : stageColors.explored,
        label: `${frontier ? "frontier" : "explored"} ${point.layer}, ${search.costs[index].toFixed(1)} mm from start`,
        layer: "search",
      })
      const previous = search.previous[index]
      if (previous >= 0)
        lines.push({
          points: [search.points[previous], point],
          strokeColor: stageColors.explored,
          strokeWidth: 0.08,
          layer: "search",
        })
    }
    return { lines, points }
  }
}
