import { expect, test } from "bun:test"
import { checkMaterial } from "../src/check-material"

test("material values that only differ by float rounding agree", () => {
  // 1.4 mil copper converted through inches: 1.4 * 25.4 / 1000 mm is
  // 0.035559999999999994, not exactly 35.56 / 1000.
  const layers = [
    {
      layer_type: "copper",
      thickness: (1.4 * 25.4) / 1000,
      electrical_conductivity_s_per_m: 5.8e7,
    },
    { layer_type: "dielectric", relative_permittivity: 4.420000000000001 },
  ] as any
  expect(() =>
    checkMaterial(layers, {
      epsR: 4.42,
      copper: { model: "sheet", thicknessUm: 35.56, conductivitySm: 5.8e7 },
    }),
  ).not.toThrow()
})

test("genuinely different material values still conflict", () => {
  const layers = [
    { layer_type: "copper", thickness: 0.07 },
    { layer_type: "dielectric", relative_permittivity: 3 },
  ] as any
  expect(() =>
    checkMaterial(layers, {
      epsR: 4.42,
      copper: { model: "sheet", thicknessUm: 35 },
    }),
  ).toThrow()
})
