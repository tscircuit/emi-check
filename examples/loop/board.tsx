export default function LoopBoard() {
  return (
    <board
      width="36mm"
      height="18mm"
      layers={2}
      thickness="1.6mm"
      material="fr4"
      fabricatorPreset="jlcpcb_standard"
    >
      <resistor
        name="R1"
        resistance="50ohm"
        footprint="1206"
        pcbX={-13}
        pcbY={0}
        pcbRotation={90}
        schX={-3}
        schRotation={90}
      />
      <resistor
        name="R2"
        resistance="50ohm"
        footprint="1206"
        pcbX={13}
        pcbY={0}
        pcbRotation={90}
        schX={3}
        schRotation={90}
      />
      <trace
        from=".R1 > .pin1"
        to=".R2 > .pin1"
        pcbPath={[]}
        thickness="0.6mm"
      />
      <trace
        from=".R1 > .pin2"
        to=".R2 > .pin2"
        pcbPath={[]}
        thickness="0.6mm"
      />
    </board>
  )
}
