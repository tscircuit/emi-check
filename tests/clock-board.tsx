import { Fragment } from "react"
import { RootCircuit } from "tscircuit"

const rectangle = (left: number, right: number) => [
  { x: left, y: -10.8 },
  { x: left, y: 10.8 },
  { x: right, y: 10.8 },
  { x: right, y: -10.8 },
]

type ReturnPlane = "solid" | "split" | "bridged" | "slot" | "isolated"

export default function ClockBoard({
  bad = false,
  unrelatedX = -10,
  noPlane = false,
  layerChange = false,
  stitched = false,
  planeEdgeMargin = 0.2,
  plane = (bad ? "split" : "solid") as ReturnPlane,
  rightViaX = 31.8,
} = {}) {
  const crystalX = bad ? -30 : 28
  const clockY = bad ? 9 : 2
  const slotOutline = [
    ...rectangle(-37.3, -6).slice(0, 2),
    { x: -6, y: 10.8 },
    { x: -6, y: 3 },
    { x: 6, y: 3 },
    { x: 6, y: 10.8 },
    ...rectangle(6, 37.3).slice(2),
  ]
  const clockFootprint = (
    <footprint>
      <smtpad
        shape="rect"
        width={0.6}
        height={0.5}
        pcbX={0}
        pcbY={1}
        portHints={["pin1"]}
      />
      <smtpad
        shape="rect"
        width={0.6}
        height={0.5}
        pcbX={0}
        pcbY={-1}
        portHints={["pin2"]}
      />
    </footprint>
  )
  const clockPath = [
    { x: 0, y: clockY },
    ...(layerChange
      ? [
          {
            x: 0.8,
            y: clockY,
            via: true as const,
            fromLayer: "top" as const,
            toLayer: "bottom" as const,
          },
          { x: 1.5, y: clockY },
          {
            x: 2.2,
            y: clockY,
            via: true as const,
            fromLayer: "bottom" as const,
            toLayer: "top" as const,
          },
        ]
      : []),
    { x: 31.2 - crystalX, y: clockY },
  ]
  return (
    <board width={75} height={22} pcbX={0} pcbY={0}>
      <chip
        name="U1"
        schX={4.5}
        schY={-0.62}
        pcbX={32}
        pcbY={0}
        pinLabels={{ pin1: "XIN", pin2: "XOUT", pin3: "GND" }}
        footprint={
          <footprint>
            <smtpad
              shape="rect"
              width={0.6}
              height={0.5}
              pcbX={-0.8}
              pcbY={1}
              portHints={["pin1"]}
            />
            <smtpad
              shape="rect"
              width={0.6}
              height={0.5}
              pcbX={-0.8}
              pcbY={-1}
              portHints={["pin2"]}
            />
            <smtpad
              shape="rect"
              width={0.6}
              height={0.5}
              pcbX={0.8}
              pcbY={0}
              portHints={["pin3"]}
            />
          </footprint>
        }
      />
      {layerChange ? (
        <chip
          name="X1"
          schX={0}
          schY={-0.62}
          pcbX={crystalX}
          pcbY={0}
          footprint={clockFootprint}
        />
      ) : (
        <crystal
          name="X1"
          schX={0}
          schY={-0.62}
          frequency="25MHz"
          loadCapacitance="18pF"
          maxTraceLength={100}
          pcbX={crystalX}
          pcbY={0}
          footprint={clockFootprint}
        />
      )}
      <capacitor
        name="C1"
        schX={-1.65}
        schY={-0.92}
        schRotation={90}
        footprint="0402"
        capacitance="18pF"
        pcbX={crystalX - 2}
        pcbY={2.5}
      />
      <capacitor
        name="C2"
        schX={1.65}
        schY={-0.92}
        schRotation={90}
        footprint="0402"
        capacitance="18pF"
        pcbX={crystalX - 2}
        pcbY={-2.5}
      />
      <resistor
        name="R1"
        schX={3}
        schY={-2}
        footprint="0402"
        resistance="1k"
        pcbX={unrelatedX}
        pcbY={-3}
      />
      <trace
        name="XIN"
        maxLength={100}
        maxViaCount={2}
        from="X1.pin1"
        to="U1.XIN"
        pcbPath={clockPath}
      />
      <trace
        name="XOUT"
        maxLength={100}
        from="X1.pin2"
        to="U1.XOUT"
        pcbPath={[
          { x: 0, y: -2 },
          { x: 31.2 - crystalX, y: -2 },
        ]}
      />
      <trace from="X1.pin1" to="C1.pin2" />
      <trace from="X1.pin2" to="C2.pin2" />
      <trace from="C1.pin1" to="net.GND" />
      <trace from="C2.pin1" to="net.GND" />
      {plane !== "isolated" && <trace from="U1.GND" to="net.GND" />}
      {/* Stitch both bottom pours onto the top GND runs between the load caps and IC. */}
      <via
        name="G1"
        pcbX={crystalX - 2.51}
        pcbY={0}
        fromLayer="top"
        toLayer="bottom"
        connectsTo="net.GND"
      />
      <via
        name="G2"
        pcbX={rightViaX}
        pcbY={0}
        fromLayer="top"
        toLayer="bottom"
        connectsTo="net.GND"
      />
      {stitched && (
        <via
          name="G3"
          pcbX={crystalX + 1.5}
          pcbY={clockY + 1}
          fromLayer="top"
          toLayer="bottom"
          connectsTo="net.GND"
        />
      )}
      {plane === "bridged" &&
        [5.75, -4.75].map((y, i) => {
          const name = "BR" + (i + 1)
          return (
            <Fragment key={name}>
              <chip
                name={name}
                pcbX={0}
                pcbY={y}
                schX={6.5}
                schY={-3.5 - i * 2}
                footprint={
                  <footprint>
                    <platedhole
                      shape="circle"
                      pcbX={-6.8}
                      pcbY={0}
                      outerDiameter={0.6}
                      holeDiameter={0.3}
                      portHints={["pin1"]}
                    />
                    <platedhole
                      shape="circle"
                      pcbX={6.8}
                      pcbY={0}
                      outerDiameter={0.6}
                      holeDiameter={0.3}
                      portHints={["pin2"]}
                    />
                  </footprint>
                }
              />
              <trace
                from={name + ".pin1"}
                to={name + ".pin2"}
                thickness={0.3}
                pcbPath={[{ x: 0, y: 0 }]}
              />
              <trace from={name + ".pin1"} to="net.GND" />
            </Fragment>
          )
        })}
      {!noPlane &&
        (plane === "solid" ? (
          <copperpour
            layer="bottom"
            connectsTo="net.GND"
            boardEdgeMargin={planeEdgeMargin}
          />
        ) : plane === "slot" ? (
          <copperpour
            layer="bottom"
            connectsTo="net.GND"
            outline={slotOutline}
          />
        ) : (
          <>
            <copperpour
              layer="bottom"
              connectsTo="net.GND"
              outline={rectangle(-37.3, -6)}
            />
            <copperpour
              layer="bottom"
              connectsTo="net.GND"
              outline={rectangle(6, 37.3)}
            />
          </>
        ))}
    </board>
  )
}

export async function makeClockBoard(
  options: Parameters<typeof ClockBoard>[0] = {},
) {
  const circuit = new RootCircuit()
  circuit.add(<ClockBoard {...options} />)
  await circuit.renderUntilSettled()
  return circuit.getCircuitJson()
}
