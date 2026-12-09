# Experimental EMI checks

`exploreBoard(circuitJson, config)` returns layout findings and optional cable scenarios. The checks run independently of the CLI, compliance margins and cache. The rendered examples and measured comparison data are in `tests/explore`.

```ts
import { exploreBoard } from "./src"

const checks = exploreBoard(circuitJson, {
  nets: [{ netName: "CLK", frequencyHz: 250e6, riseTimeS: 0.5e-9, amplitudeV: 3.3 }],
  differentialPairs: { DATA: { frequencyHz: 250e6, riseTimeS: 0.5e-9, amplitudeV: 0.8 } },
  cables: { J1: 0.5 },
  railCurrents: [{ netName: "VDD", frequencyHz: 250e6, currentRmsA: 0.01 }],
  stackup: { relativePermittivity: 4 },
  maxFrequencyHz: 800e6,
})
```

- **Crosstalk.** Find straight, parallel, same-outer-layer runs with at least 5 mm overlap and a copper gap below three dielectric heights. `minParallelMm` changes the length threshold. The reference copper beneath both traces and the victim’s clearance from the board outline are sampled every 0.25 mm or less. For matched lines, use the spacing heuristic with a pessimistic prefactor of one, centre spacing D, height h and one-way coupled delay T. The edge peak is Vpp × [1 + (D/h)²]⁻¹ × min(1, 2T/tr). At each harmonic the gain is 2Kb × |sin(2πfT)|. Runs are reported separately. FEXT, oblique runs and connector-end reflections need more information. [TI High-Speed DSP Systems Design Reference Guide](https://www.ti.com/lit/ug/spru889/spru889.pdf)
- **Differential pairs.** Source-bus polarity identifies each native point-to-point pair. Geometry checks compare skew and uncoupled length with its declared limits. Single planar outer-layer routes are supported. A periodic waveform keyed by bus ID or name enables voltage estimates. With differential Vpp, each leg swings Vpp/2. Unequal arrival times produce a peak at the arithmetic mean of the two pins of (Vpp/4) × min(1, Δt/tr). Guided delays use each leg’s single-line impedance model. Actual odd-mode delay, driver mismatch, and nonperiodic data require additional inputs.
- **Cable scenarios.** A named connector or pin header must be on the victim net, or on both pair legs. Each scenario assumes the full modeled voltage drives 150 Ω of common-mode impedance. It uses RMS odd harmonics of a 50% duty trapezoid, a half-wavelength effective-length cap, and 3 m observation distance. The result is the largest field among the analyzed harmonics. Unknown connector-end transfer, termination and cable/shield return paths dominate the uncertainty.
- **Decoupling.** Compare each recognized IC supply pad to the nearest capacitor pad bridging that rail and ground. Supply metadata and `powerNetNames` identify rails. The 3 mm placement threshold uses the planar pad-to-pad distance. When both local power and ground legs are directly routed, adding their microstrip Z₀ × delay and isolated via-barrel inductances estimates the interconnect term. Flag above 2 nH. Plane-only paths have no loop estimate. Reactance is evaluated at each modeled clock harmonic. RMS noise also requires the rail current at that frequency. Capacitor ESL/ESR, mutual inductance, alternate paths and package inductance can change the effective PDN impedance. [LearnEMC decoupling tutorial](https://learnemc.com/decoupling)
- **Plane cavities.** Intersect adjacent axis-aligned rectangular power and ground pours. Small antipads up to 2 mm across and 1% aggregate bounding-box area per pour are ignored. Report odd clock harmonics within 5% of a mode indexed 0–8 along either axis, excluding (0,0). Fewer than one same-rail decap per cm² inside the overlap marks sparse placement. This density is an exploratory sorting threshold. Mode excitation, dielectric loss, damping and field amplitude require additional data. [LearnEMC rectangular plane-pair model](https://learnemc.com/ext/calculators/cavity_resonance/pcb-res.html)

Run `bun test tests/explore` for fixture checks and the published-measurement residual table. The table compares the existing field functions using each source's geometry, currents and measurement setup. See `tests/explore/calibration.json` for the figure readings and current conventions.
