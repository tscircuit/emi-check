# Two-wire loop coupon

Run `bun export.tsx` from this directory, then `bun ../../src/cli.ts loop.circuit.json --config job.json --out ../../runs/loop` with the planner and Python environment in the main README. Use a fresh output directory.

**Assembly override** — Leave R1 empty. Its 1206 footprint is a two-contact probe landing. Fit only R2 (50 ohms, 1206). The impedance of the instrument replaces R1. There is no ground plane. The second top trace returns current. The 50 ohms describes the reference and load, not the characteristic impedance of the traces.

The job is an explicit numerical example. The material loss is synthetic. Replace it and the preset dimensions with supported fabrication data before attempting validation. Ideal metal and an ideal resistor exclude conductor loss and package parasitics.

## Build the offline 3D viewer

From this directory, after the first solve, run

```sh
bun -e 'import job from "./job.json"; await Bun.write("../../runs/fine.json",JSON.stringify({...job,meshRes:0.3}))'
bun ../../src/cli.ts loop.circuit.json --config ../../runs/fine.json --out ../../runs/fine
bun build.ts ../../runs/loop/source-1 ../../runs/fine/source-1
```

Open lab.html with WebGL 2 enabled. Drag to rotate, double-click to reset the camera, use left and right arrows for steps and F to cycle frequencies. Append `#1` to `#7` to open a step directly. The instrument, silkscreen annotations and copper relief are illustrations. The pad positions and trace dimensions come from the TSX export. Use matching exports and runs.

## Compare with hardware

1. Verify the fabricated geometry and materials. Calibrate the vector network analyzer to the probe tips using appropriate standards for the contact spacing. Record any residual fixture effects. Put signal on R1 pin 1 (negative Y), return on pin 2. Keep nearby metal and cable placement consistent.
2. Measure complex input impedance at 100, 500 and 1000 MHz with a 50 ohm reference. Repeat after re-seating the probe to estimate variability. Export a CSV with header `frequency_hz,re_ohm,im_ohm` and a numeric row for each frequency in Hz. Use Load CSV on the last step. The difference is the magnitude of the complex impedance difference in ohms. The file stays local.
3. For the optional spatial comparison, use a shielded magnetic loop parallel to the board, centered 2 mm above top copper. With fixed incident power per tone, raster the board in 1 mm steps from x = -17 to +17 and y = -8 to +8 mm relative to board center, excluding inaccessible positions near the feed. Compare normalized spatial patterns over the same accessible points. The moving probe illustrates a single pass. The viewer shows simulated absolute normal H normalized to each frequency's maximum, sampled at points. A real probe averages over an area and needs calibration for absolute fields.
4. The mesh step compares relative complex impedance and vector E/H differences on a separate 21 by 21 grid. Neither mesh agreement nor a normalized field map establishes absolute hardware accuracy.
