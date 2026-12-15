# Multiline labels and slanted fractions

This review followed the [original eight large differences](2026-12-08-high-difference-eight.md).
The eight original inputs were re-rendered in Chrome at 384 dpi. Both their SVGs
and their captured pixels matched the accepted browser baseline on the first run.
On a second run the line-circle image differed at one antialiased pixel (184, 145)
out of 763,776, with identical bounds. All eight SVGs remained byte-identical.
This detects regressions, not pixel identity with TeX.

![MacTeX, tikztosvg, Chrome before and after, and the amplified page-origin difference](assets/multiline-node-math.png)

## What changed

- [Agent and environment](../../test/fixtures/examples/latex-examples/agent-environment-diagram-rl.tex):
  the path label printed literal `\newline{}` and clipped two words. With
  `align=left,text width=1.8cm` it now reads as five lines: Zustand, the
  subscripted x with its comma, Kosten /, Belohnung, and the subscripted r.
- [Two states](../../test/fixtures/examples/latex-examples/hidden-markov-model-abc.tex)
  and [three states](../../test/fixtures/examples/latex-examples/hidden-markov-model-abc-2.tex):
  rows A, B and C start in the same column. The first and last fractions no
  longer touch the outline. The edge and loop labels use the same optical sizes.
- [Linear functions](../../test/fixtures/examples/latex-examples/linear-functions.tex):
  the fractional coefficient, product dot and variable in the legend now
  share one math list. Differences in dashed strokes remain outside this change.
- [Units](../../test/fixtures/examples/units/math-mode-units.tex):
  the browser rendered broken red TeX fragments in two rows. It now paints
  upright km/h and m/s squared, including the nested 5pt superscript.
  A separate 55pt-wide `\small` test matches the native baselines at 0, 11, 22
  and 34pt. The MDP and three-state-symbol examples are unchanged controls.

## Native rules

MacTeX 2025, under `/usr/local/texlive/2025/texmf-dist/tex`:

- `generic/pgf/frontendlayer/tikz/tikz.code.tex` builds a minipage for
  `text width` and an alignment of hboxes for unwrapped `align=left` rows.
  `latex/base/latex.ltx` forces a break for `\newline`. The contents before a
  break can still wrap. Math array separators do not end the surrounding row.
- `latex/units/units.sty` delegates `\unitfrac` to `\nicefrac[\mathrm]` after
  the optional value and tight 3mu space. `latex/units/nicefrac.sty` selects
  script or scriptscript and raises the numerator by the difference of two
  M heights. The slash stays at the surrounding size with -2mu and -1mu kerns.
  At 10pt, pdfTeX measures `\nicefrac{6}{10}` as 15.29178pt wide, 7.5pt high
  and 2.5pt deep. The numerator rises 2.05pt.
- `generic/pgf/modules/pgfmoduleshapes.code.tex` derives circle radii from
  the measured text box and a fixed-point normalised vector. For the three-state
  fixture, tikztosvg emits a circle path of radius 21.4651 PDF pt, a flipped
  y transform and glyph uses at y=46.300, 58.255 and 70.211. The glyphs are
  outlines, not HTML. TikZKit places native CM glyphs on the same baselines.

## Verification

Run `node --test test/multiline-node-math.test.js test/circle-multiline-nicefrac.test.js test/text-package-macros.test.js test/renderer.test.js test/svg-renderer.test.js`.

Local artifacts: `outputs/qa/2026-12-15-corpus-review/`. The sheet uses
pdfTeX with `pdftocairo`, `/Library/TeX/texbin/tikztosvg --pdflatex` with
`rsvg-convert`, and the workbench Render button in Chrome 159 at 4x with
the comparison grid off. All eight SVGs in `refs/*/genuine.svg` were checked
against independent replays of pdf2svg on the converter's own intermediate PDF.
This checks output validity despite a nonzero exit during temporary file cleanup.
The last column doubles absolute channel differences, without fitting or moving
the images. Font and line antialiasing still differ.

The separate 96 dpi survey reused the previous references and the same scoring
rules. All 713 sources rendered without diagnostics. Three cases moved from
medium to low difference. The remaining high scores are the two log grids
and copy shadow described in the original review. The scan is a triage tool:
80 reference conflicts, four missing comparisons, three non-independent
comparisons and one multipage document remain outside the ordinary tiers.

This is not full package support. Text-mode fractions, `ugly`, `loose`, arbitrary
font declarations across rows, and custom `\\[skip]` are not covered here.
