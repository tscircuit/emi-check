import { microstrip, SPEED_OF_LIGHT } from "../emission"
import {
  between,
  boundaryDistance,
  distanceToCopper,
  pourRings,
  type Segment,
} from "../geometry"
import {
  joinsPads,
  nameOf,
  type ExplorationBoard,
  voltageSpectrum,
} from "./board"
import { length, longestUncoupled, overlap, straightRuns } from "./parallel"
import { cableScenarios } from "./cable"

function delay(board: ExplorationBoard, s: Segment) {
  const heightMm = board.options.references[s.layer]?.heightMm
  if (heightMm === undefined) return
  const { effectivePermittivity } = microstrip({
    widthMm: s.width,
    heightMm,
    relativePermittivity: board.options.er,
  })
  return Math.sqrt(effectivePermittivity) / (1000 * SPEED_OF_LIGHT)
}

function traceLength(route: Segment[]) {
  return route.reduce((sum, segment) => sum + length(segment), 0)
}

function traceDelay(route: Segment[], board: ExplorationBoard) {
  return route.reduce(
    (sum, segment) => sum + length(segment) * delay(board, segment)!,
    0,
  )
}

export function signalChecks(board: ExplorationBoard) {
  const { circuit, conn, options, config } = board
  const planes = circuit.pcb_copper_pour.list().flatMap((p) => {
    const net = p.source_net_id && conn.fromSourceNet(p.source_net_id)
    return net ? [{ layer: p.layer, net, rings: pourRings(p) }] : []
  })
  const netByTrace = new Map(
    conn.all.flatMap((n) =>
      n.traces.map((t) => [t.source_trace_id, n] as const),
    ),
  )
  const runs = new Map(
    conn.all.map((n) => [
      n,
      n.pcbTraces.flatMap((t) =>
        straightRuns(board.traces.get(t.pcb_trace_id)!.segments),
      ),
    ]),
  )
  const pairs = circuit.source_bus.list().flatMap((bus) => {
    const pair = bus.differential_pair
    if (!pair) return []
    return [
      {
        bus,
        pair,
        p: netByTrace.get(pair.positive_source_trace_id),
        n: netByTrace.get(pair.negative_source_trace_id),
      },
    ]
  })

  const crosstalk = []
  for (const { net, source, lines } of board.clocks) {
    for (const victim of conn.all) {
      if (net === victim || board.isGround(victim) || board.isPower(victim))
        continue
      if (
        pairs.some(
          (p) =>
            (p.p === net && p.n === victim) || (p.n === net && p.p === victim),
        )
      )
        continue
      const connectors = board.connectors(victim)
      for (const a of runs.get(net)!) {
        const h = options.references[a.layer]?.heightMm
        if (!h || (a.layer !== "top" && a.layer !== "bottom")) continue
        for (const b of runs.get(victim)!) {
          const run = overlap(a, b)
          if (!run || run.gapMm < 0 || run.gapMm >= 3 * h) continue
          const parallelMm = run.end - run.start
          if (parallelMm < (config.minParallelMm ?? 5)) continue
          const delayS = parallelMm * delay(board, a)!
          // Johnson/Graham geometry scaling, pessimistic prefactor K=1. D is centreline spacing.
          const kb = 1 / (1 + (run.centerMm / h) ** 2)
          const ref = options.references[a.layer]!
          const reference = planes.filter(
            (p) =>
              p.layer === ref.layer &&
              (p.net.names.includes(ref.netName) ||
                (ref.netName === options.groundNet && board.isGround(p.net))),
          )
          const steps = Math.ceil(parallelMm / options.sampleStepMm)
          let sampledReference = reference.length > 0
          let edgeClearance = Infinity
          for (let i = 0; i <= steps; i++) {
            const fraction = i / steps
            const driverPoint = between({
              ...a,
              fraction: (run.start + fraction * parallelMm) / length(a),
            })
            const victimPoint = {
              x: driverPoint.x + run.offsetX,
              y: driverPoint.y + run.offsetY,
            }
            edgeClearance = Math.min(
              edgeClearance,
              boundaryDistance(victimPoint, board.outline) - b.width / 2,
            )
            sampledReference &&= reference.some(
              (p) =>
                distanceToCopper(driverPoint, p.rings) < 1e-7 &&
                distanceToCopper(victimPoint, p.rings) < 1e-7,
            )
          }
          const edgeNoiseV =
            !sampledReference || source.kind === "crystal"
              ? null
              : source.amplitudeV *
                kb *
                Math.min(1, (2 * delayS) / source.riseTimeS)
          // Matched-line NEXT: kb * (Vin(t) - Vin(t - 2*Tpd)). Assume near-end noise reaches the cable.
          const cables = sampledReference
            ? cableScenarios(
                {
                  connectors,
                  lines,
                  transfer: (f) =>
                    2 * kb * Math.abs(Math.sin(2 * Math.PI * f * delayS)),
                },
                board,
              )
            : []
          crosstalk.push({
            aggressor: nameOf(net),
            victim: nameOf(victim),
            connectors,
            layer: a.layer,
            start: between({ ...a, fraction: run.start / length(a) }),
            parallelMm,
            gapMm: run.gapMm,
            heightMm: h,
            minVictimEdgeMm: Number.isFinite(edgeClearance)
              ? edgeClearance
              : null,
            delayS,
            kb,
            sampledReference,
            edgeNoiseV,
            cables,
          })
        }
      }
    }
  }

  const skippedPairs = []
  const differentialPairs = []
  for (const { bus, pair, p, n } of pairs) {
    const name = bus.name ?? bus.source_bus_id
    // Restrict skew to complete two-terminal planar routes. Summing a branched net would invent delay.
    if (
      !p ||
      !n ||
      n === p ||
      [p, n].some(
        (net) =>
          net.ports.length !== 2 ||
          net.pcbTraces.length !== 1 ||
          !joinsPads({
            trace: net.pcbTraces[0],
            a: board.pads.get(net.ports[0].source_port_id),
            b: board.pads.get(net.ports[1].source_port_id),
          }) ||
          !runs.get(net)?.length ||
          net.pcbTraces[0].route.some(
            (q) =>
              q.route_type !== "wire" || q.layer !== runs.get(net)![0].layer,
          ) ||
          runs
            .get(net)!
            .some(
              (s) =>
                (s.layer !== "top" && s.layer !== "bottom") ||
                delay(board, s) === undefined,
            ),
      )
    ) {
      skippedPairs.push({
        name,
        reason: "Requires one routed, two-terminal outer-layer wire per leg",
      })
      continue
    }
    const positive = runs.get(p)!,
      negative = runs.get(n)!
    const positiveMm = traceLength(positive),
      negativeMm = traceLength(negative)
    const skewMm = Math.abs(positiveMm - negativeMm),
      skewS = Math.abs(
        traceDelay(positive, board) - traceDelay(negative, board),
      )
    const uncoupledMm =
      pair.trace_gap === undefined
        ? null
        : Math.max(
            longestUncoupled({
              route: positive,
              partner: negative,
              gapMm: pair.trace_gap,
            }),
            longestUncoupled({
              route: negative,
              partner: positive,
              gapMm: pair.trace_gap,
            }),
          )
    const wave =
      config.differentialPairs?.[bus.source_bus_id] ??
      config.differentialPairs?.[name]
    const connectors = board
      .connectors(p)
      .filter((c) => board.connectors(n).includes(c))
    // Vcm=(Vp+Vn)/2. For equal opposite legs delayed by dt, |Vcm/Vdiff,ideal|=|sin(pi*f*dt)|/2.
    const cables = wave
      ? cableScenarios(
          {
            connectors,
            lines: voltageSpectrum({ waveform: wave }, options),
            transfer: (f) => Math.abs(Math.sin(Math.PI * f * skewS)) / 2,
          },
          board,
        )
      : []
    differentialPairs.push({
      name,
      positiveMm,
      negativeMm,
      skewMm,
      skewS,
      uncoupledMm,
      connectors,
      exceedsLengthSkew:
        bus.max_length_skew === undefined
          ? null
          : skewMm > bus.max_length_skew + 1e-7,
      exceedsUncoupledLength:
        pair.max_uncoupled_length === undefined || uncoupledMm === null
          ? null
          : uncoupledMm > pair.max_uncoupled_length + 1e-7,
      edgeCommonModeV: wave
        ? (wave.amplitudeV * Math.min(1, skewS / wave.riseTimeS)) / 4
        : null,
      cables,
    })
  }
  return { crosstalk, differentialPairs, skippedPairs }
}
