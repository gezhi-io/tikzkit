# CircuitikZ variable capacitors and their labels

The [unmodified fixture](../../test/fixtures/examples/circuitikz/variable-capacitors.tex)
draws four capacitors and a gray dashed line between the saved wiper and tip.
Before this change the compact body got shorter but its label stayed high.
The excess white space made both rows of wires sit too low on the page.

![Original pdfLaTeX and tikztosvg pages, Chrome before and after, and same-origin overlays](assets/variable-capacitors.png)

## What the source specifies

MacTeX / TeX Live 2025, CircuitikZ 1.8.3. The entry point is
`tex/latex/circuitikz/circuitikz.sty`; the files below are under
`tex/generic/circuitikz/`. The manual's variable-capacitor and tunable-direction
entries describe the `vC` alias and the pre-1.3.3 switch.

- `pgfcircbipoles.tex:915-955,1110-1152,1269` sets the capacitor class
  dimensions in source order. `vC` and `variable capacitor` use the same
  local shape. Default reference length 1.4 cm, width .2 and height .6
  give .28 cm between plates and .84 cm of plate height. A short lead
  does not resize the body. The compact example overrides the scale (.8),
  width (.3), height (.45) and modifier thickness (.5); narrow changes
  only width (.15). These local changes do not leak into the next draw.
- `pgfcirc.defines.tex:694-818` and `pgfcircpath.tex:126-163` place the
  body at the original midpoint. The [shared frame](../../src/extensions/circuitikz/bipoleGeometry.js)
  keeps the class scale, local reflection and path angle separate.
  `invert` reflects x, `mirror` reflects y. `name` / `n` expose plate
  contacts, compass anchors, `W` / `wiper` and `tip`. Lowercase `w` is west.
- The [capacitor](../../src/extensions/circuitikz/capacitors.js) saves
  `tunable width * width * .5 * scale * Rlen` with PGF math, but paints
  `tunable width` (default 3) times the already halved plate gap.
  The two differ by 20 sp on the default body. The local
  `bipoles/fix tunable direction=false` switch flips only the painted
  arrow. The modern direction returns when the key becomes true.
- `pgfcirc.defines.tex:322-352,420-442` defines the fill-only `latexslim`
  end. The shared [arrow code](../../src/extensions/circuitikz/wiperArrow.js)
  shortens the shaft by six times `.28pt + .3 * modifier pen`. The
  reference SVG uses a flipped y matrix, butt caps, miter joins, a
  0.3985 bp lead, 0.797 bp plates and a closed three-cubic head, not an
  SVG marker. The compact shaft alone drops to 0.3985 bp.
- `pgfcirclabel.tex:113-296` uses the numeric border, not the arrow tip.
  For the horizontal upper labels, the baseline is 1.1 times the plate
  half-height plus .75 ex and the label distance. The shared
  [label layout](../../src/extensions/circuitikz/passiveLabels.js) handles
  `l`, `l^`, `l_`, upright and sloped labels. Positive uniform zoom scales
  coordinates; `transform shape` also scales the finished formula box.
- `fontmath.ltx:59-80`, CMR7/CMBX7/CMMI7 metrics and TeX sections
  752-759 and 1186 explain the extra gap in `C_{\mathrm{default}}`.
  [Math layout](../../src/tex/mathBox.js) now shapes adjacent roman
  letters before attaching scripts. Interior letters lose their italic
  correction even without a kern, while terminal corrections, pair kerns,
  ligatures and ordinary math italic remain distinct. An explicit control
  space uses the surrounding text size, not the subscript size.

## Visual check

The workbench rendered the same source in Chrome at 384 dpi, grid off,
with no reference requests, browser errors or diagnostics. The baseline
is `4c7b50c6`. No resizing or recentering was applied to the comparisons.
One bp is 1/72 inch; one sp is 1/65536 TeX pt.

| Measurement | Chrome before | Chrome after | MacTeX | tikztosvg |
| --- | ---: | ---: | ---: | ---: |
| Page height (bp) | 107.3488 | 99.2724 | 99.2720 | 99.2720 |
| Upper wire y from page top (bp) | 35.1007 | 28.2821 | 28.2830 | 28.2812 |
| Distance between f and a starts (bp) | 3.0267 | 2.4699 | 2.4687 | 2.4701 |
| Distance between g and a starts (bp) | 4.0783 | 3.9711 | 3.9751 | 3.9716 |

The maximum local glyph-origin error against MacTeX fell from 14.2306 to
0.0108 bp. The compact label now sits lower, both rows line up, the legacy
arrow points down and the narrow plates still meet their leads. Relative
ink mismatch (sum of absolute gray differences divided by the darker ink
at each pixel, summed over the page) dropped from 85.85% to 17.96% against
MacTeX and from 85.23% to 6.27% against tikztosvg. The two references
themselves differ by 16.88%, mainly along antialiased edges.

The original PDF and the converter wrapper have identical page boxes,
content streams and text traces. The local converter reported status 1
during cleanup; replaying its retained PDF through pdf2svg reproduced its
SVG byte for byte. Its PNG was made using rsvg-convert, not the PDF raster.
A separate `scale=2,transform shape` workbench check also matched the
magnified original CMMI10, not a substituted 20 pt face.

## Regression coverage

```sh
node --test test/circuitikz-variable-capacitors.test.js test/native-math-alphabets.test.js
```

Local pdfTeX controls checked 90 plate and label layouts (88 tunable
arrows, 87 named tunable bodies, one anonymous and two fixed controls).
Maximum errors were below .0004 TeX pt per coordinate. Separate DVI/TFM
checks compared 147 formula widths, heights, depths and glyph origins within
4 sp. Chrome rerendered the [eight high-difference fixtures](2026-12-08-high-difference-eight.md)
with unchanged SVG and PNG bytes and no diagnostics.

Local, untracked evidence lives in `outputs/qa/2026-12-15-variable-capacitors/`:
`refs/variable-capacitors/{native.png,genuine.svg,genuine-rsvg.png}`,
`before/`, `after/`, `control/`, `report.md`, `controls.json` and
`high-eight-final/`. The sibling directory ending in `-oracle/` contains
the TeX probes and `roman/boxes.csv`.

This is partial CircuitikZ support. The checks do not certify nonuniform
shape transforms, arbitrary label styles, every PGF arrow declaration, or
math alphabets outside the supported Computer Modern families.
