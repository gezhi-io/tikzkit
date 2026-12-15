# Pictures in LaTeX tables: B-tree evolution

[Original document](../../test/fixtures/examples/latex-examples/b-tree-3-evolution.tex) |
[Layout](../../src/engine/tabularPictures.js) |
[Geometry checks](../../test/tabular-picture-layout.test.js)

The article contains **eight pictures in one table**. This is an additional
fixture, not the [eight high-difference fixtures](2026-12-08-high-difference-eight.md).
Chrome previously centered the pictures vertically, the caption widened the
first column, and a horizontal rule took no space. By the last row the child
nodes were more than 16 PDF points too high. The left picture on the first
row is intentionally shorter; its bottom, not its center, lines up with the
one on the right.

![Original MacTeX and tikztosvg above Chrome before and after, then page-origin overlays](assets/tabular-pictures.png)

## Measured results

Chrome 158, workbench Render button, grid off, original source verified,
96 CSS dpi at device scale 4. Both runs used the same page origin and white
padding only at the right and bottom. No content alignment, resizing to match,
or reference image in the JS renderer. Baseline: `ea325826`. Browser diagnostics:
zero before and after. Distances below are in PDF points (bp).

| Measurement | MacTeX | tikztosvg | JS before | JS after |
| --- | ---: | ---: | ---: | ---: |
| Page width | 398.488 | 398.488 | 410.932 | 398.489 |
| Page height | 231.377 | 231.377 | 211.319 | 231.377 |
| Divider x | 184.211 | 184.211 | 198.833 | 184.210 |
| Third horizontal rule y | 104.030 | 104.031 | 88.286 | 104.029 |
| Maximum absolute numeral x / y drift from MacTeX | 0 / 0 | 0.000 / 0.001 | 14.759 / 16.311 | 0.004 / 0.002 |
| Maximum horizontal tip drift relative to child | 0 | 0.002 | 2.615 | <0.001 |

The yellow outlines now use the same thick pen as the inner splits. All four
arrow tips meet the intended x coordinates. The differences that remain are
mostly at antialiased edges, the root dots and text outlines. The caption
origins differ from MacTeX by up to 0.028 bp. RGB ink mismatch (sum of absolute
channel differences divided by the sum of the darker ink per channel) went
from 86.907% to 5.946% against MacTeX and from 86.620% to 1.026% against
tikztosvg. The two reference rasterizers themselves differ by 5.523%.

## Source checks

- TeX Live 2025, `latex.ltx`: `\@array`, `\@tabclassz`, `\@xargarraycr`,
  `\@arrayrule`, `\hline` and `\@xhline`. The standard 10pt article has
  a 12pt strut (8.4pt above and 3.6pt below), 6pt column padding on each
  side and 0.4pt rules. A real empty row still reserves a strut. A trailing
  row terminator does not introduce one. Plain vertical rules straddle the
  join; `array.sty` reserves their width. The fixture uses the kernel version.
- `tikz.code.tex`, `pgfcorescopes.code.tex`, `pgfsys.code.tex`: the default
  baseline is the lower picture extent, a bare `baseline` is 0pt, and
  coordinate baselines are evaluated after the picture. The outer pen
  remains painted even though entering the inner picture resets PGF's
  line-width register. Measured the original table as 388.60133 by
  220.86327 **TeX pt**, excluding the 2mm border, via pdfTeX box traces.
- `pgflibraryshapes.multipart.code.tex`, `pgfmoduleshapes.code.tex`:
  bare part anchors are text origins. The outer text font is already active
  inside the nested picture. A real trailing space adds one CMTT10 advance
  (5.24995pt); its absence adds nothing. A saved inner anchor without
  `remember picture` does not acquire the placement of the outer box.
- `preview.sty` and `prtightpage.def`: border after box measurement.
  Compiled the article unchanged. For the separate SVG reference used
  `/Library/TeX/texbin/tikztosvg --pdflatex -p qa-tabular -o genuine.svg input.tex`
  with the original TikZ preamble, `\standaloneenv{tabular}` and 2mm border,
  then `rsvg-convert` at 384 dpi. This wraps the entire table once. The CLI
  returned 1 during cleanup after writing the SVG. A replay on its own PDF
  produced the same SVG bytes; all 110 drawing records and 29 text traces
  agreed with the original PDF. The reference uses explicit paths, butt caps,
  miter joins, nonzero fills, y-flipped transforms and positioned glyph uses,
  not SVG text or markers.

## Related cases

The other five nested-node fixtures were also rendered in Chrome at 96 dpi
and compared to the local corpus references. All five page sizes now match.
The final column shows the residual difference against MacTeX.

![Five B-tree fixtures with two references, browser before and after and absolute difference](assets/tabular-related.png)

Run `node --test test/tabular-picture-layout.test.js test/shapes-multipart*.test.js test/pgfplotstable*.test.js`.
Local evidence is under `outputs/qa/2026-12-15-tabular-pictures/` (not shipped),
including `report.md`, `after/` and `refs/b-tree-3-evolution/genuine.svg`.
Probes live in the sibling directory ending in `-oracle`.

Supported here: l/c/r, empty intercolumn material, explicit row skips, ordinary
and double rules, inline pictures and text, and a single nested node picture.
This does not implement arbitrary nested TeX, paragraph columns, spans, custom
table registers, or remembered cross-page coordinates. The JS vertical divider
is one continuous path rather than seven adjoining row segments.
