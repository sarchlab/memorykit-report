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
- The report and each benchmark may supply optional `links` as `[{"label": "Download samples", "href": "data/samples.csv"}]`. Links may navigate within the same site.
- Optional provenance can be included in the report description. Real captures and simulation results should live outside Git.

The default synthetic example is served from `examples/report.json`. Use `?report=data/report.json` to select another file. The source is fetched with `cache: "no-store"` every 30 seconds.
