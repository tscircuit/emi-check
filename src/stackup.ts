import { pcb_stackup } from "circuit-json"
import { failure } from "./emi-error"

export function readStackup(data: any) {
  const elements = Array.isArray(data)
    ? data
    : (data?.circuitJson ?? data?.soup)
  if (!Array.isArray(elements))
    throw failure("invalid_board", "Expected Circuit JSON")
  const boards = elements.filter((e) => e?.type === "pcb_board")
  const board = boards[0]
  if (boards.length !== 1 || !board.pcb_board_id)
    throw failure(
      "invalid_board",
      "Expected one PCB board with an ID",
      "pcb_board",
    )
  const stacks = elements.filter(
    (e) => e?.type === "pcb_stackup" && e.pcb_board_id === board.pcb_board_id,
  )
  if (!stacks.length)
    throw failure(
      "missing_stackup",
      "PCB stackup is required for EMI simulation.",
      "pcb_stackup",
    )
  if (stacks.length !== 1)
    throw failure(
      "invalid_stackup",
      "Supply exactly one stackup for the board",
      "pcb_stackup",
    )
  const parsed = pcb_stackup.safeParse(stacks[0])
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const path = issue.path
      .map((key) => (typeof key === "number" ? `[${key}]` : "." + key))
      .join("")
    throw failure(
      "invalid_stackup",
      `pcb_stackup${path}: ${issue.message}`,
      "pcb_stackup" + path,
    )
  }
  const { layers } = parsed.data
  let copper = 0
  let dielectric = false
  let lastDielectricPath = "pcb_stackup.layers"
  for (const [i, layer] of layers.entries()) {
    const path = `pcb_stackup.layers[${i}]`
    if (layer?.layer_type === "soldermask") continue
    if (layer.layer_type === "dielectric") {
      if (copper === 0)
        throw failure(
          "invalid_stackup",
          "Expected separated copper layers in board order",
          path,
        )
      dielectric = true
      lastDielectricPath = path
    } else {
      const expected =
        copper === 0
          ? "top"
          : copper === board.num_layers - 1
            ? "bottom"
            : "inner" + copper
      if (layer.layer !== expected || (copper && !dielectric))
        throw failure(
          "invalid_stackup",
          "Expected separated copper layers in board order",
          path,
        )
      copper++
      dielectric = false
    }
  }
  if (dielectric)
    throw failure(
      "invalid_stackup",
      "Expected separated copper layers in board order",
      lastDielectricPath,
    )
  if (copper < 2 || copper !== board.num_layers)
    throw failure(
      "invalid_stackup",
      "Stackup copper count must match the board",
      "pcb_stackup.layers",
    )
  return layers
}

export { checkMaterial } from "./check-material"
