# PGFPlots: 3D tick labels, title clearance and logarithmic grids

Chrome 159 rendered the nine unchanged `compat=1.18` fixtures in the workbench
at 384 dpi. We checked the editor source, clicked Render, hid the comparison
grid and waited for fonts. The panels share one scale and page origin. The last
column doubles absolute RGB differences against the original MacTeX PDF.

![Native, tikztosvg, browser before and after, and residual differences for nine axes](assets/pgfplots-3d-tick-clearance.png)

## Results

| Fixtures | What changed |
| --- | --- |
| [Extra ticks: algorithm](../../test/fixtures/examples/pgfplots/3d-extra-ticks/algorithm.tex) | The red `budget` label at z=8 overlapped Throughput. The blue `handoff` at x=2.5, rotated 12 degrees, crowded Pipeline stage. Both now clear the titles. The page went from 287.151 x 179.531 to 300.955 x 194.815 PDF points; the reference is 300.952 x 194.813. |
| [Extra ticks: physics](../../test/fixtures/examples/pgfplots/3d-extra-ticks/physics.tex) | Only the red dashed extra grid belongs at z=10. The extra label now clears Intensity and no longer collides with a duplicate regular power. |
| [Extra ticks: math](../../test/fixtures/examples/pgfplots/3d-extra-ticks/math.tex) | The blue scripted numbers at x=5 and 50 now have a symbol-font asterisk. The height of the 7 pt formula changed from 6.76781 to the native 5.34416 TeX pt. The red base-2 label stays on the y edge. |
| [Log surface: math](../../test/fixtures/examples/pgfplots/zlog-axes/math.tex) and [physics](../../test/fixtures/examples/pgfplots/zlog-axes/physics.tex) | The powers on z are 0, 2, 4, 6 instead of 1, 3, 5, and 0, 2 instead of -1 through 3. Spurious minor grid lines have disappeared from the physics surface. |
| [Tick labels: algorithm](../../test/fixtures/examples/pgfplots/3d-tick-labels/algorithm.tex) | Rotated, north-east anchored stage names set the x-title clearance. The escaped percent in the z template no longer consumes a backslash's width. |
| [Base 2](../../test/fixtures/examples/pgfplots/zlog-axes/algorithm.tex), [trigonometry](../../test/fixtures/examples/pgfplots/3d-tick-labels/math.tex), [units](../../test/fixtures/examples/pgfplots/3d-tick-labels/physics.tex) | Browser SVGs were byte-identical to the baseline. This includes the intentionally empty middle z label. |

All nine ran without diagnostics. Across the 27 axis-title centers, the largest
coordinate difference from pdfTeX relative to `axis description cs:0,0` was
0.02052 TeX pt. Neither side of any page differed from the reference size by
more than 0.024 PDF pt. Thin lines, text and point edges still show antialiasing
differences. These checks do not cover all PGFPlots styles or arbitrary log bases.

## Native rules

- MacTeX 2025, `pgfplots.sty` and `pgfplots.code.tex`: 3D descriptions have
  distinct linear and logarithmic minimum tick counts. `pgfplotsticks.code.tex`
  (358-497, 888-924, 1610-1684) projects a corner of the **page-aligned** label
  box onto the outward normal. Ordinary and extra passes share the maximum and
  accumulated shifts. For the algorithm example the native x extent grows
  from 17.21663 to 35.95514 pt, and z from 17.42766 to 31.33435 pt.
- `pgfplotscoordprocessing.code.tex` (1951-1952, 2256-2257) and
  `pgfplotsticks.code.tex` (1936-2100, 2221-2292, 2404-2446): add the 0.001 pt
  margin before dividing the log register span. Convert to display powers for
  truncation but compare half steps in the original basis. A sweep of 16 ranges,
  3 bases (default, 2, 10) and 3 minimum counts (3, 4, 6) matched 144/144
  native major tick sequences within 0.004 exponent units.
- `tikz.code.tex` (1129-1130, 3856-3888) and `pgfmoduleshapes.code.tex`
  (888-960): a label's `font` changes the text, not the outer em padding.
  `fontmath.ltx` (150, 297) maps math `*` and `\ast` to CMSY slot 03.
  Text and operator names still use their roman asterisk.
- `/Library/TeX/texbin/tikztosvg --pdflatex` emits paths and outlined glyph
  references, not HTML or SVG text. The y-flipped drawing has butt caps and
  miter joins; regular and extra tick widths are 0.19925 and 0.79701 PDF pt.
  Local cleanup returned a nonzero status after writing the files. Replaying
  `pdf2svg` on each converter PDF produced byte-identical SVGs. The original
  documents were compiled separately. We rasterized with `rsvg-convert` and
  `pdftocairo`, respectively.

## Recheck

```sh
TIKZKIT_TEST_PDFLATEX=1 node --test test/pgfplots-3d-tick-clearance.test.js test/native-operators.test.js
```

Local artifacts under `outputs/qa/2026-12-15-3d-tick-clearance/` include
`refs/<id>/{native.png,genuine.svg,genuine.png}`, `before/browser/`,
`verified/browser/`, `probe.log`, `log-results.json` and `verified-summary.png`.
The [original eight high-difference cases](2026-12-08-high-difference-eight.md)
were also rerendered independently; they are not counted among these nine.
