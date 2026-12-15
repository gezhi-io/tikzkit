# Fixed math accents and multipart anchors

The [physics example](../../test/fixtures/examples/shapes/ellipse-split-physics.tex)
had an over-wide ellipse. Its lower label `p(t)=m\dot q(t)` fell back to an
estimated width of 68.05 TeX pt. That moved the west and east connections,
the diagonal, and the red arrow from `state.lower`. The ellipse algorithm
itself needed no change.

![MacTeX, tikztosvg, Chrome before and after, and page-origin difference](assets/ellipse-split.png)

## Native rules

- MacTeX 2025, `pgflibraryshapes.multipart.code.tex` (ellipse split, line 1373)
  and `pgfmanual-en-library-shapes.tex` (line 1594): the visible horizontal
  radius is the larger of half the minimum width and 1.414213 times the
  wider half-text width plus its inner padding. Outer separation affects the
  anchor, not the paint. The lower origin is at minus half the lower width.
- `fontmath.ltx` (410-422), `doc/generic/knuth-pdf/tex/tex.pdf` (738-742)
  and the CMR, CMBX and CMMI font metrics determine the glyph, skew,
  x-height overlap and script placement. The mark does not advance the pen.
  `\dot`, `\ddot`, `\bar`, `\tilde`, `\acute`, `\grave`, `\breve`, `\check`
  and `\mathring` now share the existing `\hat` construction. Stretchy
  accents, `\vec` and unsupported math families keep their independent fallback.
- In the installed Type 1 faces, `grave` is slot 18, while slot 96 is
  `quoteleft`. The browser initially painted an opening quote over x even
  though the TeX metrics passed. U+02CB now reaches the actual grave outline
  in all 15 packaged Roman and bold optical faces. U+0060 still prints the
  opening quote. The [accent sheet](../../test/fixtures/native-math-accents.tex)
  exercises the difference in the browser.

## Checks

[Native probe](../../test/fixtures/native-math-accent-metrics.tex), in TeX pt:

| Measurement | pdfTeX | TikZKit |
| --- | ---: | ---: |
| Lower width | 54.74535 | 54.74557 |
| East x | 49.01033 | 49.01048 |
| Lower x | -27.37267 | -27.37280 |
| Lower y | -11.90001 | -11.90000 |
| North west x | -34.65556 | -34.65564 |

Chrome rendered the original source in the workbench with the comparison
grid off and a 4x device scale. The physics SVG went from 248.384629 to
239.011823 pt wide, versus 239.012 pt in tikztosvg. The latter draws the
ellipse and divider in a flipped path with butt caps, miter joins and a
nonzero fill. Its separate dot and q glyphs share a baseline. PDF and SVG
reference rasters are 1275 px wide; the Chrome screenshot includes one extra
white pixel because the capture rounds up to an integer CSS width before
applying device scale. Comparisons use the page origin without registration.

Seven gallery inputs with these marks improved against both references.
The physics diagram's normalized ink error against the PDF fell from 59.29%
to 3.99%. The tilde over f is narrower in the commutative diagram, and the
bar and inverse exponent are separate glyphs in the arrow diagrams. The
other two ellipse split controls (math and flowchart) retained their layout.
This does not fix the separate arrowhead clearance in `arrows-declared-aliases-math`
or the dashed curve in `arrows-spaced-angles-math`.

All 713 gallery sources were rerendered in Chrome with no diagnostics. After
accounting for the updated embedded WOFF data, only those seven diagrams and
one unseeded random scatter changed SVG content. The original
[eight high-difference cases](2026-12-08-high-difference-eight.md) retained
their SVG drawing instructions. On the first check, two captures had small
raster differences; all eight repeat captures matched the accepted PNGs.

Local artifacts: `outputs/qa/2026-12-15-ellipse-split/`. Each `refs/<id>/`
contains the original native PDF and PNG, plus `genuine.svg` and `genuine.png`
from `/Library/TeX/texbin/tikztosvg --pdflatex` and `rsvg-convert`. The local
converter reports a cleanup error after writing the SVG; replaying its own
temporary PDF through pdf2svg reproduced every SVG byte for byte. Browser
captures are under `before/browser/` and `verified/browser/`. See
`verified-summary.png`, `verified-detail-summary.png` and `verified-eight-summary.png`.

```sh
pdflatex -no-shell-escape -halt-on-error -output-directory=/tmp test/fixtures/native-math-accent-metrics.tex
node --test test/native-math-accents.test.js test/native-math-hat.test.js test/shapes-multipart-ellipse-split.test.js test/cm-optical-fonts.test.js test/cm-roman10-outlines.test.js
```
