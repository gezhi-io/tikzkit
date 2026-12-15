# Waves, ticks and borders: the last state

The [manual diagram](../../test/fixtures/examples/decorations/pathreplacing-waves.tex)
had five blue wavefronts but only four red ones in Chrome. Both TeX
references have five of each. The missing wavefront also changed the paper
height and shifted the drawing relative to the grid.

![Original MacTeX, local tikztosvg, live Chrome before and after, and twice the absolute difference to MacTeX](assets/decoration-states.png)

## What changed

The 12 original [decoration fixtures](../../test/fixtures/examples/decorations)
were selected in Chrome 158, checked against the editor source and rendered
with the workbench Render button, before (571c5368) and after. No source or
reference was corrected by hand. The comparison grid was off; the gray lines
in the manual figures are part of the TeX. Captures use 384 dpi, the same
page origin and physical scale, without fitting or registering the drawings.
All twelve produced zero diagnostics in both runs.

The table compares the endpoints and cubic controls of the **decoration
strokes** in both SVGs, in PDF points after applying the viewBox and transforms.
The largest Euclidean offset per case is shown, not a pixel match percentage.

| Fixture | Before | After | Visual check |
| --- | ---: | ---: | --- |
| Manual waves | Missing arc | 0.0045 | Five fixed and five growing arcs; the outer red arc clears the bottom margin. |
| Manual ticks | 0.1082 | 0.0303 | The strokes stay normal to the line and the elliptical arc. |
| Manual border | 0.0743 | 0.0254 | Red strokes follow the curve on top of the black source. |
| Expanding, physics | 13.2738 | 0.0114 | The detector lead no longer cuts across the last wavefront. |
| Fixed, mathematics | 11.0352 | 0.0059 | The blue outgoing line no longer starts halfway up the red curve. |
| Fixed, physics | 9.2020 | 0.0054 | The lead and original pen extent agree at the right side. |
| Border, mathematics | 7.5215 | 0.0027 | Shorter outgoing segment, mirrored normals retained. |
| Border, physics | 7.1162 | 0.0048 | The green stroke no longer obscures the field arrow's shaft. |
| Expanding, flowchart | 0.0074 | 0.0074 | Straight control. |
| Expanding, mathematics | 0.0043 | 0.0043 | Raised, mirrored straight control. |
| Fixed, flowchart | 0.0035 | 0.0035 | Straight control. |
| Border, flowchart | 0.0028 | 0.0028 | Straight control. |

The final comparison covered 354 coordinate pairs across 13 paths. The
largest page dimension discrepancy was 0.00734 PDF points. The converter
uses independent M/L and M/C subpaths with a y-flipping transform, no fill,
butt or round caps and miter joins. Caps and joins match; stroke widths differ
by under 0.000014 PDF points. Converter labels are positioned glyph references,
not browser text. These checks do not measure every glyph or arrow tip.
Faint grid strokes and antialiasing still differ between rasterizers.

## MacTeX 2025 sources

- `pgfmanual-en-library-decorations.tex` and
  `pgflibrarydecorations.pathreplacing.code.tex` (36-127): fixed waves
  require a complete width. Expanding waves spend the first width silently;
  a positive remainder can run the zero-width last state. The border's last
  state instead needs a full amplitude. Ticks also paint in final.
- `pgfmoduledecorations.code.tex` (789-812, 1020-1036, 1167-1257, 1411-1504)
  and `pgfmathfunctions.misc.code.tex` (19-87): compare integer scaled points
  and survey each input segment with PGF's vector length. Crossing a corner
  changes the tangent. Exhausting the last object resets its local distance
  before the final tick. Moving over the unused width for a post section
  advances cubic time, but the corresponding line operation does nothing.
- `tikzlibrarydecorations.code.tex` (43-76) applies pre/main/post sections,
  mirror and raise. `pgfcorepathconstruct.code.tex` (85-98, 127-141) records
  the original move, endpoints and both controls for the paper even though
  replacement strokes are the only ones drawn.

A unitless x coordinate of 4 multiplies a scanned 1cm vector: 7,458,716 sp.
Five 8mm widths consume 7,458,715 sp. One sp remains, so the last red arc
runs. Four 1cm widths leave exactly zero. An explicit 4cm coordinate instead
scans to 7,458,719 sp. Rounding the ideal centimeter ratio cannot distinguish
these cases. The live regression counts the states executed by pdfLaTeX
for 16 paths without changing the state definitions.

## Verification and scope

Run `TIKZKIT_TEST_PDFLATEX=1 node --test test/pathreplacing-*.test.js`.
The checks cover `decorate`, `postaction`, `segment length`, `amplitude`,
`angle`, `radius`, `pre length`, `post length`, `mirror`, `raise`, physical
and unitless coordinates, relative steps, line joins, arcs and cubic paths.
This is not a general PGF automaton interpreter. Arbitrary transformations,
expression-derived coordinates and cubic lengths remain approximate.
Nonpositive widths and more than 32,768 steps per subpath produce a warning
and keep the source geometry.

As a separate regression check, the [original eight high-difference
fixtures](2026-12-08-high-difference-eight.md) were rendered again in Chrome
159 at 384 dpi. The eight input hashes, browser SVGs and screenshots matched
the accepted browser run exactly, with zero diagnostics. This compares two
browser runs, not browser pixels against TeX. The full test run passed 4,918
tests with 14 skipped and no failures.

Local QA: `outputs/qa/2026-12-15-wave-states/` contains `before/browser/`,
`final/browser/`, `high-eight/browser/`, `final-summary.png`, `landmarks.json`, `probe.log` and
`refs/<id>/{native.pdf,native.png,genuine.svg,genuine.png}`. Each original
document went through pdfLaTeX and pdftocairo. Independently,
`/Library/TeX/texbin/tikztosvg --pdflatex -p qa-states -o genuine.svg input.tex`
used the original TikZ body, libraries, colors and border. The local converter
returned 1 during directory cleanup after reporting completion. Replaying
pdf2svg on each of its twelve PDFs reproduced each SVG byte for byte. The
SVG panels use rsvg-convert at 384 dpi.
