# EMI Pipeline

Simulate PCB near fields with openEMS. Full-board simulation is the default. Use `--plan-only` to inspect the mesh without launching Python. A plan contains no simulated fields. The earlier analytical APIs, SVG estimates and regulatory margin calculations have been removed. The CLI output path is now a directory.

## Setup

The CLI and the exported `simulateEmi(boardPath, configPath, mode, outputDirectory, options)` function run openEMS FDTD jobs. This requires the headless planner from [openems-gui PR 7](https://github.com/tscircuit/openems-gui/pull/7) and a Python environment containing openEMS, CSXCAD, NumPy and h5py. No desktop session is needed.

```sh
bun install --frozen-lockfile
git clone https://github.com/tscircuit/openems-gui.git ../openems-gui
git -C ../openems-gui checkout efeb3dc
export OPENEMS_GUI="$(cd ../openems-gui && pwd)"
export OPENEMS_PYTHON=/path/to/openems-engine/bin/python3
bun src/cli.ts circuit.json --config examples/nema17.json --out runs/plan --mode full --plan-only
bun src/cli.ts circuit.json --config examples/nema17.json --out runs/automatic --mode auto --plan-only
bun src/cli.ts circuit.json --config examples/nema17.json --out runs/local --mode local --plan-only
bun src/cli.ts circuit.json --config examples/nema17.json --out runs/full --mode full
```

Use a fresh output directory per invocation. The example targets the routed [NEMA17 controller](https://tscircuit.com/tscircuit/nema17-motor-controller) and independently excites the DRV8825 VMA and VMB supply pads against the exposed ground pad. Each source is one sequential solve. Local mode clips every layer at its rectangle in board mm. Full mode retains the whole PCB for each excitation. Use `--source 2` to run just VMB. The report is saved after each source so completed results survive a later failure. The 50 Ω ports, 0.11 mm in-plane grid and DC–6 GHz Gaussian pulse are exploratory choices. Review the layer stack, grid, excitation and loads for your board.

Auto mode ignores manual rectangles and selects a region for each configured pad pair. It keeps the complete feed and return copper, unlabelled conductors, source footprints and nearby shunt passives. Missing source net labels force a full-board solve. Both NEMA17 sources now select the full board. Configure `passiveRadiusMm` (default 5) and `paddingMm` (default 2) globally or per source. Inspect `selection` in the plan for included passives and possible copper cuts. Repeat with larger padding or full mode to check sensitivity. You still choose the excitation and impedance.

Each job saves its inputs, mesh statistics, solver log, raw results and field volumes. The report records the largest complex vector magnitude and location anywhere in each volume at each requested frequency, including the feed. Values use the solver's raw excitation scaling. Inspect hitStepLimit, unusedPrimitives and solverWarnings before interpreting any peak. Refine the mesh and expand the region to check stability. Cuts leave conductors open, the substrate uses a bounding rectangle and the example omits motor, cable and switching models. Never sum local peaks or use them for regulatory margins.

## Checking results

The CLI exits with an error if the solver misses its decay target. A completed step-limited run retains its partial report for diagnosis. Non-finite energy, malformed port sweeps and missing field samples are errors. The report includes complex impedance and reflection magnitude at the closest available sweep bin to each field sample. Read the frequency reported for each bin. A reflection magnitude greater than one triggers a warning.

With both environment variables set, run `bun test` to exercise the real solver on a small TSX board, including a deliberately shortened solve. Without an engine, numerical tests can still run and the integration test is skipped.

### Mesh refinement

Run the same source twice with successively smaller `meshRes` values in mm, using separate output directories. Compare finished source directories with the following command.

```sh
bun src/convergence.ts runs/coarse/source-1 runs/fine/source-1
```

The command reports the relative change in complex input impedance at each sampled sweep bin and the relative L2 error of the complex E and H vectors interpolated onto a common 21 × 21 grid 2 mm above the substrate. Each norm uses the finer solution as reference. The initial numerical targets are 5% for impedance and 10% for each field at every requested frequency. It exits nonzero outside tolerance or on invalid comparisons. Snapped passive endpoints can move within their pads. The example refines the in-plane grid only. Repeat with another refinement, inspect port passivity and verify meshed connectivity before interpreting field stability. These thresholds do not validate hardware accuracy.

The example enables `uniformXY` and `verifyConnectivity`. The latter checks the actual openEMS metal edges for open or bridged source nets after a solve. It requires labelled nets. Deliberately cropping a terminal net can fail this check. Review `connectivity.json` before comparing runs.

### Superseded NEMA17 pilot

**Discard the historical field and impedance values below for design decisions.** The original planner placed inner copper off the rounded grid. The corrected planner aligns these elevations. A separate 0.24 mm grid also bridged the source and reference in the openEMS metal export.

The routed registry build `62c92971-977c-4a87-93f1-c354107fa6a9` with source 1 on openEMS 0.37 took 384 seconds on a Linux laptop using five solver threads, partly under concurrent load. It reached −40.08 dB after 133,988 steps. The planner counted 258,622 cells between mesh lines and openEMS reported 273,240 grid points. There were 6,874 unused copper primitive warnings. Copper pours are decomposed into many small polygons, so this count does not directly indicate missing nets. Check the discretized copper before trusting the fields. Reaching the time-domain decay criterion alone does not establish mesh or region convergence.

The current example enables passive terminal snapping and a timestep factor of 0.8 after non-finite energy appeared on the original full-board grid. The earlier pilot above used the original mesh. The registry build includes a ferrite rated at 600 Ω at 100 MHz. The headless importer approximates this with a constant resistance, so review that assumption before interpreting other frequencies.

### Historical comparison with the original cropped regions

On the same registry build, both revised full-board jobs reached the −40 dB stopping criterion. VMA took 78.5 minutes and VMB 77.6 minutes with five threads each. Automatic jobs took 12.4 and 10.9 minutes with two threads each under concurrent load. Those timings include grid construction.

The selected regions cut power and ground conductors. At the 105 MHz sweep bin, VMA input impedance magnitude was 8.55 Ω locally versus 2.34 Ω on the full board. At 1005 MHz it was 1168 Ω versus 24.2 Ω. The revised planner avoids these cuts. Mesh refinement and connectivity checks remain necessary on the full board too. Each full run reported three unused via primitives and over 36,000 unused copper polygons, and peak |S11| slightly exceeded one.
