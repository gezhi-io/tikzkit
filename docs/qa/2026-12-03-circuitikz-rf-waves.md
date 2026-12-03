# Circuitikz radio waves and harmonics

The [receiver fixture](../../test/fixtures/native-rf-waves/rf-manual-overlay.tex)
uses the two signal layers from the installed Circuitikz 1.8.3 manual
(`circuitikzmanual.tex`, lines 5840-5856). In paint order:

```tex
\draw[gray](ant1.right) node[harmonics, xscale=2, anchor=left](){};
\draw[thick](ant1.right) node[waves, xscale=2, anchor=left](){};
```

At commit `34925b5d` the editor drew the two DIN antennas and their frequency
label, with empty space between them. There was no diagnostic. The reference
has a narrow, fine gray fan underneath a wider, heavier black one. The test
does not substitute the six waves built into a transmitting antenna.

## How the shapes work

In local TeX Live 2025, `tex/generic/circuitikz/pgfcircmonopoles.tex`
(lines 51-52 and 580-681) defines both the saved anchor square and a separate
clipped drawing. `pgfcirc.defines.tex` defines the RF scale and component-ink
settings. The shape code does **not** select RF body thickness or fill.

| Property | `waves` | `harmonics` |
| --- | --- | --- |
| Half width of anchor square | RF-scaled length times `monopoles/waves/width` | RF-scaled length times `monopoles/harmonics/width` |
| Half width used to paint | Both use `monopoles/waves/width` (default `.5`) | Same, even when the saved square differs |
| Radii, with `s` = half the painted half width | `n*s/2`, n = 8 down to 2 | `n*s/8`, n = 32 down to 2 |
| Half-height at the wide edge of the clip | `2s` | `s` |

The circle centers lie at `x=-2s` in node coordinates; the clip ends at `x=2.1s`.
The clip limits the *strokes*, including their thickness. Complete circles
outside it do not increase the page size. The named `left/right/top/bottom`
and compass anchors belong to the square. `text` puts the left side of the
label at its northeast corner and centers the measured text vertically there.

The [unequal-width example](../../test/fixtures/native-rf-waves/rf-unequal-widths.tex)
separates those registers visually using marked anchors. The [quarter-turn](../../test/fixtures/native-rf-waves/rf-natural-waves.tex)
and [oblique](../../test/fixtures/native-rf-waves/rf-natural-harmonics.tex)
examples have no imposed canvas and test the natural bounds.

The [audio placement example](../../test/fixtures/native-rf-waves/rf-audio-placement.tex)
uses the measured north attachments of the manual's actual microphone and
loudspeaker (lines 3742-3745), without substituting a JS drawing for them.
In `tikz.code.tex` (lines 1006-1020 and 1070-1080), a core direction key sets
the opposite anchor and inserts a shift into the current transform. Hence
`scale=.7,left=5pt` leaves a 3.5pt gap, not the 5pt gap of
`left=5pt,scale=.7`. Bare `right` leaves no gap.
The orange rulers mark the horizontal anchor positions *below* the fans.
Placing one directly on the blue arc obscured the ink being measured:
in the first reopened-SVG comparison, that produced a spurious 0.665 mm
nearest-blue-pixel discrepancy despite matching vector coordinates.
The unobstructed measurement uses the same pen and thresholds.

## Reference SVG

The local `/Library/TeX/texbin/tikztosvg` receiver SVG has a
`0 0 157.056 89.024` viewBox. Its gray fan is one 0.3985bp path with 31
closed subpaths (124 cubic segments); the black fan is one 0.79701bp path
with seven (28 cubics). Each is clipped by its own triangle; both use butt
caps, miter joins and no fill. The converter also emits rectangular clips,
a page-axis flip, and glyph outlines referenced with `use`. Neither a marker
nor a text character is used as a substitute for a wave. The regressions
compare painted and clipped geometry, not this particular SVG encoding.

The scope is `\node` and inline `node` with either shape (including
`shape=...`), transform/anchor options, labels, stroke ink and line width;
`\ctikzset` reads `bipoles/length`, `RF/scale` and the two monopole widths.
This is not the TikZ path decoration also called `waves`. The original
manual diagram's TV symbol and SI quantity formatting are not certified here.

## Browser and export replay

The checked-in [comparison](assets/circuitikz-rf-waves.png) presents the
native PDF, strict SVG, frozen/final editor and frozen/final reopened SVG
at one physical scale. The [difference sheet](assets/circuitikz-rf-waves-diff.png)
includes PDF vs. strict SVG as a reference-to-reference control.

At the receiver centerline, 7 black strokes cover 7 of the 31 gray ones:
the result should show **7 black and 24 gray crossings**, not 38 separate
lines. The live browser crossing positions differ from the expected positions
by at most 0.023 mm. In the width example the red fan and its label have
different layout widths by design; the two rotation examples check that
the page follows the clipped fan, not the outer circumference.

Across all five fixtures, the largest measured vector difference from the
native PDF was 0.00156 mm. At 384 dpi, the maximum nearest-ink distance from
the PDF was 0.094 mm in the editor and 0.148 mm in reopened downloads.
This is not a claim of pixel identity. The accepted run had no new
diagnostics, browser errors or failed requests.

On a Mac with the indicated TeX Live installation, Chrome and the local QA
dependencies, use a **fresh output directory**:

```sh
qa="$PWD/outputs/qa/rf-waves-replay"
bash test/fixtures/native-rf-waves/replay.sh frozen "$qa"
bash test/fixtures/native-rf-waves/replay.sh after "$qa"
TIKZKIT_TEST_PDFLATEX=1 node --test test/circuitikz-rf-wave-nodes.test.js
```

The `after/` directory contains the original `tikztosvg-svg/` files, their
384 dpi librsvg renders in `capture/rsvg/`, and the actual Chrome screenshots
in `capture/live/` and `capture/download/`. `measurements.json` records the
fixture and renderer fingerprints, physical geometry, raster comparisons,
diagnostics and browser errors. No size fitting or image registration is used.
The recorded run is under `outputs/qa/2026-12-03-rf-waves/acceptance/`.
