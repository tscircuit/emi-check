import { expandReturnPathSearch } from "../return-path-search/expand-return-path-search"
import type { ReturnPathSearch } from "../return-path-search/types"
import type { ReturnRun } from "./EmiAnalysisState"
import { EmiStageSolver } from "./EmiStageSolver"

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
}
