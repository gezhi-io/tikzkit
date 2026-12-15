# Declared arrows: tip origins, pens and page bounds

The [map](../../test/fixtures/examples/arrows/declared-aliases-math.tex)
had a blue tip touching B and two black tips inside the bottom labels.
The shafts already stopped in the right places. The renderer had used the
node border as the origin of every tip, even for paths drawn to positive x.

![MacTeX, local tikztosvg, Chrome before and after, and twice the absolute difference from MacTeX](assets/declared-arrows.png)

## Native rules

- MacTeX 2025: `pgflibraryarrows.code.tex` (angle 90) and
  `pgfmanual-en-library-arrows.tex` show why the declared end can differ
  from the last painted coordinate. `pgfcorearrows.code.tex` (779-815,
  876-945 and 1096-1115) maps `\pgfarrowsleftextend` and
  `\pgfarrowsrightextend` to the back and tip ends. Rigid tips shift
  by the tip end, the shaft shortens by tip end minus line end, and
  successive tips advance by tip end minus back end plus separation.
  `pgfcorepathusage.code.tex` adds `shorten <=` and `shorten >=` to both
  distances. Reversal swaps and negates the ends before placement.
- In the map, `very thick` means 1.2 pt, so the forward offset is
  `6 * (.5 + .25 * 1.2) = 4.8` pt and the reverse offset is .6 pt.
  At `thick` these become 4.2 and .4 pt. The reference uses separate SVG
  paths, not markers. The blue shaft ends at (73.263, 37.837) bp and
  the tip matrix translates to (73.261, 37.837) bp relative to the picture
  origin. Their local zero line end is shared, including on the 18 degree bend.
- `pgfcoregraphicstate.code.tex` (211-258) and the scoped arrow drawing
  code preserve the incoming pen. `\pgfsetbuttcap`, `\pgfsetroundcap`,
  `\pgfsetrectcap`, `\pgfsetmiterjoin`, `\pgfsetroundjoin` and
  `\pgfsetbeveljoin` apply in source order. The [stroke probe](../../test/fixtures/declared-arrow-strokes.tex)
  checks the default, inherited round and square pens and an explicit
  square/bevel override. The orange tip used to be missing.

## Reference disagreement

The [bond graph](../../test/fixtures/examples/arrows/declared-combine-bondgraph.tex)
declares `\pgfarrowsdeclarecombine[\pgflinewidth]` inside the document.
In `standalone.cls` (249-252, 669-686 and 1085) the ordinary document box
retains the following space; the converter's `crop,tikz,multi=false`
wrapper crops to the picture. A pdfTeX box probe measured 14,095,719 versus
13,877,266 scaled points. The difference is one CMR10 word space. Ending
the declaration with `%` removes exactly that space. Neither the width of
the nodes nor their internal coordinates changed. TikZKit follows the
original 218.265 bp PDF here, not the 214.944 bp wrapper. Alias and triple
helpers additionally expand one literal space in the installed PGF macros.

## Verification

- Original documents: pdfLaTeX and `pdftocairo -r 384`. The local
  `/Library/TeX/texbin/tikztosvg --pdflatex` ran with each preamble and
  border restored via a package, then `rsvg-convert` rasterized at 384 dpi.
  The converter reported a cleanup error after writing the SVG. Each SVG
  matched a separate `pdf2svg` replay of the converter's own PDF byte for byte.
- The workbench ran in Chrome at 4x device scale with the grid off, checked
  the editor text, rendered again and waited for fonts. The sheet uses
  page-origin alignment with no registration. All 17 gallery cases and
  the pen probe improved against the native raster and had no diagnostics
  after rendering. The remaining differences include the small-caps tree
  caption, vector accents and antialiasing. Arbitrary TeX programs and
  multiple independent paint passes within one tip are not covered.
- Local files: `outputs/qa/2026-12-15-declared-arrows/` contains
  `refs/<id>/{native.pdf,native.png,genuine.svg,genuine.png}`,
  `{before,verified}/browser/<id>.{svg,png}` and `verified-summary.png`.
  The [eight high-difference cases](2026-12-08-high-difference-eight.md)
  were rendered again at 384 dpi. All eight browser screenshots matched
  their accepted browser PNGs byte for byte; that is not pixel identity
  with TeX.
- In a second capture of the 17 originals, median page-origin ink error
  against the native page fell from 14.173% to 5.468%. This is the sum
  of absolute RGB differences divided by the sum of the darker ink per
  channel. The extra pen probe is not part of that median.
- The 713-case browser sweep had no diagnostics. Besides the 17 declared
  arrow examples, only the unseeded scatter example changed SVG: its 20
  random points moved. Fifteen identical SVGs had small raster differences
  at 96 dpi. No screenshot threshold or reference image was changed.

```sh
TIKZKIT_TEST_PDFLATEX=1 node --test test/arrows-declared*.test.js test/standalone-leading-glue.test.js
```
