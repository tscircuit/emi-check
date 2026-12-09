import { Fragment } from "react"
import { RootCircuit } from "tscircuit"

const pads = (ys: number[]) => (
  <footprint>
    {ys.map((y, i) => (
      <Fragment key={i}>
        <smtpad
          shape="rect"
          width={0.3}
          height={0.3}
          pcbX={0}
          pcbY={y}
          portHints={["pin" + (i + 1)]}
        />
      </Fragment>
    ))}
  </footprint>
)

export function SignalBoard({
  detour = 0,
  clockGap = 0.3,
  noPlane = false,
} = {}) {
  return (
    <board routeRemaining={false} width={52} height={24} layers={4}>
      <chip name="U1" pcbX={-20} pcbY={0} footprint={pads([2, 0, -0.4])} />
      <chip name="U2" pcbX={15} pcbY={2} footprint={pads([0])} />
      <connector
        name="J1"
        pcbX={22}
        pcbY={0}
        pinCount={2}
        footprint={pads([0, -0.4])}
      />
      <trace
        name="CLK"
        thickness={0.15}
        from="U1.pin1"
        to="U2.pin1"
        pcbPath={[
          { x: 3, y: clockGap + 0.15 },
          { x: 14, y: clockGap + 0.15 },
          { x: 33, y: clockGap + 0.15 },
        ]}
      />
      <trace
        name="DP"
        thickness={0.15}
        from="J1.pin1"
        to="U1.pin2"
        pcbPath={[{ x: -15, y: 0 }]}
      />
      <trace
        name="DN"
        thickness={0.15}
        from="U1.pin3"
        to="J1.pin2"
        pcbPath={[
          { x: 17, y: -0.4 },
          { x: 17, y: -0.4 - detour },
          { x: 24, y: -0.4 - detour },
          { x: 24, y: -0.4 },
        ]}
      />
      <differentialpair
        name="DATA"
        positiveConnection="DP"
        negativeConnection="DN"
        pcbTraceGap={0.25}
        maxLengthSkew={0.5}
        maxUncoupledLength={2}
      />
      <net name="GND" isGroundNet />
      <via
        connectsTo="net.GND"
        pcbX={-23}
        pcbY={6}
        fromLayer="top"
        toLayer="inner1"
      />
      {!noPlane && <copperpour layer="inner1" connectsTo="net.GND" />}
    </board>
  )
}

export function PowerBoard({
  capX = 2,
  noCap = false,
  groundVias = false,
  notch = false,
} = {}) {
  return (
    <board width={105} height={55} layers={4}>
      <chip
        name="U1"
        pcbX={0}
        pcbY={0}
        footprint={pads([0, -1, 2])}
        pinLabels={{ pin1: "VDD", pin2: "GND", pin3: "CLK" }}
        pinAttributes={{ VDD: { requiresPower: true } }}
      />
      <chip name="U2" pcbX={-8} pcbY={2} footprint={pads([0])} />
      <trace
        name="CLK"
        from="U1.CLK"
        to="U2.pin1"
        pcbPath={[{ x: -4, y: 2 }]}
      />
      <net name="VDD" isPowerNet />
      <net name="GND" isGroundNet />
      <trace from="U1.VDD" to="net.VDD" />
      <trace from="U1.GND" to="net.GND" />
      {noCap ? (
        <connector
          name="J2"
          pinCount={2}
          pcbX={capX}
          pcbY={0}
          footprint={pads([0, -1])}
        />
      ) : (
        <capacitor
          name="C1"
          capacitance="100nF"
          pcbX={capX}
          pcbY={0}
          footprint={pads([0, -1])}
        />
      )}
      <trace
        from="U1.VDD"
        to={noCap ? "J2.pin1" : "C1.pin1"}
        maxLength={40}
        thickness={0.3}
        pcbPath={[{ x: capX / 2, y: 0 }]}
      />
      <trace
        from="U1.GND"
        to={noCap ? "J2.pin2" : "C1.pin2"}
        maxLength={40}
        thickness={0.3}
        pcbPath={
          groundVias
            ? [
                {
                  x: 0.6,
                  y: -1,
                  via: true,
                  fromLayer: "top",
                  toLayer: "bottom",
                },
                { x: capX / 2, y: -1 },
                {
                  x: capX - 0.6,
                  y: -1,
                  via: true,
                  fromLayer: "bottom",
                  toLayer: "top",
                },
              ]
            : [{ x: capX / 2, y: -1 }]
        }
      />
      {!groundVias && (
        <via
          pcbX={0.8}
          pcbY={-1}
          connectsTo="net.GND"
          fromLayer="top"
          toLayer="inner1"
        />
      )}
      <via
        pcbX={0.8}
        pcbY={0}
        connectsTo="net.VDD"
        fromLayer="top"
        toLayer="inner2"
      />
      <copperpour layer="inner1" connectsTo="net.GND" boardEdgeMargin={0.5} />
      <copperpour
        layer="inner2"
        connectsTo="net.VDD"
        outline={[
          { x: -50, y: -25 },
          { x: -50, y: 25 },
          { x: 50, y: 25 },
          ...(notch
            ? [
                { x: 50, y: 5 },
                { x: 20, y: 5 },
                { x: 20, y: -5 },
                { x: 50, y: -5 },
              ]
            : []),
          { x: 50, y: -25 },
        ]}
      />
    </board>
  )
}

export async function renderBoard(element: React.ReactElement) {
  const circuit = new RootCircuit()
  circuit.add(element)
  await circuit.renderUntilSettled()
  return circuit.getCircuitJson()
}
