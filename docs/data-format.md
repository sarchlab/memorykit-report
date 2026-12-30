# Report JSON, version 1

Every report is self-contained. Benchmark names, descriptions and plot layouts are data, and are not predefined in JavaScript. The committed example contains all required display fields.

```json
{
  "version": 1,
  "title": "Example report",
  "description": "Synthetic demonstration",
  "models": [
    {"id": "reference", "label": "Hardware", "color": "#b3770b"},
    {"id": "simulator", "label": "Simulator", "color": "#16846b"}
  ],
  "ui": {
    "mean": "Mean",
    "max": "Max",
    "meanRelativeError": "Mean relative error",
    "maxError": "Max error",
    "backToTop": "Back to top",
    "nextBenchmark": "Next benchmark",
    "lastBenchmark": "Last benchmark",
    "navigation": "Benchmarks",
    "pairedPoints": "paired points"
  },
  "summaryDescription": "Mean and maximum absolute relative error over paired nonzero reference points.",
  "benchmarks": [
    {
      "id": "example",
      "title": "Example benchmark",
      "description": "One illustrative experiment.",
      "groups": [
        {
          "title": "Example series",
          "xLabel": "Size",
          "yLabel": "Time (ns)",
          "xMin": 1,
          "xMax": 2,
          "panels": [
            {
              "title": "One panel",
              "points": [[1, 100, 120], [2, 200, 220]]
            }
          ]
        }
      ]
    }
  ]
}
```

## Semantics

- The first model is the reference. Every later model is compared with it.
- Each point is `[x, reference, model_2, model_3, ...]`. Its length is exactly one plus the number of models.
- Every X must be finite. Y values are finite numbers or `null` for missing results.
- Values must already have the units and normalization stated by their axis labels. The frontend does not perform clock or metric conversions.
- An optional group `xFormat: "bytesLog2"` formats X as a byte count. Supply log2(bytes) values and limits in that case.
- Benchmark IDs must be unique and suitable for URL fragments.
- Benchmark, group and model order follow the arrays. An empty benchmark list displays no benchmark sections.
- Mean relative error averages `abs(model - reference) / abs(reference)` over paired nonzero reference points. Maximum error takes the largest value.
- Navigation summaries pool all points in all groups of that benchmark. Different metrics contribute separately. Hidden curves and zoom do not change error statistics.
- Small nonzero reference counters can produce large percentages. Reference zeros are excluded.
- Titles, descriptions, labels and summaries are inserted as text, not HTML.
- Optional provenance can be included in the report description. Real captures and simulation results should live outside Git.

The default synthetic example is served from `examples/report.json`. Use `?report=data/report.json` to select another file. The source is fetched with `cache: "no-store"` every 30 seconds.

## Optional fields

- Set `synthetic: true` on generated reports. The viewer identifies the bundled synthetic example by its path as well. Catalogs reject reports marked synthetic.
- Set report-level or benchmark-level `links` to an array of objects with `label` and `href`. Only same-origin destinations appear. A benchmark's optional `modelLabels` maps model IDs to local display names.
- A group may set `xFormat: "countLog2"` for log2 counts, `xValues` for explicit tick positions, or `zeroLine: true` for a dashed reference line.
- Set `pairedY: true` on a group with an even number of panels to share a Y range between each consecutive pair. Only visible curves contribute to that range.
- Equally spaced categories use `xValues` set to consecutive integers starting at zero and an equally long `xLabels` array containing the physical values. Points store the category index in their first column. Ticks, tooltips and zoom summaries use the labels.
- A benchmark may give each group a unique `slug`. The URL query parameter `group` selects its slug or `all`. Unknown values open the first group.
- Set `errorMetric: "symmetric-time"` on a group to compute panel errors as `abs(simulated - reference) / min(simulated, reference)` over positive pairs. Navigation and catalog summaries continue to use the reference denominator. Coverage divides the number of pairs by the number of finite, nonzero reference values. Setting `showErrors: false` excludes a group from these summaries and hides its panel statistics.
- Charts in a row share the X window. Each panel scales Y independently. A zoom applies the same fraction of each panel's Y range.

## Archive catalog

See [the MI300X metadata template](../examples/mi300x-catalog.json). The catalog contains a `title`, `description`, `snapshot` label and ordered `sections`. Each section supplies a title, description, optional links, a same-site `source` file in `data/`, and ordered benchmark `ids` from that file. Keep benchmark IDs unique across the main sections for unqualified fragment links. Empty sections are omitted.

Optional `supplements` provide additional views of the same benchmarks. Each entry names a `source` and an existing section `title`. Supplementary entries are accessible by report URL and excluded from the main index. The source reports retain their own measurement and build metadata.


A section can include `diagnostics`, an array of objects with their own `source` and `ids`. These entries appear in search and navigation under that section. The overview counts them separately and skips score calculation. Mark their groups with `showErrors: false` to hide per-panel percentages as well.

## Single-launch wave start summary

The MI300X single-launch study uses its own version 1 file, `site/studies/single-wave.json`. It contains the measurement `date` in YYYY-MM-DD format, `device` set to `MI300X` and a non-empty `cases` list. Optional provenance consists of `imageSha256` and the full `commits` for `v583` and `pr542`. The study is linked from Pre-CU alongside `empty-kernel-relaunch`.

A case is identified by HIP stream type (`default` or `explicit`), `wg` workgroups and `threads` per workgroup. Each of `n` fresh processes performs one instrumented launch. The explicit case creates one nonblocking stream. All times are in ns. For each process, subtract the earliest first wave-clock read from every first read. This excludes any common delay before the first read.

- `p05`, `p10`, `p50` and `p90` hold percentiles of those relative starts at each fixed position. Use index `workgroup_id × ceil(threads / 64) + wave_in_workgroup`, with both IDs starting at zero.
- `spread` holds the latest relative start per launch. `span` holds the latest end read minus the earliest first read per launch. Each array has `n` values. They are sorted independently to remove process order. Their percentiles use linear interpolation between adjacent ranks at `(n − 1) × p`. Read these statistics from the distributions directly. A percentile curve can combine samples from different launches.
- `fastestSpan` is the minimum span. `fastestStart` and `fastestSpread` describe one complete launch with that span. Every position comes from the same process.
- Each available `sim.v583` or `sim.pr542` supplies a `start` array with the same indexing and its own time zero, plus optional `span`. A missing model or span stays absent from the corresponding plots.
- Each panel's MAE averages the absolute difference in ns between simulated and selected reference delays for all WGs in that window, including zeros. The launch-level distributions always use the complete kernel.

To prepare an approved summary, run `python3 scripts/import_wave_start.py /path/to/reviewed-summary.json` and `python3 -B tests/test_wave_start.py`. The importer validates the listed fields and sorts the two distributions independently. It accepts only the reviewed summary format. Keep source captures and the archive outside Git.
