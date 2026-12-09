import type { CircuitJson } from "circuit-json"
import { boardPanel } from "./svg-board"
import { svgDocument } from "./svg-elements"
import { spectrumPanel } from "./svg-spectrum"
import type { EmiReport } from "./types"

export function renderBoardSvg(circuitJson: CircuitJson, report: EmiReport) {
  const { body, height } = boardPanel(circuitJson, report)
  return svgDocument({ body, height, title: "Radiated EMI board view" })
}

export function renderSpectrumSvg(report: EmiReport, net = report.nets[0]) {
  const { body, height } = spectrumPanel(report, net)
  return svgDocument({ body, height, title: "Radiated EMI spectrum" })
}

export function renderSvg(circuitJson: CircuitJson, report: EmiReport) {
  const board = boardPanel(circuitJson, report)
  const chart = spectrumPanel(report, report.nets[0])
  return svgDocument({
    body:
      board.body +
      `\n<g transform="translate(0,${board.height})">${chart.body}</g>`,
    height: board.height + chart.height,
    title: "Radiated EMI board and spectrum",
  })
}
