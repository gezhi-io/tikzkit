# Standalone PGFPlots legends: KIT course dependencies

The [course graph](../../test/fixtures/examples/latex-examples/informatikstudium-kit-abhaengigkeitsgraph.tex)
has a six-row `customlegend` at `(-3,-12)` outside any axis. This comparison
keeps the [preceding node placement fix](2026-12-15-legacy-positioning.md)
in both runs. The old legend forced an 8 pt font, a left edge, 0.42 cm
rows and 0.72 by 0.16 cm samples. The reference centers each label in the
same column, at the normal 10 pt size, with 0.6 by 0.2 cm area samples.

![MacTeX, tikztosvg, Chrome before and after, and unregistered overlays of the same legend window](assets/standalone-legend.png)

## What changed

- After expansion of the example's environment and `\addlegendimage`,
  [standaloneLegend.js](../../src/pgfplots/standaloneLegend.js) recognizes
  the initialize, image and create commands. It passes the entries and
  samples to the [axis legend renderer](../../src/pgfplots/legend.js).
  Numeric `at` pairs use picture coordinates. The parsed list keeps commas
  inside individual braced labels. Picture fonts and explicit legend fonts
  are distinct from `node font`.
- MacTeX 2025: `pgfplots.sty` loads `pgfplots.code.tex`. Lines 1095, 1988,
  2007, 3380 and 5843-6037 set the default cell anchor, left/right
  overrides, line and area samples, image post style and matrix assembly.
  The two `->,sharp plot` images retain their explicit colors and inherit
  `>=stealth'` and `shorten >=1pt` from the picture.
- `pgfmodulematrix.code.tex:431-458` packs the extrema of the individual
  cell pictures. `tikz.code.tex:3883,4092` applies the font in the text
  box and then overrides its depth. The [matrix](../../src/pgfplots/legendMatrix.js)
  uses 3 pt horizontal and 2 pt vertical frame insets, 2 pt text insets
  and 0.15 em depth by default. A measured standalone label no longer
  enlarges the page a second time when its ink has a deep descender.
- `fontenc.sty:79-116` selects the last requested encoding; `t1cmr.fd`
  selects EC Roman for T1 upright medium text. The 10 pt EC Roman TFM
  height for a capital or ascender is 722176 / 1048576 em. Measuring
  that height instead of the OT1 box eliminates the cumulative row drift.
  The [height table](../../src/tex/ecRomanMetrics.js) covers common
  characters of this face only. Unsupported runs, faces and sizes keep
  their existing measurement. Chrome still paints CM glyphs, not SFRM1000.

## Verification

The Chrome workbench used the unedited fixture, Render and loaded fonts, no
grid or reference requests. Native pdfTeX used the original document. Local
`/Library/TeX/texbin/tikztosvg --pdflatex -p qa-legacy` kept the preamble
and 2 mm preview border. Its macOS cleanup exited nonzero after conversion;
replaying pdf2svg on the wrapper PDF reproduced the SVG byte for byte.
The reference page is 803.324 by 561.838 bp; the SVG uses positioned
glyph outlines instead of text or foreignObject. Both draw tips as
paths, with 104 butt-capped strokes and the same 64 miter and 40 round
joins. The panels use an identical page crop at 384 dpi without rescaling
or shifting, including the native PDF and the rsvg-convert SVG raster.

Maximum errors relative to the native frame, in PDF bp (1/72 inch):

| Measurement | Chrome before | Chrome after |
| --- | ---: | ---: |
| Label center x | 27.7183 | 0.0215 |
| Baseline y | 1.6713 | 0.0055 |
| Area sample position or size | 3.4009 | 0.0049 |
| Arrow tip position | 5.5967 | 0.0053 |

The other 100 SVG elements are unchanged. The corrected frame moves the
page origin by 0.165 bp horizontally. The contact with the Numerik node at
the upper right of the frame is present in both references. Glyph outlines
and raster antialiasing are still visibly different in the overlays.

The [regressions](../../test/standalone-custom-legend.test.js) also
check the native media boxes for small mixed labels with a fraction and
two footnotesize labels containing commas. The latter has a thick image
post style but a normal frame. Run:

```sh
node --test test/standalone-custom-legend.test.js test/tex-macro-order-scope.test.js
```

Local evidence: `outputs/qa/2026-12-15-standalone-legend/` contains
`refs/kit/{native.png,genuine.svg,genuine-rsvg.png}`, Chrome
`{before,after}/kit.{svg,png}`, `crops/`, `measurements.json` and
`report.md`. Independent probes for 22 TeX cases (58 rows) are in
`outputs/qa/2026-12-15-standalone-legend-oracle/`. This validates the
expanded recipe, not arbitrary legend programs or full T1 rendering.
