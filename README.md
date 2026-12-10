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

## Load your own report

Place your report at `site/data/report.json` and open:

```text
http://localhost:8000/?report=data/report.json
```

The `site/data/` directory is ignored by Git. Keep captures and large measured or simulated datasets outside this repository. Report files are fetched every 30 seconds. Changes to values update existing plots, and changes to the benchmark definitions rebuild the layout.

See [the data format](docs/data-format.md). Model columns follow the model order in the JSON. Missing values use `null`, and relative errors exclude zero-valued hardware points.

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
```

The smoke check verifies mobile and desktop layout, known synthetic errors, global toggles, fullscreen plots, loading a new benchmark from JSON, and the missing-file state.
