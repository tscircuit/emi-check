import type { LayerRef, PcbBoard } from "circuit-json"
import { limits } from "./emission"
import type { EmiConfig } from "./types"

function positive(quantity: number, name: string) {
  if (!Number.isFinite(quantity) || quantity <= 0)
    throw new Error(name + " must be a positive finite number")
  return quantity
}

function nonnegative(quantity: number, name: string) {
  if (!Number.isFinite(quantity) || quantity < 0)
    throw new Error(name + " must be a nonnegative finite number")
}

export function resolveOptions(config: EmiConfig, board?: PcbBoard) {
  for (const annotation of config.nets ?? []) {
    if (Boolean(annotation.netName) === Boolean(annotation.source_trace_id)) {
      throw new Error(
        "Each net annotation needs exactly one netName or source_trace_id",
      )
    }
    positive(annotation.frequencyHz, "frequencyHz")
    if (
      annotation.riseTimeS !== undefined &&
      positive(annotation.riseTimeS, "riseTimeS") * annotation.frequencyHz > 0.5
    ) {
      throw new Error("riseTimeS must fit within half the clock period")
    }
    if (annotation.amplitudeV !== undefined)
      nonnegative(annotation.amplitudeV, "amplitudeV")
    if (annotation.driveCurrentA !== undefined)
      nonnegative(annotation.driveCurrentA, "driveCurrentA")
    if (annotation.driverOhms !== undefined)
      nonnegative(annotation.driverOhms, "driverOhms")
    if (annotation.loadCapacitanceF !== undefined)
      nonnegative(annotation.loadCapacitanceF, "loadCapacitanceF")
    if (annotation.antennaImpedanceOhms !== undefined)
      positive(annotation.antennaImpedanceOhms, "antennaImpedanceOhms")
    if (
      annotation.crystalHarmonicDbc !== undefined &&
      !Number.isFinite(annotation.crystalHarmonicDbc)
    ) {
      throw new Error("crystalHarmonicDbc must be finite")
    }
    if (annotation.cable) {
      positive(annotation.cable.lengthM, "cable.lengthM")
      const f = annotation.cable.commonModeFraction
      if (f !== undefined && (!Number.isFinite(f) || f < 0 || f > 1)) {
        throw new Error("cable.commonModeFraction must be between 0 and 1")
      }
    }
  }
  const thickness = positive(board?.thickness ?? 1.6, "board thickness")
  const count = board?.num_layers ?? 2
  if (
    !config.stackup?.layers &&
    (!Number.isInteger(count) || count < 2 || count > 10)
  ) {
    throw new Error(
      "Provide stackup.layers for boards outside the 2–10 layer defaults",
    )
  }
  const groundNet = config.groundNet ?? "GND"
  const layerNames: LayerRef[] = config.stackup?.layers
    ? []
    : [
        "top",
        ...Array.from(
          { length: count - 2 },
          (_, i) => `inner${i + 1}` as LayerRef,
        ),
        "bottom",
      ]
  const prepreg = Math.min(0.2, thickness / 3)
  const layers = [
    ...(config.stackup?.layers ??
      layerNames.map((layer, i) => ({
        layer,
        zMm:
          count === 4
            ? [0, prepreg, thickness - prepreg, thickness][i]
            : (thickness * i) / (count - 1),
      }))),
  ].sort((a, b) => a.zMm - b.zMm)
  if (
    layers.length < 2 ||
    new Set(layers.map(({ layer }) => layer)).size !== layers.length ||
    new Set(layers.map(({ zMm }) => zMm)).size !== layers.length ||
    layers.some(({ zMm }) => !Number.isFinite(zMm))
  ) {
    throw new Error(
      "stackup.layers must give at least two distinct layers at distinct finite zMm depths",
    )
  }
  const er = positive(
    config.stackup?.relativePermittivity ?? 4.5,
    "stackup.relativePermittivity",
  )
  if (er < 1) throw new Error("stackup.relativePermittivity must be at least 1")
  const references: Partial<
    Record<LayerRef, { layer: LayerRef; netName: string; heightMm: number }>
  > = {}
  for (const { layer, zMm } of layers) {
    const fourLayer =
      layers.length === 4 && layers.some((l) => l.layer === "inner2")
    const preferPower = fourLayer && layer === "bottom"
    const adjacent = layers
      .filter((l) => l.layer !== layer)
      .reduce((nearest, l) =>
        Math.abs(l.zMm - zMm) < Math.abs(nearest.zMm - zMm) ? l : nearest,
      )
    const implicit = preferPower ? "inner2" : adjacent.layer
    const reference = config.stackup?.references?.[layer] ?? {
      layer: implicit,
      netName: preferPower ? "PWR" : groundNet,
    }
    const plane = layers.find(
      (l) => l.layer === reference.layer && l.layer !== layer,
    )
    if (!plane || !reference.netName)
      throw new Error("Invalid stackup reference for " + layer)
    references[layer] = { ...reference, heightMm: Math.abs(zMm - plane.zMm) }
  }
  for (const layer of Object.keys(config.stackup?.references ?? {})) {
    if (!references[layer as LayerRef])
      throw new Error("Unknown layer in stackup.references: " + layer)
  }
  if (config.boardEdgeMm !== undefined)
    nonnegative(config.boardEdgeMm, "boardEdgeMm")
  const standards = limits
    .map(({ id }) => id)
    .filter((id) => !config.standards || config.standards.includes(id))
  if (
    !standards.length ||
    config.standards?.some((id) => !standards.includes(id))
  ) {
    throw new Error("standards must select from fcc-a, fcc-b, cispr-a, cispr-b")
  }
  const maxHarmonics = positive(config.maxHarmonics ?? 501, "maxHarmonics")
  if (!Number.isSafeInteger(maxHarmonics))
    throw new Error("maxHarmonics must be a safe integer")
  return {
    layers,
    er,
    references,
    groundNet,
    fallbackHeightMm: layers.at(-1)!.zMm - layers[0].zMm,
    boardEdgeMm: config.boardEdgeMm,
    stitchingViaMm: positive(config.stitchingViaMm ?? 1.5, "stitchingViaMm"),
    crystalDistanceMm: positive(
      config.crystalDistanceMm ?? 10,
      "crystalDistanceMm",
    ),
    sampleStepMm: positive(config.sampleStepMm ?? 0.25, "sampleStepMm"),
    returnSearchMm: positive(config.returnSearchMm ?? 10, "returnSearchMm"),
    maxFrequencyHz: positive(config.maxFrequencyHz ?? 3e9, "maxFrequencyHz"),
    maxHarmonics,
    standards,
  }
}
