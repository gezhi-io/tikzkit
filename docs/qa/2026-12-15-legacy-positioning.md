# Legacy node placement: KIT course dependencies

In the [original graph](../../test/fixtures/examples/latex-examples/informatikstudium-kit-abhaengigkeitsgraph.tex),
`right of=datenbanken, below of=datenbanken` means **two** moves of 3.5 cm.
Choosing just one put Algorithmen II a row too high. Its successor
Programmierparadigmen completely hid Rechnernetze, and ICPC moved up with it.
The input file has not changed.

![Fixed page windows showing MacTeX, local tikztosvg, Chrome before and after, and native overlays](assets/legacy-positioning.png)

## Rules checked

MacTeX 2025, PGF 3.1.11a:

- `tikz.sty` loads `tikz.code.tex` even without the positioning library.
  Its node scanner accepts names, option groups and `at (...)` in source order.
  Each of the eight classic compass keys resets the anchor to center, replaces
  the target and appends a shift. Later `at` or `anchor` replaces only that setting.
- `tikz@addtransform` defers the radius lookup. All moves use the first
  component of the **final** `node distance`, even with `2cm and 3cm`.
  `pgfcorepoints.code.tex` projects the polar radius; bare lengths are in TeX
  points. The manual source `pgfmanual-en-tikz-shapes.tex` distinguishes a
  diagonal radius from two full perpendicular steps.
- Local rotations and scales affect subsequent moves. The enclosing coordinate
  transform is reset for placement unless `transform shape` is active.
  `tikzlibrarypositioning.code.tex` instead keeps a single library shift, as
  in `right=of A`. Its gap survives a later classic move. Named styles,
  repeated keys and simple nested node stacks share the classic vectors.

## Measurements

The workbench rendered the unchanged sources in Chrome at 384 dpi with the
comparison grid disabled and no reference requests. Before: `4ab6f07c`.
Values below are measured from rendered outlines in PDF points (bp, 72/in),
from the top left of the page. No fitting or translation was applied.

| Geometry | MacTeX | Chrome before | Chrome after |
| --- | ---: | ---: | ---: |
| Datenbanken to Algorithmen II, right | 99.2139 | 99.2115 | 99.2114 |
| Datenbanken to Algorithmen II, down | 99.2139 | 0 | 99.2114 |
| Rechnernetze to Programmierparadigmen, down | 99.2139 | 0 | 99.2114 |
| Page height | 561.8380 | 462.8254 | 562.0380 |

All 25 rendered centers are within 0.17 bp horizontally and 0.20 bp
vertically of the native page. The incoming edges now reach the correct
row. Separately, 90 picture-space centers matched native `pgfpointanchor`
within 0.0001 cm: KIT (25), Kalman filter (5), classic keys (32), mixed
and modern keys (16), and transformed scopes (12).

The [commutative diagram](../../test/fixtures/examples/latex-examples/commutative-diagram.tex)
and [eight high-difference fixtures](2026-12-08-high-difference-eight.md)
retained their previously checked SVGs and Chrome PNGs byte-for-byte.
No renderer diagnostics appeared. To rerun the native positioning tests:

```sh
POSITIONING_PDFLATEX=/Library/TeX/texbin/pdflatex node --test test/native-positioning-targets.test.js
```

## References and limits

The native PDF used the original document. Local `/Library/TeX/texbin/tikztosvg`
used `--pdflatex -p qa-legacy` to preserve the preamble and 2 mm preview
border. The wrapper's PDF-to-SVG replay was byte-identical despite a macOS
cleanup error after conversion. `rsvg-convert` rasterized the SVG at 384 dpi.
The reference uses positioned glyph outlines, not browser text. Both renderers
draw arrowheads as paths, with 104 butt-capped strokes, 64 miter and 40 round
joins in the KIT graph. The missing row came from positioning, not missing ink.

The [follow-up custom legend check](2026-12-15-standalone-legend.md) corrects
the smaller left-aligned labels shown here. Small sloped labels have minor spacing differences.
This check does not cover arbitrary repeated local transform keys or full
TikZ layout inside text. Local captures and overlays are under
`outputs/qa/2026-12-15-legacy-positioning/` (`refs/kit/genuine.svg`,
`refs/kit/genuine-rsvg.png`, `refs/kit/native.png`, `after/kit.svg`,
`after/kit.png`, `summary.png`, `kit-residuals.png` and `high-eight-final/`).
