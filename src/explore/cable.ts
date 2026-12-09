import { commonModeField, dbuvM, SPEED_OF_LIGHT } from "../emission"
import type { ExplorationBoard } from "./board"

type Line = { frequencyHz: number; voltsRms: number }
export function cableScenarios(
  {
    connectors,
    lines,
    transfer,
  }: { connectors: string[]; lines: Line[]; transfer: (hz: number) => number },
  { config }: ExplorationBoard,
) {
  return connectors.flatMap((connector) => {
    const lengthM = config.cables?.[connector]
    if (!lengthM || !lines.length) return []
    const fields = lines.map(({ frequencyHz, voltsRms }) => {
      const coupledVrms = voltsRms * transfer(frequencyHz)
      const currentRmsA = coupledVrms / 150
      const effectiveLengthM = Math.min(
        lengthM,
        SPEED_OF_LIGHT / (2 * frequencyHz),
      )
      const fieldVm = commonModeField({
        frequencyHz,
        lengthM: effectiveLengthM,
        currentA: currentRmsA,
        distanceM: 3,
      })
      return {
        frequencyHz,
        coupledVrms,
        currentRmsA,
        effectiveLengthM,
        fieldVm,
        dbuvM: dbuvM(fieldVm),
      }
    })
    return [
      {
        connector,
        lengthM,
        worstAt3m: fields.reduce((a, b) => (a.fieldVm >= b.fieldVm ? a : b)),
      },
    ]
  })
}
