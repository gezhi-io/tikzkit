# Cylinder text anchors and page bounds

Six unchanged [shapes.geometric fixtures](../../test/fixtures/examples/shapes)
in the Chrome workbench, before (`6eb6c699`) and after. The final column
shows twice the absolute RGB difference to MacTeX on white. All panels for
a given row share their page origin and scale. No content fitting or image
registration was used to compare the renderings.

![MacTeX, tikztosvg, browser before and after, and difference for six cylinders](assets/cylinder-ports.png)

## Visual review

| Example | Observed change | Ink difference to native | To tikztosvg |
| --- | --- | ---: | ---: |
| [Event store](../../test/fixtures/examples/shapes/cylinder-anchors-flowchart.tex) | Both black links now slope toward the second line of text. The checkpoint arrow and caption move down with its baseline. | 27.46% to 4.16% | 26.83% to 3.70% |
| [Pressure gauge](../../test/fixtures/examples/shapes/cylinder-anchors-physics.tex) | The gauge, inlet, red tap and formula are no longer high. The left and bottom margins shrink to the physical outline. | 63.05% to 3.96% | 62.38% to 2.97% |
| [Volume formula](../../test/fixtures/examples/shapes/cylinder-anchors-math.tex) | The left cap and the red end point align with the reference page. | 26.06% to 1.64% | 26.06% to 1.83% |
| [Storage pipeline](../../test/fixtures/examples/shapes/cylinder-data-flow.tex) | The final upright store no longer adds a phantom cap below the diagram. Height falls from 55.280 to 48.473 PDF points (native 48.472). | 25.24% to 7.21% | 25.56% to 6.84% |
| [Rotated cylinders](../../test/fixtures/examples/shapes/cylinder-manual-catalog.tex) | The page includes the upper half of the pen on the tallest end. Captions and connecting arrows keep their relative positions. | 29.73% to 6.51% | 29.32% to 6.36% |
| [Volume and pressure](../../test/fixtures/examples/shapes/cylinder-volume-physics.tex) | Control: the empty tank, dimension arrows, dashed centerline and formulas stay in place. | 3.69% to 3.69% | 2.41% to 2.41% |

Ink difference is the sum of absolute channel differences divided by the
sum of the darker ink in each channel. Thin strokes are very sensitive to
subpixel translations. Remaining differences include antialiasing, glyph
outlines and PGF fixed-point rounding. Native and tikztosvg themselves
differ by 0.46% to 2.28% on these diagrams.

## Source and implementation

- TeX Live 2025, `pgflibraryshapes.geometric.code.tex` (4019-4412) and
  `pgfmanual-en-library-shapes.tex` (679-787): the short radius is saved
  before minimum width stretches the other radius. The center of the text
  is not the center of the whole outline. Border rotation leaves text upright.
  The outline owns the page bounds, with half the stroke width for drawn
  nodes. The text must not add a symmetric copy of the cylinder at its center.
- The packed box records width, height and depth once. In a frame centered on
  the box, `base` is at (depth minus height)/2, `mid` adds 0.5ex in the node
  dimension font and `text` starts half a box width to the left of `base`.
  Aligned rows reference the final baseline; a text-width vtop references
  the first one. Geometric scale applies after font selection.
- `pgfmathcalc.code.tex` (268-279, 366-467): compare the external angle with
  the cylinder corners to select a side or end arc. For an arc, bisect its
  angle interval in the unrotated frame. The PGF zero-degree wrap can select
  a different point than an ideal ellipse hit. The gauge's saved `mid` and
  `mid east` really differ in y by 0.12335 TeX points.
- Checked `shape aspect`, `shape border rotate` (quarter turns), `minimum
  width/height`, inner and outer separation, custom body/end fills, text and
  math, explicit text dimensions, `font`, `node font`, `scale`, and named
  anchors used with `right=of`, `calc`, `Latex` and `Stealth`. Arbitrary-angle
  incircle borders and general oblique-ray clipping are not covered here.

## Verification

- Compiled each unchanged document with MacTeX pdfLaTeX and rasterized the
  PDF with pdftocairo. Separately ran
  `/Library/TeX/texbin/tikztosvg --pdflatex -p qa-cylinder -o genuine.svg input.tex`
  with the same TikZ body, libraries and 4pt standalone border. All six
  invocations exited 1 **after** conversion during temporary-directory cleanup.
  Replaying pdf2svg on each converter PDF reproduced the SVG byte for byte.
  The SVGs contain y-flipped cubic paths, nonzero fills, butt caps, miter
  joins and separate transformed arrow paths. Positioned glyph uses replace
  text and marker elements. Rasterized with rsvg-convert at 384 dpi.
- Chrome 158: selected each fixture, verified the editor source, clicked
  Render, disabled the comparison grid and captured the SVG at 4x. An
  initial 1600-wide screenshot repeated a tile in the pipeline only. All six
  SVGs were unchanged in a 2592-wide viewport; three wide runs gave identical
  screenshots. A 1280-wide 1x capture also shows the entire pipeline. Zero
  diagnostics. All six page dimensions agree within 0.016 PDF points.
- 176 independent `\pgfpointanchor` samples on the six diagrams: largest
  absolute x/y discrepancy fell from 13.568/9.075 to 0.029/0.007 TeX points
  or less. A second live test compares 432 anchors on 36 nodes across four
  rotations, including a fraction, scripts, plain and empty text. Maximum
  coordinate error there: 0.0104 TeX points or less.

Run `TIKZKIT_TEST_PDFLATEX=1 node --test test/shapes-geometric-cylinder.test.js`.
Local artifacts: `outputs/qa/2026-12-15-next-review/` contains `baseline/`,
`wide/`, `checked/`, `desktop/`, `refs/shapes-cylinder-*/genuine.svg`,
`native.png`, `genuine.png`, `metrics.json` and `orientation-errors.json`.
