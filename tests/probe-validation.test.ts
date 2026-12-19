import { describe, expect, test } from "bun:test"
import { probe } from "../src/convergence"
import { EmiError } from "../src/emi-error"
import type { Field } from "../src/openems"

const baseField: Field = {
  quantity: "E",
  file: "E.bin",
  components: 6,
  x: [1, 2],
  y: [3, 4],
  z: [5, 6],
  scale: 0.5,
  frames: [{ f: 1e8 }, { f: 5e8 }],
}

const baseData = new Int16Array(96)
baseData[5] = -3
baseData[5 + 5 * 8] = 4

describe("probe validation and single-slice interpolation", () => {
  test("interpolates on a single-slice axis when probing on the slice plane", () => {
    const planeField: Field = {
      quantity: "E",
      file: "E_plane.bin",
      components: 6,
      x: [1, 2],
      y: [3, 4],
      z: [5],
      scale: 0.5,
      frames: [{ f: 1e8 }],
    }
    const planeData = new Int16Array(24) // 1 frame * 6 components * (2*2*1)
    planeData[0] = 4 // (x=1, y=3, z=5), comp 0
    planeData[3] = 8 // (x=2, y=4, z=5), comp 0

    expect(probe(planeField, planeData, 0, [1.5, 3.5, 5])).toEqual([
      1.5, 0, 0, 0, 0, 0,
    ])
    expect(() => probe(planeField, planeData, 0, [1.5, 3.5, 5.5])).toThrow(
      "outside",
    )
  })

  test("rejects non-increasing grid axes instead of producing NaN", () => {
    const duplicateAxisField: Field = {
      ...baseField,
      x: [1, 1, 2],
    }
    const duplicateAxisData = new Int16Array(2 * 6 * 3 * 2 * 2)

    expect(() =>
      probe(duplicateAxisField, duplicateAxisData, 0, [1, 3.5, 5.5]),
    ).toThrow(EmiError)
  })

  test("rejects out-of-range or non-integer frame indices instead of returning NaN", () => {
    expect(() => probe(baseField, baseData, -1, [1.5, 3.5, 5.5])).toThrow(
      EmiError,
    )
    expect(() => probe(baseField, baseData, 2, [1.5, 3.5, 5.5])).toThrow(
      EmiError,
    )
    expect(() => probe(baseField, baseData, 0.5, [1.5, 3.5, 5.5])).toThrow(
      EmiError,
    )
  })

  test("rejects truncated field data and invalid scale instead of returning NaN", () => {
    expect(() =>
      probe(baseField, baseData.slice(1), 0, [1.5, 3.5, 5.5]),
    ).toThrow(EmiError)
    expect(() =>
      probe({ ...baseField, scale: Number.NaN }, baseData, 0, [1.5, 3.5, 5.5]),
    ).toThrow(EmiError)
  })
})
