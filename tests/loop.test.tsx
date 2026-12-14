import { expect, test } from "bun:test"
import { RootCircuit } from "tscircuit"
import LoopBoard from "../examples/loop/board"
test("loop coupon routes both probe contacts straight to the load", async () => {
  const circuit = new RootCircuit()
  circuit.add(<LoopBoard />)
  await circuit.renderUntilSettled()
  const elements = circuit.getCircuitJson()
  expect(elements.filter((e) => e.type.endsWith("_error"))).toHaveLength(0)
  const traces = elements.filter((e) => e.type === "pcb_trace")
  expect(traces).toHaveLength(2)
  const rows = new Set<number>()
  for (const { route } of traces) {
    if (route[0].route_type !== "wire") throw Error("Expected a wire")
    rows.add(route[0].y)
    expect(route).toHaveLength(2)
    expect(route[0]).toMatchObject({ x: -13, width: 0.6, layer: "top" })
    expect(route[1]).toMatchObject({
      x: 13,
      y: route[0].y,
      width: 0.6,
      layer: "top",
    })
  }
  expect(rows.size).toBe(2)
})
