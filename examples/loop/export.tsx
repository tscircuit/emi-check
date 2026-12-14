import { RootCircuit } from "tscircuit"
import LoopBoard from "./board"
const circuit = new RootCircuit()
circuit.add(<LoopBoard />)
await circuit.renderUntilSettled()
await Bun.write("loop.circuit.json", JSON.stringify(circuit.getCircuitJson()))
