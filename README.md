# MemoryKit Report

A data-driven website for GPU memory microbenchmark reports.

**The report JSON defines the benchmarks.** It supplies report and model names, descriptions, benchmark order, groups, panel titles, axes, points, and summary labels. The frontend has no built-in benchmark catalog. A missing report file produces a loading error without any benchmark sections.

## Run the example

Python 3 is enough to serve the website. No npm install or build is needed.

```bash
git clone https://github.com/sarchlab/memorykit-report.git
cd memorykit-report
python3 -m http.server 8000 --directory site
```

Open http://localhost:8000/.

The default file, `site/examples/report.json`, is **entirely synthetic**. It demonstrates twelve experiment sections with a few points per chart. Baseline errors are 20% and candidate errors are 5% by construction. These values are not hardware measurements or simulator results.

Regenerate it with `python3 scripts/generate_example.py`. Its layout input is `examples/layout.json`, which contains only titles, configuration and axis values.

## MI300X single-launch wave starts

Open [Wave start delay](http://localhost:8000/wave-start.html) directly or from **Pre-CU** in the MI300X archive. The page works in a fresh checkout. It is a separate measured study and does not contribute to archive scores.

Each process launches one empty kernel. Choose either the HIP default stream or a single explicitly created nonblocking stream. The initial view shows the median start delay at each workgroup and wave position. Select P10, P5 or the fastest complete launch to compare other timing targets. For large grids, choose a workgroup window and use the slider or arrows to inspect part of the launch. **Copy link** preserves the selected geometry, window, reference and visible curves.

The study covers 20 launch geometries on each stream. The 8-workgroup, 256-thread configuration has 500 independent processes per stream. Each remaining configuration has 100. The two stream views share a simulated trace per geometry and model revision. All delays begin at the earliest wave clock read, excluding any shared queue delay.

Only the reviewed [single-wave summary](site/studies/single-wave.json) is included. Its permitted scope covers position-wise percentiles, independently sorted anonymous spread and span distributions, one minimum-span trajectory of relative start delays, simulation results and their identifying metadata. Keep raw traces, collection logs, per-process identifiers and the complete archive outside Git. The existing `site/data/` rule still applies. See [the summary format](docs/data-format.md#single-launch-wave-start-summary) for validation and import instructions.

## Load your own report

Place your report at `site/data/report.json` and open:

```text
http://localhost:8000/?report=data/report.json
```

The `site/data/` directory is ignored by Git. Keep captures and large measured or simulated datasets outside this repository. Report files are fetched every 30 seconds. Changes to values update existing plots, and changes to the benchmark definitions rebuild the layout.

See [the data format](docs/data-format.md). Model columns follow the model order in the JSON. Missing values use `null`, and relative errors exclude zero-valued hardware points.

## Browse a collection of reports

An optional `site/data/catalog.json` names the hardware sections, files and benchmark IDs in an archived snapshot. Start with [the MI300X template](examples/mi300x-catalog.json) and adapt it to your files. The template contains no measured data. Copy it to the ignored data directory only after providing every referenced report, supplement and download.

The archive homepage indexes every listed benchmark and shows each simulator build's mean error, maximum error and paired-point coverage. Use the filter or choose a hardware section to start exploring. Select a benchmark and chart group, or choose **All groups**. The disclosure above the curves contains the original method, provenance and download links. Existing links such as `/?report=data/launch.json#empty-kernel-relaunch` open the corresponding chart view.

Archived snapshots stay fixed while browsing. Open `/?report=examples/report.json` to use the synthetic demo even with an archive installed. A missing catalog (HTTP 404) leaves the standalone viewer active. Invalid catalogs and missing archived reports produce an error.

## Website features

- Phone plots stack vertically. Desktop plots wrap into rows.
- Sticky benchmark and subsection headings.
- Benchmark navigation cards with mean and maximum relative errors.
- Global curve toggles, row zoom, tooltips and fullscreen charts.
- Back-to-top and next-benchmark navigation.
- Viewport-based canvas rendering for long reports.

`site/index.html` is a generic shell. `site/js/app.js` loads the data and builds the page. `site/js/stride-charts.js` is the shared chart renderer, and `site/styles.css` supplies the responsive layout.

The original experimental website remains independently served. Benchmark programs are in [GPU Benchmarks](https://github.com/sarchlab/gpu_benchmarks), and simulator implementations are in [MGPUSim](https://github.com/sarchlab/mgpusim).

## Browser smoke check

With the server running on port 8000, run:

```bash
npm install --no-save playwright
npx playwright install chromium
node tests/browser.cjs
node tests/catalog.cjs
node tests/wave-start.cjs
python3 -B tests/test_wave_start.py
```

The archive check uses in-memory fixtures and covers search, group selection, paired coverage, error formulas, downloads and navigation. The standalone check verifies mobile and desktop layout, known synthetic errors, global toggles, fullscreen plots, loading a new benchmark from JSON, and the missing-file state.

The single-launch check includes a 4,096-workgroup grid, mobile window controls and saved view restoration. With Playwright WebKit installed, run `WEBKIT=1 node tests/wave-start.cjs` for additional phone-sized layout coverage.

## Add the Dec 28 MI300X store study locally

With the Dec 13 catalog and its reports already in `site/data/`, point the importer at the audited capture folder. Its inputs are `formal/hardware.csv`, `series.csv` and the control captures under `phase/ctrl/`. Include `control.csv`, `offset-flip.csv` and the four images under `figures/` named in the importer. The importer verifies these files against pinned SHA-256 digests.

```bash
python3 scripts/import_store_ack.py "$CAPTURE_DIR" --hardware-only
python3 -B tests/test_store_ack.py
node tests/store-ack.cjs
```

The preview shows 98 hardware configurations and zero simulator pairs. For an audited #540 run, supply its full commit ID and the corresponding `formal/sim.csv` in the same capture folder. Check the run provenance before importing. The importer checks all configuration identities, source and instrumented image hashes, hardware medians and positive durations. The simulator revision comes from the supplied commit ID.

```bash
python3 scripts/import_store_ack.py "$CAPTURE_DIR" --sim-revision "$SIMULATOR_SHA"
node tests/store-ack.cjs
```

The outputs are twelve `site/data/store-ack-*` files and an updated `site/data/catalog.json`. Keep the outputs outside Git. Preserve all older report files. Open `/?report=data/store-ack-latency.json` to see the kernel spans in milliseconds. The downloadable table uses nanoseconds. The linked ATT supplement at `/?report=data/store-ack-att.json` uses an earlier experiment and compares wait cycles against two experimental interconnect models. It contributes no error statistics to the archive. These results are separate from the v5.8.2 calibration.


The hardware control at `/?report=data/store-ack-se-flip.json` compares SE 0 + 1 and SE 2 + 3 over all 64 batches at both offsets. It uses four processes, each reusing one allocation across ten launches. Each point averages the waits over sweeps 2–64, then launches on the same SE, and gives each SE equal weight. The adjacent `/?report=data/store-ack-se.json` view isolates the two boundary batches at 2 KiB. Both controls are excluded from scoring. The observed reversal supports an address-dependent effect. These traces alone cannot identify a physical L2 partition.

## MI300X Strided Tile diagnostics

The Memory access section includes a separate report for private tiles. Each layout pairs read and write charts for time, TA and TD busy cycles, TA data stalls and TD TC stalls. Open `/?report=data/strided-tile.json#strided-tile-4` for four waves with a 256 B row pitch or `/?report=data/strided-tile.json#strided-tile-16` for 16 waves with a 384 B row pitch. Each read and write pair shares a vertical scale, including after zooming or hiding a curve. The diagnostic has its own model labels and contributes no error scores.

To reproduce the overlay, start with an existing MemoryKit archive containing `site/data/report.json` and `site/data/catalog.json`. Copy the four public downloads into a separate folder named by `TILE_DIR`. The importer accepts only the reviewed versions of `tile.csv`, `hardware-counters.csv`, `tile-4.png` and `tile-16.png`. It adds those files and a generated report before registering the entries in the catalog. Preserve the existing archive and keep all measurements outside Git.

```sh
python3 scripts/import_strided_tile.py "$TILE_DIR" site/data
python3 -B -m unittest discover tests
node tests/catalog.cjs
```

The timing curves use slopes of wave-clock duration over 1, 8, 64 and 512 rounds with a fitted intercept. Hardware and simulation use matching instrumented images. The hardware reference is the median of five independent processes. Multiply ns by 1.68 for equivalent cycles. Counter runs use a separate uninstrumented gfx942 image from the same source. For each counter take the difference between the 512- and 64-round medians, divide by 448 and divide by the number of waves. Each hardware median uses three runs. Simulated counters use the corresponding two lengths. The TA data stall and TD TC stall comparisons are approximate because observation points can differ. Negative differences near zero are retained.

The main read curve represents both main and #534. The TA experiments independently test a minimum of four active dword destinations per cache line within a SIMD16 slice for merging reads and the original read rule for merging writes. These probes are outside #534.

The **Row stride** views hold width fixed and space the six measured strides equally. Each point uses the actual row stride label in bytes. Both the 4-wave and 16-wave views cover 2, 4, 8 and 16 dwords per row. Switch widths with the arrows or dropdown. A link such as `/?report=data/tile-stride.json&group=4-dwords#tile-stride-16` opens the selected width directly. All 576 hardware counter samples for these views come from one MI300X. The two sweeps use independent counter captures for overlapping cases.

```sh
python3 scripts/import_strided_tile.py --row-stride "$STRIDE_DIR" site/data
```

The row-stride bundle contains `stride.csv`, `stride-hardware.csv` and eight `stride-{waves}-{dwords}.png` charts. The importer keeps the row-width downloads intact. When upgrading from a previous overlay, stage a copy of the original archive in a separate directory and rerun both import commands there. The importer refuses to overwrite an earlier set of results.

## Refresh the v5.8.2 replay

The December 13 inputs and SLAIM job 186 use whole-dispatch time. Strided Tile uses wave-clock time and independent counter runs. Store Ack has its own simulator comparison. Use the active report's method notes when comparing pages.

Keep an immutable copy of the original December 13 data in `ARCHIVE`. Set `REPLAY` to the local job 186 directory, including its plan, binary digests, task index and verified outputs. Use a new `WORK` directory and point `CURRENT` to the most recent deployed data snapshot. Run these commands again after retrieving additional tasks.

```sh
mkdir -p "$WORK"
cp -R "$CURRENT" "$WORK/data"
python3 -B scripts/import_v582.py "$ARCHIVE" "$REPLAY" "$WORK/replay"
python3 -B scripts/stage_v582.py "$WORK/replay" "$WORK/data"
```

The importer verifies the plan, original reports, release SHA, executable digests and dispatch geometry. It rebuilds four reports and six paired CSV files. Failed or incomplete replays leave gaps. The staging step checks model identity, panel order and hardware points, and refuses to replace an existing v5.8.2 result with a missing or different value. It preserves separate diagnostics and their downloads. Review the staged files before publishing. No command starts a replay or deploys the site.
