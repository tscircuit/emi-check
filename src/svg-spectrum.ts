import { limits } from "./emission"
import {
  circle,
  fmt,
  grid,
  label,
  line,
  muted,
  panel,
  rect,
  signed,
} from "./svg-elements"
import type { EmiNetReport, EmiReport } from "./types"

const standardColors = {
  "fcc-b": "#a64024",
  "fcc-a": "#ce7e20",
  "cispr-b": "#643f97",
  "cispr-a": "#a167b4",
}
const fieldColors = ["#066b8b", "#158359"]

function frequencyX(
  frequencyMHz: number,
  {
    left,
    right,
    minMHz,
    maxMHz,
  }: {
    left: number
    right: number
    minMHz: number
    maxMHz: number
  },
) {
  return (
    left +
    ((right - left) * Math.log(frequencyMHz / minMHz)) /
      Math.log(maxMHz / minMHz)
  )
}

function levelY(
  level: number,
  {
    top,
    bottom,
    low,
    high,
  }: {
    top: number
    bottom: number
    low: number
    high: number
  },
) {
  return bottom - ((bottom - top) * (level - low)) / (high - low)
}

export function spectrumPanel(report: EmiReport, net?: EmiNetReport) {
  const title = label(
    { x: 32, y: 33, text: net ? `Spectrum · ${net.name}` : "Spectrum" },
    'font-size="21" font-weight="700"',
  )
  const harmonics = net?.harmonics ?? []
  if (!harmonics.length)
    return {
      body:
        title +
        label(
          {
            x: 32,
            y: 61,
            text: "No harmonics in the analyzed frequency range.",
          },
          `fill="${muted}"`,
        ),
      height: 85,
    }
  const standards = limits.filter(({ id }) => report.standards.includes(id))
  const minMHz = Math.min(30, harmonics[0].frequencyHz / 1e6)
  const maxMHz = Math.max(31, harmonics.at(-1)!.frequencyHz / 1e6)
  const bands = standards.flatMap((standard) =>
    standard.bands
      .map(([from, to, level]) => ({
        id: standard.id,
        from: Math.max(from, minMHz),
        to: Math.min(to ?? maxMHz, maxMHz),
        level,
      }))
      .filter(({ from, to }) => from <= to),
  )
  const levels = [
    ...bands.map(({ level }) => level),
    ...harmonics.flatMap(({ fields }) =>
      fields.flatMap(({ totalDbuvM }) => totalDbuvM ?? []),
    ),
  ]
  const high =
    Math.ceil(
      levels.reduce((extreme, level) => Math.max(extreme, level), 50) / 10,
    ) *
      10 +
    10
  const low = Math.max(
    high - 110,
    Math.floor(
      levels.reduce((extreme, level) => Math.min(extreme, level), 10) / 10,
    ) *
      10 -
      10,
  )
  const left = 78
  const right = 882
  const top = 96
  const bottom = 365
  const frequencyAxis = { left, right, minMHz, maxMHz }
  const fieldAxis = { top, bottom, low, high }
  const ticks = new Set<number>([minMHz, maxMHz])
  for (
    let power = Math.floor(Math.log10(minMHz));
    power <= Math.ceil(Math.log10(maxMHz));
    power++
  ) {
    for (const multiple of [1, 2, 5]) {
      const f = multiple * 10 ** power
      if (
        f > minMHz &&
        f < maxMHz &&
        frequencyX(f, frequencyAxis) - frequencyX(minMHz, frequencyAxis) > 52 &&
        frequencyX(maxMHz, frequencyAxis) - frequencyX(f, frequencyAxis) > 52
      )
        ticks.add(f)
    }
  }
  const distanceSeries = harmonics[0].fields.map(({ distanceM }) => distanceM)
  const body = [
    title,
    label(
      {
        x: 32,
        y: 56,
        text: net?.worstMargin
          ? `Tightest margin ${signed(net.worstMargin.marginDb)} dB · ${fmt(net.worstMargin.frequencyHz / 1e6)} MHz · ${net.worstMargin.standard.toUpperCase()}`
          : "No comparable harmonic",
      },
      `fill="${muted}"`,
    ),
    label(
      { x: left, y: 85, text: "Field strength (dBµV/m)" },
      `fill="${muted}"`,
    ),
    rect(
      { x: left, y: top, width: right - left, height: bottom - top },
      `fill="${panel}" stroke="${grid}"`,
    ),
  ]
  for (let level = low; level <= high; level += 10) {
    const y = levelY(level, fieldAxis)
    body.push(
      line({ from: { x: left, y }, to: { x: right, y } }, `stroke="${grid}"`),
      label(
        { x: left - 9, y: y + 4, text: String(level) },
        `text-anchor="end" fill="${muted}" font-size="11"`,
      ),
    )
  }
  for (const f of [...ticks].sort((a, b) => a - b)) {
    const x = frequencyX(f, frequencyAxis)
    body.push(
      line({ from: { x, y: top }, to: { x, y: bottom } }, `stroke="${grid}"`),
      label(
        { x, y: bottom + 17, text: Number(f.toPrecision(4)).toString() },
        `text-anchor="middle" fill="${muted}" font-size="11"`,
      ),
    )
  }
  for (const harmonic of harmonics) {
    for (const [index, field] of harmonic.fields.entries()) {
      const level = field.totalDbuvM
      if (level === null || level < low) continue
      const x = frequencyX(harmonic.frequencyHz / 1e6, frequencyAxis)
      const y = levelY(level, fieldAxis)
      const color = fieldColors[index]
      body.push(`<g><title>${fmt(harmonic.frequencyHz / 1e6)} MHz · ${level.toFixed(1)} dBµV/m at ${field.distanceM} m</title>
        ${line({ from: { x, y }, to: { x, y: bottom } }, `stroke="${color}" stroke-opacity=".37"`)}
        ${circle({ x, y, radius: 2.4 }, `fill="${color}"`)}</g>`)
    }
  }
  for (const [index, standard] of standards.entries()) {
    const color = standardColors[standard.id]
    const keyX = 78 + (distanceSeries.length + index) * 130
    const style = `stroke="${color}" stroke-width="1.8" stroke-dasharray="5 3"`
    for (const band of bands.filter(({ id }) => id === standard.id)) {
      if (band.level < low) continue
      const y = levelY(band.level, fieldAxis)
      body.push(
        line(
          {
            from: { x: frequencyX(band.from, frequencyAxis), y },
            to: { x: frequencyX(band.to, frequencyAxis), y },
          },
          style,
        ),
      )
    }
    body.push(
      line({ from: { x: keyX, y: 428 }, to: { x: keyX + 16, y: 428 } }, style),
      label({
        x: keyX + 22,
        y: 432,
        text: `${standard.label} · ${standard.distanceM} m`,
      }),
    )
  }
  for (const [index, distance] of distanceSeries.entries()) {
    const keyX = 78 + index * 130
    body.push(
      circle(
        { x: keyX + 5, y: 428, radius: 3 },
        `fill="${fieldColors[index]}"`,
      ),
      label({ x: keyX + 15, y: 432, text: `Estimate · ${distance} m` }),
    )
  }
  body.push(
    label(
      {
        x: (left + right) / 2,
        y: bottom + 36,
        text: "Frequency (MHz, log scale)",
      },
      'text-anchor="middle"',
    ),
  )
  body.push(
    label(
      {
        x: left,
        y: 459,
        text: "Analytic estimate for ranking · Low-level points may fall below the chart",
      },
      `fill="${muted}" font-size="11"`,
    ),
  )
  return { body: body.join("\n"), height: 478 }
}
