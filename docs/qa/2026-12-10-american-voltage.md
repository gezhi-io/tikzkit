# Circuitikz: American voltage annotations

This follows the [external current arrow review](2026-12-10-current-annotations.md).
The [original eight high-difference cases](2026-12-08-high-difference-eight.md)
are tracked separately.

![Chrome before and after, original MacTeX, local tikztosvg, and page-origin overlay](assets/american-voltage.png)

| Original circuit | Visible change |
| --- | --- |
| [Controlled sine sources](../../test/fixtures/examples/circuitikz/controlled-sinusoidal-sources.tex) | Two external signs sit above the diamond, with a full math minus instead of a hyphen. The voltage label clears both. The page is no longer 3.487 bp too short. The bottom source's ordinary label retains the slight overlap in the original. |
| [Controlled sources](../../test/fixtures/examples/circuitikz/controlled-sources.tex) | The vertical American source has internal, rotated signs. Its voltage label anchors left of the body, restoring the missing 2.706 bp of page width. The two European diamonds use ordinary labels, not voltage signs. |
| [Basic bipoles](../../test/fixtures/examples/circuitikz/basic-bipoles.tex) | The resistor signs follow its two leads; the reversed voltage source's signs stay inside. The quantities keep the native thin space and upright units. This removes 1.260 bp of excess page height. |
| [Independent sine sources](../../test/fixtures/examples/circuitikz/sinusoidal-sources.tex) | The external signs share a baseline and flank the voltage label symmetrically; the waveform and independent current annotation stay in place. |

## What was verified

- Circuitikz 1.8.3 in MacTeX 2025: `pgfcircpath.tex`, `pgfcircvoltage.tex`,
  `pgfcirc.defines.tex` and `pgfcircbipoles.tex` distinguish saved shape borders,
  sign locations, polarity conventions and internal symbol rotations.
  External source signs use rectangular 120/60 degree border anchors.
  Fixed passive signs use the lead distances, class scale and side instead;
  their paint order need not match the exported Vfrom/Vto order.
- `pgfcirclabel.tex` measures the separate ordinary label. `latex.ltx` preserves
  the height and depth of `+` without painting it in the negative sign
  `$\vphantom{+}-$`. `siunitx.sty` specifies a thin space between value and unit.
  Voltage text inherits the incoming wire pen, not the thicker symbol outline.
- Tested: American plain and sinusoidal sources, controlled diamonds, fixed R/C
  voltage annotations, legacy/RP and EF directions, explicit sides and directions,
  `no v symbols`, scoped distances, sign rotations, class scale and simple
  numeric quantities. Arbitrary transformed passives, the independent `vsourceAM`
  alias, custom symbol programs and general siunitx parsing are not certified.

## Visual evidence

Chrome rendered the original fixtures in the editor without the workbench grid
at 384 dpi. The before build was `65bae301`. References are the original
pdfLaTeX PDF and a separate local `/Library/TeX/texbin/tikztosvg --pdflatex`
compile. The latter's wrapper preserves the drawing, package options and page
border. Its SVG uses outlined glyphs with positioned uses, not HTML text.
`rsvg-convert` rasterized that SVG. The comparison overlays physical pages at
their origins without fitting the ink.

All four pages rendered with no diagnostics. Chrome and the original PDF page
sizes differ by at most 0.00084 bp; the largest measured single-axis glyph
origin error was 0.00428 bp. At 384 dpi, every thresholded ink pixel was
within two device pixels of ink in the other image in both directions.
This is a placement check, not a claim of identical antialiasing.

After these changes the eight original high-difference fixtures were also
rendered again in Chrome at 384 dpi: zero diagnostics and eight SVGs identical
to the preceding reviewed build. Seven screenshots were byte-identical. The MOS
page differed in 128 of 444,000 RGB pixels, by at most 22 gray levels, with
no change to the SVG or its viewport. These eight are not a new full-corpus audit.

Under `outputs/qa/2026-12-10-american-voltage/`, `index.html` opens the full-size
panels; `before/` and `after/` hold Chrome SVGs and screenshots. Each case in
`references/` contains `tikztosvg.svg`, `tikztosvg.png` and `mactex.png`.
The sibling `2026-12-10-american-voltage-oracle/` contains native register traces.

Focused check in bash or zsh:

```sh
node --test test/circuitikz-{american-voltage,passive-voltage,interior-source-signs,controlled-component-labels,source-voltage,voltage-polarity}.test.js
```
