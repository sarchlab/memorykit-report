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
