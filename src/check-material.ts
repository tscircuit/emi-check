import type { PcbStackup } from "circuit-json"
import { failure } from "./emi-error"

// Stackup values often arrive via unit conversions (mil/inch -> mm), so
// exact float equality rejects values that agree up to rounding.
const disagrees = (a: number, b: number) =>
  Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))

export function checkMaterial(
  layers: PcbStackup["layers"],
  model: {
    epsR?: number
    copper?: { model?: string; conductivitySm?: number; thicknessUm?: number }
  },
) {
  for (const [i, layer] of layers.entries()) {
    const path = `pcb_stackup.layers[${i}]`
    if (
      layer.layer_type === "dielectric" &&
      layer.relative_permittivity != null &&
      typeof model.epsR === "number" &&
      model.epsR >= 1 &&
      disagrees(layer.relative_permittivity, model.epsR)
    )
      throw failure(
        "conflicting_inputs",
        "Stackup permittivity disagrees with model.epsR",
        path + ".relative_permittivity",
      )
    if (layer.layer_type === "copper" && model.copper?.model === "sheet") {
      const { conductivitySm, thicknessUm } = model.copper
      if (thicknessUm != null && disagrees(layer.thickness, thicknessUm / 1000))
        throw failure(
          "conflicting_inputs",
          "Copper thickness disagrees with the sheet model",
          path + ".thickness",
        )
      if (
        layer.electrical_conductivity_s_per_m != null &&
        conductivitySm != null &&
        disagrees(layer.electrical_conductivity_s_per_m, conductivitySm)
      )
        throw failure(
          "conflicting_inputs",
          "Copper conductivity disagrees with the sheet model",
          path + ".electrical_conductivity_s_per_m",
        )
    }
  }
}
