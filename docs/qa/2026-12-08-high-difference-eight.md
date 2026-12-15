# Eight high-difference cases: native and browser review

These are **all eight** cases classified as high difference in the 713-case
December 3 survey, not a new sample. Both browser runs used Chrome at the same
physical size and 4x device scale, with the workbench grid off. We selected the
original fixture, checked the editor text and clicked Render. The baseline was
Git revision `15edce4476`; no fixture data or target images were changed.

![Before and after Chrome, original MacTeX, local tikztosvg, and an unregistered page-origin overlay for all eight cases](assets/high-difference-eight.png)

| Original fixture | Difference and correction |
| --- | --- |
| [MOS nodes](../../test/fixtures/examples/circuitikz/mosfet-nodes.tex) | The gate, channel, arrows and G/S/D leads were too small. Enhancement-mode NMOS and PMOS now share the Circuitikz construction for painting, anchors and bounds. The PMOS gate dot uses the unscaled reference length. The 96 dpi page changed from 175 x 133 to the native 185 x 150 px. |
| [Cache table](../../test/fixtures/examples/latex-examples/cache-4-way-associative.tex) | Single- and double-digit tags now share the left edge. LaTeX row struts, column glue, header double rule and baseline marks replace a uniformly centered matrix. The annotation spans the indicated rows, and the paragraph keeps its page width. |
| [Jordan block](../../test/fixtures/examples/latex-examples/jordan-normal-form-block.tex) | The equation, delimiters, diagonal dots and zero-advance marks share a math layout. The two fit overlays use the actual marked node corners instead of guessed cell sizes. |
| [Copy shadow](../../test/fixtures/examples/shadows/copy-shadow-path.tex) | The blue border is drawn over an already translucent fill: `opacity=.5` writes separate stroke and fill alphas. Neither the positive `.5ex` offset nor the gray `0.2pt` grid needed changing. |
| [Common circle contact](../../test/fixtures/examples/tkz-euclide/line-circle-common-result.tex) | At scale 1.25 the blue contact and its label belong at upper right, not lower left. Fixed-point transformed anchors and the directed-angle test determine the result order before `common=C`. The regression also checks scales 1 and 1.5 and a translated line. |
| [Semilog algorithm](../../test/fixtures/examples/pgfplots/log-axes/algorithm.tex) | The curve was already correct. The plot now uses the native 27 minor grid strokes over three decades, the measured clearance for the x title, and the actual marked-sample and text cell widths in the boxed legend. |
| [Log-log powers](../../test/fixtures/examples/pgfplots/log-axes/math.tex) | The power-of-ten tick labels, including negative superscripts, determine the title clearance. The y title no longer shifts the plot frame to the left of its native page position. |
| [Scientific ticks](../../test/fixtures/examples/pgfplots/scientific-number-templates/algorithm.tex) | The stated lower bound is 0.0001, not zero. The four horizontal grid rows and four points now project on the correct interval; the axis title clears the scientific tick text and its unit. |

## References and limits

- MacTeX 2025: `pgfcirctripoles.tex` and `pgfcirc.defines.tex` for MOS scaling;
  `tkz-tools-eu-intersections.tex` and `tkz-euclide.sty` for contact ordering;
  `pgfplotsticks.code.tex`, `pgfplotscoordprocessing.code.tex` and `pgfplots.code.tex`
  for survey limits, grid passes, title anchors and matrix legends.
- `array.sty`, `latex.ltx` and `fontmath.ltx` supply the table registers, math
  spacing and diagonal-dot construction. `tikzlibraryshadows.code.tex` copies the
  foreground paints before drawing; `tikz.code.tex` assigns both paint alphas.
- Each original document was compiled locally. Six additional SVGs came from the
  usual local `tikztosvg --pdflatex` run. The cache table fails in its ordinary
  wrapper, and the default gallery path for Jordan falls back to the native PDF.
  For the two SVG panels shown here we instead put the original text and overlay
  together in one standalone picture, preserved the inner node separation and
  2 mm border, and ran pdfTeX twice inside tikztosvg. The second run read its
  **own** remembered positions. PDF fallbacks were not counted as tikztosvg.
- The rightmost column overlays the current browser and original PDF from the
  page origin without translating or fitting either drawing. Gray is common ink.
  Tiny differences in outline antialiasing and glyph placement remain. This
  does not certify arbitrary tabular preambles, nonuniform circle transforms,
  all transistor families or all PGFPlots axes.
- The original 96 dpi ink-threshold triage still flags both logarithmic grids
  and the shadow. Their thin strokes can be lighter than its cutoff in Chrome
  but darker in the PDF raster. Vector positions and stroke widths, the strict
  SVG panel and the 384 dpi overlay were checked instead of widening tolerances
  or making the grid artificially darker.

On December 12, after the standalone layout and legacy style changes, all
eight original fixtures were selected and rendered again in Chrome at 384 dpi.
The final SVGs matched the December 8 accepted SVGs byte-for-byte, with no
diagnostics. The first fresh PNG capture also matched those eight saved PNGs;
repeat captures can vary slightly in stroke antialiasing. These are regression
checks against the verified outputs, not a claim of identical pixels to MacTeX.

On December 15 the [3D tick and math symbol changes](2026-12-15-3d-tick-clearance.md)
were checked against these same eight inputs. All eight Chrome SVGs matched
the accepted versions, with no diagnostics. One earlier capture of the semilog
plot differed at 2,850 pixels; a repeat and the final 384 dpi capture matched
all eight accepted PNGs. This compares browser runs, not Chrome against pdfTeX.

## Focused regression tests

Run from the repository root. With local pdfLaTeX and PyMuPDF installed, the
opt-in checks also measure the original PGFPlots title centers and legend anchors:

```sh
TIKZKIT_TEST_PDFLATEX=1 node --test test/copy-shadow-paint.test.js \
  test/tkz-euclide.test.js test/interpreter.test.js \
  test/tikzmark-math-overlay.test.js test/marked-layout-variants.test.js \
  test/pgfplots-scientific-log-frame.test.js test/pgfplots-boxed-legend-anchors.test.js
```

To recreate the two remembered-overlay reference SVGs and their PNGs with the
local tikztosvg binary, run:

```sh
node test/fixtures/remembered-overlays/render-reference.mjs outputs/qa/remembered-overlay-reference
```
