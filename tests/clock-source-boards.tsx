import { RootCircuit } from "tscircuit"

export async function makeCmosNetBoard() {
  const circuit = new RootCircuit()
  circuit.add(
    <board width={32} height={18}>
      <chip name="U1" footprint="soic8" pcbX={-8} pcbY={0} />
      <chip name="U2" footprint="soic8" pcbX={8} pcbY={0} />
      <trace from="U1.pin1" to="net.SYS_CLK" />
      <trace from="U2.pin1" to="net.SYS_CLK" />
    </board>,
  )
  await circuit.renderUntilSettled()
  return circuit.getCircuitJson()
}

export async function makeSharedClockBoard() {
  const circuit = new RootCircuit()
  circuit.add(
    <board width={24} height={18}>
      <crystal
        name="X1"
        frequency="25MHz"
        loadCapacitance="18pF"
        maxTraceLength={40}
        footprint="0402"
        pcbX={-7}
      />
      <crystal
        name="X2"
        frequency="10MHz"
        loadCapacitance="18pF"
        maxTraceLength={40}
        footprint="0402"
        pcbY={5}
      />
      <chip name="U1" footprint="soic8" pcbX={7} />
      <trace name="XIN" from="X1.pin1" to="U1.pin1" />
      <trace name="XOUT" from="X1.pin2" to="U1.pin2" />
      <trace from="X2.pin1" to="X1.pin1" />
    </board>,
  )
  await circuit.renderUntilSettled()
  return circuit.getCircuitJson()
}
