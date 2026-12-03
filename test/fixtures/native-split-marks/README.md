# Native split plot marks

The unchanged public control is `../examples/plotmarks/halfcircle-variants.tex` (ID `plotmarks-halfcircle-variants`). The four originals below live here, each in `<id>.tex`. Link to these sources rather than copying them into the gallery.

| Canonical ID | Native witness |
| --- | --- |
| `split-marks-tikz-affine` | Four independent direct plots. Grey backing exposes transparent halves; rotate, x/y scale, both slants, reflection, different line widths, fill/outline colors, and both forms of `mark color=none`. |
| `split-marks-pgfplots-legend` | Four PGFPlots data marks and the two actual legend samples, with a measured axis frame, legend box, and A/B labels. |
| `split-marks-natural` | A single reflected, sheared starred mark. No artificial bounds: measure the physical page, native cubic control hull, and unclipped painted margins separately. |
| `split-marks-shift-order` | Two ordered x/y shifts before/after rotation, scaling and reflection. Round/bevel and square/round cap/join states; black ticks identify unshifted data x positions off the marks. |

These are runnable originals based on the installed PGF `pgflibraryplotmarks.code.tex:275-332`, not claimed to be verbatim manual examples. The unstarred form strokes the diameter and rim; the starred form paints its primary half and strokes only the rim. White is the default secondary paint; `none` skips that paint. The legend is PGFPlots' actual standard legend image (`pgfplots.code.tex:2007-2027`). No general `cm` transform or alignment to image content is used.

## Replay

On macOS use MacTeX (verified: TeX Live 2025), Poppler, librsvg, Google Chrome, Node with the project lockfile installed (`npm ci`), and a Python with PyMuPDF, Pillow, NumPy and SciPy. The script finds Playwright in the repo or the npm cache; otherwise set `PW` to an installed `playwright/index.mjs`. From a checkout containing the frozen commit:

```sh
qa="$PWD/outputs/qa/2026-12-03-split-marks"
bash test/fixtures/native-split-marks/replay.sh frozen "$qa"
bash test/fixtures/native-split-marks/replay.sh after "$qa"
```

Use a fresh destination. Stages refuse to overwrite a snapshot; `after-<name>` permits a new runtime in the same root. The optional last argument is `prepare`, `browser`, or `measure` (default: all three). The frozen runtime is a real `git archive` of `912867b99ae74e563c65107c6cee275b6031dbb6`, archive SHA-256 `ee59650231e69cd7b0bf2989be34e056f2b2e29bd795d94bc377594cef8b857d`. It is checked before use. The after snapshot includes uncommitted runtime files; its renderer, fonts, and complete portable runtime are checked against the actual workspace.

The replay runs `/Library/TeX/texbin/pdflatex` directly on each canonical source, verifies the separate workbench-reference compilation used those source bytes, and checks the original PDF PNG hash. For strict references it requires the installed `/Library/TeX/texbin/tikztosvg`, checks the untouched picture body plus the declared standalone border wrapper, then rasterizes with `rsvg-convert -b white -d 384 -p 384`. The shared converter's arrow-default restoration is recorded, not silently removed. Each row is entered in the real Chrome workbench; Render must detach the previous SVG, and the saved Download SVG is opened in a new page at intrinsic size. The strict SVG is opened the same way as a rasterization control. No crops, fitted previews, or translations are substituted for the physical panels.

## Reading the evidence

In each stage, `capture.json` records browser results, source, fonts and artifact hashes. `measurements.json` records actual curves, widths, centers, diameters, half paints, native color probes, glyphs and signed differences. Geometry and page deltas are in mm and limited to **0.020 mm**. Color-specific symmetric ink distance is limited to **0.20 mm** and glyph ink to **0.45 mm**, using the established physical QA utilities. One pixel at 384 dpi is 0.066146 mm. The absolute vector check includes the control points of every cubic; the separate center-relative check does not hide registration errors. The frozen run must reproduce the original half-paint and transformed-rim failures; the unchanged corpus and both independent reference controls must stay green.

- `native-originals/`: direct original PDFs and PNGs. `after/tikztosvg-svg/<id>.svg`: canonical strict reference per ID.
- `after/frozen-to-after.png`: PDF, strict/librsvg, frozen/final Render, frozen/final reopened Download. `after/diff.png`: six signed comparisons with native physical origins preserved.
- `after/signed/`: full-resolution overlays. Files ending in `-RGB.png` stack the red, green, blue plane differences so equal-saturation fill swaps cannot disappear in a monochrome overlay.
- The original corpus intentionally has large marks on its middle x axis: the first three obscure part of their tick labels in the PDF too. Text extraction, visible glyph ink and actual loaded browser fonts are checked separately; no label is added or moved.

In the December run, a preliminary rectangular RGB filter mistook the upper red rim's antialiasing for the orange lower half: pixel (731,178) of the strict SVG reopened in Chrome is (255,64,64), red over white. This produced a false 3.63802 mm distance even for that native control. The raw run is retained in `frozen/raw-rgb-box-measurements.json`; replay uses the shared foreground coverage model and unchanged physical tolerances.
