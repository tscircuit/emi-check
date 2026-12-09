import { distance } from "@tscircuit/math-utils"
import type { PcbPlatedHole, PcbSmtPad, Point } from "circuit-json"
import { rectangle } from "./geometry"

export function roundedRectangle({
  center,
  width,
  height,
  cornerRadius,
  ccwRotationDegrees = 0,
}: {
  center: Point
  width: number
  height: number
  cornerRadius: number
  ccwRotationDegrees?: number
}) {
  const radius = Math.min(cornerRadius, width / 2, height / 2)
  if (radius <= 0)
    return rectangle({ center, width, height, ccwRotationDegrees })
  const angle = (ccwRotationDegrees * Math.PI) / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const corners = rectangle({
    center: { x: 0, y: 0 },
    width: width - 2 * radius,
    height: height - 2 * radius,
  })
  return corners
    .flatMap((corner, i) =>
      Array.from({ length: 5 }, (_, j) => {
        const arc = ((i - 2 + j / 4) * Math.PI) / 2
        const x = corner.x + radius * Math.cos(arc)
        const y = corner.y + radius * Math.sin(arc)
        return {
          x: center.x + x * cos - y * sin,
          y: center.y + x * sin + y * cos,
        }
      }),
    )
    .filter(
      (p, i, points) => distance(p, points[(i + 1) % points.length]) > 1e-9,
    )
}

export function worldPoint({
  center,
  local,
  ccwRotationDegrees = 0,
}: { center: Point; local: Point; ccwRotationDegrees?: number }): Point {
  const angle = (ccwRotationDegrees * Math.PI) / 180
  return {
    x: center.x + local.x * Math.cos(angle) - local.y * Math.sin(angle),
    y: center.y + local.x * Math.sin(angle) + local.y * Math.cos(angle),
  }
}

export function padOutline(pad: PcbPlatedHole | PcbSmtPad): Point[] {
  switch (pad.shape) {
    case "polygon":
      return pad.points
    case "hole_with_polygon_pad":
      return pad.pad_outline.map((point) =>
        worldPoint({
          center: pad,
          local: point,
          ccwRotationDegrees: pad.ccw_rotation,
        }),
      )
    case "circle": {
      const diameter =
        pad.type === "pcb_smtpad" ? 2 * pad.radius : pad.outer_diameter
      return roundedRectangle({
        center: pad,
        width: diameter,
        height: diameter,
        cornerRadius: diameter / 2,
      })
    }
    case "rect":
    case "rotated_rect":
      return roundedRectangle({
        center: pad,
        width: pad.width,
        height: pad.height,
        cornerRadius: pad.rect_border_radius ?? pad.corner_radius ?? 0,
        ccwRotationDegrees: pad.shape === "rotated_rect" ? pad.ccw_rotation : 0,
      })
    case "pill":
    case "rotated_pill":
    case "oval":
      return pad.type === "pcb_smtpad"
        ? roundedRectangle({
            center: pad,
            width: pad.width,
            height: pad.height,
            cornerRadius: pad.radius,
            ccwRotationDegrees:
              pad.shape === "rotated_pill" ? pad.ccw_rotation : 0,
          })
        : roundedRectangle({
            center: pad,
            width: pad.outer_width,
            height: pad.outer_height,
            cornerRadius: Infinity,
            ccwRotationDegrees: pad.ccw_rotation,
          })
    default:
      return roundedRectangle({
        center: pad,
        width: pad.rect_pad_width,
        height: pad.rect_pad_height,
        cornerRadius: pad.rect_border_radius ?? 0,
        ccwRotationDegrees:
          pad.shape === "pill_hole_with_rect_pad" ? 0 : pad.rect_ccw_rotation,
      })
  }
}
