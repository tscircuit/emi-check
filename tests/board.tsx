import { RootCircuit } from "tscircuit"

export async function makeBoard() {
  const circuit = new RootCircuit()
  circuit.add(
    <board width="16mm" height="10mm">
      <capacitor
        name="C1"
        capacitance="10pF"
        footprint="0603"
        pcbX={-3}
        pcbY={0}
      />
      <capacitor
        name="C2"
        capacitance="10pF"
        footprint="0603"
        pcbX={3}
        pcbY={0}
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  return circuit.getCircuitJson()
}
