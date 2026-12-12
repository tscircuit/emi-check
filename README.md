# emi-check

A Bun library and CLI that ranks potentially radiating clock nets in routed tscircuit Circuit JSON. It checks return paths and placement, estimates a harmonic spectrum, and reports per-net margins against selected FCC Part 15 and CISPR 32 limits. Use the estimates to rank layouts and check regressions. The model has no hardware calibration or established error range. Regulatory compliance requires measurements.

https://github.com/user-attachments/assets/3e11cab0-b1a5-46aa-9769-c30940b3e1e2

A narrated walkthrough of the solver pipeline (3 min). The same 25 MHz clock route runs over solid ground, a bridged split and a full split, and all three boards step through the nine stages together. By the last step, the full split has lost about 20 dB of margin to the solid plane, and the bridge recovers 15 dB of it.

## Run it

```sh
bun install --frozen-lockfile
bun run src/cli.ts board.circuit.json --config cfg.json --out report.json --svg report.svg
```

Omit `--out` to write JSON to stdout. The combined SVG shows the board, dashed return paths, shaded loop projections, and the spectrum of the net with the smallest margin. As a library, import from the package entrypoint or from `./src/index` in this checkout.

```ts
import type { CircuitJson } from "circuit-json"
import { analyze, renderBoardSvg, renderSpectrumSvg, renderSvg } from "./src/index"

const circuit: CircuitJson = await Bun.file("board.circuit.json").json()
const report = analyze(circuit, {
  nets: [{ netName: "SYS_CLK", frequencyHz: 25e6, riseTimeS: 1e-9, amplitudeV: 3.3 }],
  standards: ["fcc-b", "cispr-b"],
})
await Bun.write("report.svg", renderSvg(circuit, report))
```

`analyze` is synchronous and returns a typed `EmiReport`. It accepts one PCB at a time. For each analyzed net, `marginDb = limitDbuvM − emissionDbuvM` at the standard’s measurement distance. Negative margin means the estimate exceeds that line. The worst margin is the smallest over all scored harmonics and selected standards. Frequencies outside a standard’s table have no comparison. A modeled field of zero has a JSON `null` logarithmic value and margin.

### Pipeline

`analyze` runs `RadiatedEmissionPipelineSolver`, a `@tscircuit/solver-utils` pipeline of nine stages that share one analysis state. Construct it directly and call `step()` to inspect intermediate state, as the walkthrough video does.

| Stage | What it does |
| --- | --- |
| `NetlistConnectivitySolver` | Groups source and PCB conductors into connected nets. |
| `ClockAggressorExtractionSolver` | Finds crystal, oscillator and annotated clock nets and models each driver as a trapezoid source. |
| `ReferenceConductorExtractionSolver` | Extracts reference-net copper, plated barrels and each clock net's vias. |
| `MicrostripParameterSolver` | Computes Z₀, effective permittivity and trace capacitance along each route. |
| `ReferencePlaneContinuitySolver` | Splits each trace into runs with and without reference copper beneath it. |
| `ReturnPathVisibilityGraphSolver` | Finds each uncovered run's return detour with A*, one vertex expansion per step. |
| `ReturnLoopParasiticSolver` | Integrates loop area and detour inductance. |
| `FarFieldHarmonicEmissionSolver` | Estimates differential- and common-mode fields per harmonic and the limit margins. |
| `EmcDesignRuleSolver` | Reports layout findings and assembles the `EmiReport`. |

Separate experimental checks for crosstalk, differential pairs, cables, decoupling and plane cavities are available through `exploreBoard`. See [src/explore/README.md](src/explore/README.md).

### Configuration

| Option | Default and behavior |
| --- | --- |
| `nets` | Automatically detect connected crystal and resonator nets from `source_component.frequency` and follow source nets, shared ports and source traces to PCB routes. Recognizes frequency-bearing oscillator component extensions such as `simple_oscillator`. If multiple clocks share the net, the report shows the source with the tightest modeled margin. An annotation selects a `netName` or `source_trace_id` and supplies `frequencyHz`. |
| Per-net `riseTimeS`, `amplitudeV` | 2 ns / 1 V for crystals and resonators, 1 ns / 3.3 V for CMOS oscillators and annotation-only nets. Amplitude is the assumed peak-to-peak voltage swing. Rise time is the full linear ramp, so multiply a 10–90% data-sheet time by 1.25. The full ramp must fit within half a clock period. Use measured inputs if available. |
| Per-net `driverOhms`, `loadCapacitanceF`, `crystalHarmonicDbc` | 25 Ω, 5 pF, −30 dBc. Short-line harmonic current uses the series driver resistance and trace plus load capacitance. For crystal nets `crystalHarmonicDbc` is an additional attenuation in dB relative to the trapezoid envelope above the fundamental. |
| Per-net `driveCurrentA`, `cable`, `antennaImpedanceOhms` | A peak-to-peak current swing overrides the line-impedance model. Supply `cable: { lengthM }` for the cable estimate or include `commonModeFraction` to set its current relative to the signal current. Without a cable, use the board dipole approximation. The assumed antenna load is 150 Ω. |
| `stackup` | FR4 with εr = 4.5. With no board stackup configuration, use board layer count and thickness when available. Otherwise use two layers and 1.6 mm. The four-layer default is signal / GND / PWR / signal with about 0.2 mm outer dielectrics. Other board layer counts use equal spacings. |
| `stackup.layers`, `stackup.relativePermittivity`, `stackup.references` | Supply `[{ layer, zMm }]` and optional per-signal-layer `{ layer, netName }` reference mappings. This supports an actual reference plane or dielectric height that differs from the inferred stackup. |
| `groundNet` | `GND`. A source net flagged as ground also qualifies. Set a reference mapping for other planes. |
| `boardEdgeMm`, `stitchingViaMm`, `crystalDistanceMm` | Edge clearance defaults to max(3 × dielectric height, 1 mm). Stitching and crystal-to-IC limits default to 1.5 mm and 10 mm. |
| `sampleStepMm`, `returnSearchMm` | Maximum board-edge sample spacing 0.25 mm. The return search defaults to 10 mm for attaching an uncovered route endpoint to reference copper. This distance also sets the disconnected-return fallback offset. |
| `standards`, `maxFrequencyHz`, `maxHarmonics` | All four limit profiles, analysis through 3 GHz, and at most 501 odd harmonics per net. |
| `cacheDir` | `.emi-cache` relative to the working directory. Use `false` to bypass caching. Disabled cache reports one miss per analyzed net. |

## Method

### Layout checks

The checker intersects each trace centerline with emitted copper on its configured reference layer and net. Rectangular, polygonal and boundary-representation pours support holes and discretized curved boundaries. Coverage also includes reference-net traces, SMT lands and plated lands. Uncovered runs bounded by covered copper along the same continuous route and layer produce **plane gap** findings. Other uncovered runs produce **missing reference plane** findings.

Covered runs return directly under the signal. For an uncovered run the solver finds a shortest path between the entry and exit points, using a visibility graph per reference net. Graph vertices include inward corners and intersections of the copper outline polygons. An edge lies entirely within copper on a single layer, or spans a plated barrel with weight equal to the layer spacing. A* minimizes physical path length. Board-wide copper can provide a return even when the bridge is far from the crossing. If an uncovered run reaches a route endpoint, the solver considers the closest point on each reference shape within `returnSearchMm` and includes the straight-line anchor segments in the path cost.

The report includes layer-tagged return points, the projected loop polygon and excess return length over the corresponding signal run. A **critical disconnected return** finding indicates that the solver could not close the run through the reference copper. The fallback uses an extra loop area of uncovered length × `returnSearchMm` and an excess length of 2 × `returnSearchMm` per disconnected run. The fallback is a bounded estimate for ranking.

For each PCB trace, the checker compares total routed length against guided λ/20 at the rise-time knee, `1 / (π × riseTimeS)`. This is the intersection of the two high-frequency trapezoid envelopes. It checks copper-edge clearance at route endpoints and samples against the board’s outer outline. If the signal changes reference layer, the check looks for a nearby barrel on the same reference net spanning both layers. Transitions between different reference nets require a connection outside this solver's via model. For detected crystal or oscillator nets, the placement check uses straight-line distance from the source pad to connected IC or annotated input pads. Ground and power pins are excluded from automatic aggressor selection.

### Radiated field

- **Source.** A symmetric 50% duty trapezoid has odd peak voltage coefficients `Vₙ = 2 V |sinc(π n f₀ tᵣ)| / (nπ)`, where `sinc(x) = sin(x)/x`. Divide the peak current by √2 to get the RMS current. The lumped model uses `|Z| = √(R_drv² + Xc²)` and sums `length / (Z₀ v_p)` per segment for trace capacitance. A floor proportional to `R_drv + Z₀` fades in between guided λ/20 and λ/4 as a nonresonant launch-current approximation. Use zero-thickness quasi-static microstrip equations. [Paul, §3.2 and exercise 3.1](https://www.microvolt.com/2022/001-Intro-EMC-by-Clayton-Paul.pdf#page=146) · [Microstrip equations](https://gdsfactory.github.io/quantum-rf-pdk/models.html)
- **Differential mode.** `E_DM = 2.632e−14 f² A Iₙ / r` uses Hz, m², A RMS and m, with Ott's factor of two for a maximally constructive test-site ground reflection. Compute the magnitude of the 3D loop area vector for each trace and add the trace magnitudes. This accounts for cancellation within one trace if the current is uniform. Disconnected spans use the magnitude of the assumed orthogonal vertical and projected areas. [Ott, §12.1](https://pearl-hifi.com/06_Lit_Archive/02_PEARL_Arch/Vol_16/Sec_51/4530_Electromagnetic_Compatibility_Engineering.pdf#page=497) · [LearnEMC, small current loops](https://learnemc.com/electromagnetic-radiation)
- **Length cap.** Scale area by `min(1, λguided / (4 × total planar net length))` at each harmonic. The cap limits the growth of the small-loop approximation. Standing waves, discontinuity radiation and propagation phase between branches require a distributed model.
- **Detour voltage.** The return-detour proxy uses `L_CM ≈ μ₀ A_extra / (2 W_eff)`, where the width is the largest of the board span perpendicular to the gap chord, the chord and the dielectric height. This has the dimensions of inductance and borrows the scaling of Hockanson et al.'s symmetric parallel-plate result. The reference paper derives that expression for broad plates with a small separation. A slot, wire bridge or via need a different field solution. The harmonic reports the RMS proxy voltage `V_CM = 2π f Iₙ ΣL_CM`. Covered runs contribute zero detour voltage. [Hockanson et al., §V and Eq. 32](https://cecas.clemson.edu/cvel/pdf/EMCT97-286.pdf#page=10)
- **Common-mode radiation.** Use `I_CM = V_CM / antennaImpedanceOhms` or the supplied cable current fraction. The 150 Ω default is a scenario borrowed from a conducted-immunity fixture. The actual antenna feed impedance depends on geometry, frequency and the return structure. `E_CM = 1.257e−6 f L_eff I_CM / r` uses the maximum reflected short-dipole constant. For the cable, use its full length as a uniform-current approximation. For the board, use half the longer bounding-box dimension as the effective length of an open dipole with triangular current. Cap both effective lengths at a free-space quarter wavelength. The sum of the two modeled field magnitudes is an upper envelope over unknown phase and polarization. [Ott, Eqs. 12-6 and 12-7](https://pearl-hifi.com/06_Lit_Archive/02_PEARL_Arch/Vol_16/Sec_51/4530_Electromagnetic_Compatibility_Engineering.pdf#page=505) · [IEC 61000-4-6, conducted immunity test](https://webstore.iec.ch/en/publication/65586)
- **Limits.** Convert fields with `20 log₁₀(E / 1 µV/m)`. The table uses FCC Class B at 3 m and Class A at 10 m from §15.109, with the published field strengths converted to dBµV/m. CISPR 32 Tables A.2 and A.4 supply the 10 m limits through 1 GHz for Classes A and B. At shared band edges, use the tighter limit. The applicable upper frequency, detector and site requirements depend on the equipment and standard. [47 CFR § 15.109](https://www.ecfr.gov/current/title-47/chapter-I/subchapter-A/part-15/subpart-B/section-15.109) · [CISPR 32 tables summarized by TI](https://www.ti.com/lit/wp/slyy202/slyy202.pdf#page=3)

The visibility graph avoids a raster resolution limit on thin traces. Rounded trace ends and pads use chords of at most 22.5°, and curved BREP boundaries use a nominal 0.02 mm chord error. Hole interiors and barrel centers are simplified at plated lands. Graph search cost grows with the number of copper boundary corners and intersections, especially on large or densely detailed boards.

The path minimizes length, ignoring impedance differences and parallel current sharing. Direct coverage alone leaves connectivity to the driver's ground pin unknown. PCB cutouts must be reflected in the emitted copper shapes. Implicit fills, thermal connections omitted from the input, stitch capacitors, interplane capacitive coupling, and the finite inductance of narrow bridges with little projected area are outside the model. The antenna estimate uses a fixed impedance and ignores feed position, enclosure, orientation, parasitics, and antenna and slot resonances. The score is a low-confidence comparison of layouts. [Kim, Lee and Kim, measured slotted-plane emissions and stitching-capacitor mitigation](https://doi.org/10.1109/TADVP.2005.850503)

### Caching

The cache hashes canonical JSON with SHA-256. Each key includes the selected net’s route, vias, relevant ground stitching, source and IC pin inputs, board outline, stackup, analysis options, and package version. It also includes a digest of all emitted conductive geometry for each reference net used by the route across the board, including remote bridges and vias. Moving an unrelated part preserves the cache hit when that geometry stays the same. Entries are written by atomic rename, and the report includes hit and miss counts.

## Fixtures and verification

See the [geometry reproduction](REPRODUCTION.md) for PCB-only views of the shared TSX fixtures.

```sh
bun test
bun run typecheck
bun run format:check
```

The tests render tscircuit TSX and verify the SVG reports with `bun-match-svg`. Regenerate estimator snapshots after an intentional change with `BUN_UPDATE_SNAPSHOTS=1 bun test tests/clock-board.test.ts`.

The original [short solid-plane board](tests/__snapshots__/clock-board-good.snap.svg) has no rule findings and a worst margin of +66.94 dB. The [long split-plane board](tests/__snapshots__/clock-board-bad.snap.svg) has plane-gap, electrical-length and crystal-separation findings, and XIN also has a board-edge finding.

The table compares the same 79.32 mm XIN route across all four return-path snapshots. Its smallest margins all occur at 225 MHz against CISPR 32 Class B at 10 m. The full-split fixture has a remote connection through top-layer GND and two vias. The bridged fixture adds a short return next to each clock crossing using top-layer copper and plated holes. The slot fixture routes the return around the cutout on the reference layer.

| Reference | Loop area (mm²) | Excess return (mm) | RMS V_CM (µV) | Worst DM margin (dB) | Worst DM + CM margin (dB) | Penalty vs solid (dB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Solid](tests/__snapshots__/clock-board-return-solid.snap.svg) | 101.30 | 0.00 | 0.00 | +46.12 | +46.12 | 0.00 |
| [Full split](tests/__snapshots__/clock-board-return-split.snap.svg) | 343.30 | 112.97 | 158.83 | +35.52 | +25.64 | 20.49 |
| [Bridged split](tests/__snapshots__/clock-board-return-bridged.snap.svg) | 90.48 | 11.01 | 19.74 | +47.11 | +41.08 | 5.04 |
| [Slot](tests/__snapshots__/clock-board-return-slot.snap.svg) | 127.87 | 12.23 | 35.92 | +44.10 | +36.91 | 9.21 |

The tests also exercise isolated ground islands, a cable with length alone, and the manual current override. The cache tests confirm two hits when an unrelated resistor moves, two misses when a distant return via moves, and one miss when only XIN’s rise time changes.

## Experimental openEMS near-field simulations

The separate Bun entry point runs real FDTD jobs. It requires the headless planner from [openems-gui PR 3](https://github.com/tscircuit/openems-gui/pull/3) and a Python environment containing openEMS, CSXCAD, NumPy and h5py. No desktop session is needed.

```sh
export OPENEMS_GUI=/path/to/openems-gui
export OPENEMS_PYTHON=/path/to/openems-engine/bin/python3
bun src/fields-cli.ts circuit.json examples/nema17.json estimate --mode full --plan-only
bun src/fields-cli.ts circuit.json examples/nema17.json automatic --mode auto --plan-only
bun src/fields-cli.ts circuit.json examples/nema17.json local-run --mode local
bun src/fields-cli.ts circuit.json examples/nema17.json full-run --mode full
```

Use a fresh output directory per invocation. The example targets the routed [NEMA17 controller](https://tscircuit.com/tscircuit/nema17-motor-controller) and independently excites the DRV8825 VMA and VMB supply pads against the exposed ground pad. Each source is one sequential solve. Local mode clips every layer at its rectangle in board mm. Full mode retains the whole PCB for each excitation. Use `--source 2` to run just VMB. The report is saved after each source so completed results survive a later failure. The 50 Ω ports, coarse 0.3 mm grid and DC–6 GHz Gaussian pulse are exploratory choices. Review the layer stack, grid, excitation and loads for your board.

Auto mode ignores manual rectangles and selects a region for each configured pad pair. It takes the source components and nearby passives between their nets, adds a margin, then clips to the board. Configure `passiveRadiusMm` (default 5) and `paddingMm` (default 2) globally or per source. Inspect `selection` in the plan for included passives and possible trace cuts. Repeat with larger padding or full mode to check sensitivity. You still choose the excitation and impedance.

Each job saves its inputs, mesh statistics, solver log, raw results and field volumes. The report records the largest complex vector magnitude and location anywhere in each volume at each requested frequency, including the feed. Values use the solver's raw excitation scaling. Inspect hitStepLimit, unusedPrimitives and solverWarnings before interpreting any peak. Refine the mesh and expand the region to check stability. Cuts leave conductors open, the substrate uses a bounding rectangle and the example omits motor, cable and switching models. Never sum local peaks or use them for regulatory margins.

### NEMA17 pilot

The routed registry build `62c92971-977c-4a87-93f1-c354107fa6a9` with source 1 on openEMS 0.37 took 384 seconds on a Linux laptop using five solver threads, partly under concurrent load. It reached −40.08 dB after 133,988 steps. The planner counted 258,622 cells between mesh lines and openEMS reported 273,240 grid points. There were 6,874 unused copper primitive warnings. Copper pours are decomposed into many small polygons, so this count does not directly indicate missing nets. Check the discretized copper before trusting the fields. Reaching the time-domain decay criterion alone does not establish mesh or region convergence.

The current example enables passive terminal snapping and a timestep factor of 0.8 after non-finite energy appeared on the original full-board grid. The earlier pilot above used the original mesh. The registry build includes a ferrite rated at 600 Ω at 100 MHz. The headless importer approximates this with a constant resistance, so review that assumption before interpreting other frequencies.

### Full-board comparison with automatic regions

On the same registry build, both revised full-board jobs reached the −40 dB stopping criterion. VMA took 78.5 minutes and VMB 77.6 minutes with five threads each. Automatic jobs took 12.4 and 10.9 minutes with two threads each under concurrent load. Those timings include grid construction.

The selected regions cut power and ground conductors. At the 105 MHz sweep bin, VMA input impedance magnitude was 8.55 Ω locally versus 2.34 Ω on the full board. At 1005 MHz it was 1168 Ω versus 24.2 Ω. Use auto for exploration only. Mesh refinement and connectivity checks remain necessary on the full board too. Each full run reported three unused via primitives and over 36,000 unused copper polygons, and peak |S11| slightly exceeded one.
