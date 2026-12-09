import type { Point } from "circuit-json"

const width = 920
export const ink = "#18273b"
export const muted = "#58697c"
export const grid = "#dce4ed"
export const panel = "#f5f8fc"
export const fmt = (number: number) => Number(number.toFixed(3))
export const escape = (text: string) =>
  text.replace(
    /[<>&"']/g,
    (c) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        '"': "&quot;",
        "'": "&apos;",
      })[c]!,
  )
export const label = ({ x, y, text }: Point & { text: string }, attrs = "") =>
  `<text x="${fmt(x)}" y="${fmt(y)}" ${attrs}>${escape(text)}</text>`
export const line = ({ from, to }: { from: Point; to: Point }, attrs = "") =>
  `<line x1="${fmt(from.x)}" y1="${fmt(from.y)}" x2="${fmt(to.x)}" y2="${fmt(to.y)}" ${attrs}/>`
export const circle = (
  { x, y, radius }: Point & { radius: number },
  attrs = "",
) => `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${radius}" ${attrs}/>`
export const rect = (
  { x, y, width, height }: Point & { width: number; height: number },
  attrs = "",
) =>
  `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(width)}" height="${fmt(height)}" ${attrs}/>`
export const signed = (margin: number) =>
  (margin > 0 ? "+" : "") + margin.toFixed(1)
export const marginColor = (margin?: number) =>
  margin === undefined
    ? "#7b8794"
    : margin < 0
      ? "#c73727"
      : margin < 25
        ? "#ba6504"
        : "#087d57"

export function svgDocument({
  body,
  height,
  title,
}: { body: string; height: number; title: string }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">
<title>${escape(title)}</title>
${rect({ x: 0, y: 0, width, height }, 'fill="#fff"')}
<g fill="${ink}" font-family="system-ui, sans-serif" font-size="13">
${body}
</g>
</svg>\n`
}
