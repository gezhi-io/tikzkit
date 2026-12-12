# Fixed-width captions with a body size switch

The [linear convolution diagram](../../test/fixtures/examples/latex-examples/convolution-linear.tex)
contains two 4 cm, center-aligned captions and two large mathematical titles.
Its grids give a useful reference for comparing the text independently of the
page origin.

## Native construction

- `tikz.sty` loads `tikz.code.tex`. For `text width`, TikZ opens a top-aligned
  minipage. A node's `font=` executes before the alignment registers are set;
  a size declaration in the body executes afterwards. The distinction matters
  for the word spaces, stretch on both sides of a line and final baseline skip.
- An explicit printed hyphen offers a break after the glyph. It does not insert
  a second hyphen. TeX can take this break before it tries dictionary
  hyphenation. The caption reads “Result of point-” / “wise multiplication”.
- The math alphabets are not interchangeable browser fonts. With `amssymb`,
  `amsfonts.sty` declares the blackboard-bold alphabet; `umsb.fd` selects
  the optical face. The source files and license are listed in [Fonts](../fonts.md).
- The full standalone PDF includes 14 interword spaces before the picture:
  TeX retains glue after macro definitions in this document body. Together
  these add 46.492 bp on the left. Removing only the spaces in a separate
  control compile leaves the PGF picture bounds unchanged. This is a document
  layout difference, not an error in the plotted coordinates. The JS output
  in this capture omitted it. The [page/fragment follow-up](2026-12-12-standalone-glue.md)
  fixes the full document while preserving the tight tikztosvg fragment.

## What changed on screen

![Convolution: Chrome before and after, original PDF and tikztosvg, and page-origin overlays](assets/2026-12-10-convolution.png)

Chrome now breaks the caption after the printed hyphen, keeps the two rows
12 TeX pt apart, and paints the filter formula with the native relation spacing
and superscript. The large input/output titles no longer use a smaller, higher
exponent. The reference SVG uses PDF glyph paths and the browser paints SVG
text with embedded MacTeX outlines; this comparison measures their drawn ink.

At 384 dpi, after registering **only** the lower-left grid corner to the
original PDF, both filter-caption rows have the same ink bounds. The result
caption's second row differs by one raster pixel vertically (0.1875 bp).
The 116 cell labels stayed within 0.011 bp of their reference glyph origins.
The untouched tikztosvg page and the browser picture agree in width and height
to 0.001 bp without registration; the original PDF's extra page space remains
visible in the lower-left overlay. No independent scaling was used.

## Alignment control

![Six fixed-width formulas: Chrome before and after, MacTeX, and tikztosvg](assets/2026-12-12-caption-alignment.png)

The [six-node control](../../test/fixtures/native-caption-alignment.tex) repeats
the same formula at left, center and right. The first three switch size inside
the body; the last three set the node font. A standalone math hbox paints all
six down the middle even when the measured paragraph positions are correct.
The renderer now uses the fixed-width paragraph for both paint and bounds.
LaTeX's `\raggedright` preserves the free space at the end of the paragraph;
`\raggedleft` and TikZ's center alignment instead share finite stretch with
the spaces around the relation. All 18 Chrome glyph origins in this fixture
match the original PDF within 0.013 bp horizontally and 0.004 bp vertically.

Re-run the regression with:

```sh
node --test test/node-paragraph-size-switch.test.js test/paragraph-explicit-hyphens.test.js test/native-msbm.test.js
```

The browser comparison used the interactive workbench in Google Chrome, after
its render button was pressed and embedded fonts were ready. The independent
references were pdfLaTeX on the unchanged documents and the local
`/Library/TeX/texbin/tikztosvg --pdflatex` on their picture fragments,
rasterized with `rsvg-convert`. No renderer diagnostics or browser errors
were reported. This does not establish support for general LaTeX page layout,
arbitrary in-paragraph size changes or custom vertical skips after `\\`.
