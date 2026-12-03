# CSV two-axis automatic tick density

Canonical gallery ID: `latex-examples-csv-line-plot-two-axes`. Use the public
[`csv-line-plot-two-axes.tex`](../examples/latex-examples/csv-line-plot-two-axes.tex)
and both original [CSV files](../examples/resources/csv-line-plot-two-axes).
No public source or table is duplicated here. The two tables contain 147 and
630 observations; their primary and secondary series paint 1,554 data markers.

## Replay

Use a checkout containing `62d09314c92f1f04e472532678cf8fd764c289cb`, with
the locked Node dependencies installed. Requires MacTeX's local pdflatex and
tikztosvg, Poppler, librsvg, Chrome, Playwright, and Python with PyMuPDF,
Pillow, SciPy and NumPy. Set `PW` to a Playwright `index.mjs` if not installed
under the project or the local npm cache. From the repo root, in an empty
output directory:

```sh
qa="$PWD/outputs/qa/2026-12-03-auto-ticks"
python3 -B test/fixtures/native-auto-tick-density/replay.py frozen "$qa"
python3 -B test/fixtures/native-auto-tick-density/replay.py after-final "$qa"
```

The optional last argument is `prepare`, `browser`, or `measure`; default is
all three. Additional isolated snapshots may use `after-<name>`. The original
runtime comes from a pinned git archive. The final capture's renderer, fonts
and complete workbench are fingerprinted against the workspace. The manifests
in the ignored output stage byte-identical inputs under their original bare
table names, so the original TeX can compile without rewriting a path. Both
CSV hashes, the direct MacTeX PDF raster, and the strict reference are
checked. When last turn's `csv-control` exists, its native raster and strict
SVG must also match.

## Reading the result

`native-originals/` contains the independent PDF and 384 dpi raster. A
separate instrumented MacTeX compilation in `native-probe/` logs PGFPlots'
native physical lengths, unscaled ranges, candidate and filtered tick values
before formatting. Its raster must be identical to the uninstrumented PDF.
Primary x suppresses zero at the intersection; the primary left-y labels
0.5, 1, 1.5 and 2 correspond to raw values 5M, 10M, 15M and 20M. The
native right side prepares 0 through 300 in increments of 50.

For each stage, `capture.json` records the actual Chrome editor Render,
reopened download and same-browser strict SVG; `tikztosvg-svg/` holds the
strict converted reference. `measurements.json` separates the physical tick
strokes (calibrated against CSV data, not OCR), printed labels, frame sizes,
zero locations, all four curves, and the legend. Absolute, frame-relative
and normalized marker differences are reported separately. The 0.020 mm
geometry gate applies to data positions in their plot frame, not equality of
the page or all glyphs. The strict SVG has outlined labels; their ink is
measured directly. Font names from librsvg's PDF conversion are not the
browser's active fonts: use the recorded Chrome families and real screenshots
for text. Right-label ink area is integrated from pixel darkness and its
vertical center is measured relative to its own tick, with no image fitting.

`comparison.png` shows the complete pages at a common physical scale. The
fixed page windows in `right-ticks.png`, `left-scale.png` and `legend.png`
make the three added tick strokes/labels, restored curve heights, multiplier
and legend legible. `diff.png` and full-resolution `signed/` pairs retain
the independent PDF vs strict origin difference. Density and frame acceptance
do not imply pixel identity or identical numeral weight.

## Right-numeral acceptance

After a capture, run `python3 -B test/fixtures/native-auto-tick-density/right_glyphs.py FINAL_STAGE --baseline BASELINE_STAGE`.
Use the ordinary `after-<name>` replay for the new runtime. The glyph baseline
is **4dc2d99f**, not this suite's older tick-density `frozen` stage: use a
capture from that archived runtime or its portable-identical prior
`2026-12-03-auto-ticks/after-final`. On another machine an `after-<name>`
capture made at that commit is suitable. The chart, both CSVs, original PDF
pixels and strict SVG must match between the two stages. The baseline by
itself exits nonzero; the paired check requires all 14 frozen failures and
all 14 final passes.

For each digit string in both editor Render and reopened Download, compare
to the strict native SVG reopened in that same Chrome at 384 dpi. Measure
black ink relative to the actual tick, not the fitted page or a text bounding
box. Limits: two device pixels plus 0.002 mm vector rounding for center and
side bearings, 0.20 mm symmetric ink distance, and 5% integrated ink area
(independent of the thresholded shape). The per-label results and artifact
hashes are written to `right-glyphs.json` in each stage.
