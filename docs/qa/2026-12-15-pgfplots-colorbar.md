# PGFPlots colorbar placement

These four original figures were rendered in Chrome at 384 dpi with the
workbench grid off. `85629ee0` is the baseline. Each row shows the same
area of the page without independently fitting or aligning the drawings.

![Native PDF, local tikztosvg, Chrome before and after, and an overlay at the page origin](assets/pgfplots-colorbar-placement.png)

The numbers below are the vertical distance between the colorbar frame and
the nearest extreme of the projected plot frame, in PDF points (1/72 inch).
They measure the paths, not the whitespace around the text.

| Original figure | Chrome before | Chrome after | MacTeX PDF | tikztosvg |
| --- | ---: | ---: | ---: | ---: |
| [Pipeline risk](../../test/fixtures/examples/pgfplots/colorbar-top/algorithm.tex) | 31.2851 | 21.6725 | 21.6720 | 21.6719 |
| [Energy density](../../test/fixtures/examples/pgfplots/colorbar-top/physics.tex) | 8.7029 | 0.1992 | 0.1982 | 0.1953 |
| [Normalized position](../../test/fixtures/examples/pgfplots/colorbar-top/math.tex) | 8.8839 | 8.8839 | 8.8842 | 8.8828 |
| [Bottom bar](../../test/fixtures/examples/pgfplots/colorbar-orientations/flowchart.tex) | 28.0410 | 28.0410 | 28.0402 | 28.0391 |

`Pipeline risk` and the mesh used to sit too far below the bar. Without a
parent title, the upper vertex of the energy plot now meets the bar at the
half-stroke clearance. Neither the normalized saddle plot nor the bottom bar
acquired another shift. All four browser renders have zero diagnostics.

## Local source and behavior

- TeX Live 2025, `pgfplots.sty` and `pgfplots.code.tex:927-929,1142-1201,7570-7650`:
  `colorbar horizontal` sets `at` and `anchor` separately from the `colorbar
  shift` style. `parent axis.above north west` combines the inner west and
  outer north. The parent's `title` contributes its actual TeX box above the
  default `6pt` title shift. Both painting and bounds now use this placement.
- `tikz.code.tex:5382-5416` freezes the named anchor as a point. For these
  figures, `yshift=0.3cm` cancels the preset `-0.3cm`. Resetting
  `colorbar shift/.style={}` after the orientation removes that preset;
  resetting it before the orientation does not.
- `pgfplots.code.tex:9035-9046,10650-10690` and `pgfmoduleshapes.code.tex:531-556`:
  numerical `at={(0.5,1.08)}` is evaluated later in the parent's description
  coordinates. The inverse transform cancels child translations. Native
  probes with `yshift` of 0, 0.3 and 0.6 cm placed the bar at the same height.

The surface cases use `\begin{axis}`, `\addplot3[surf]`, `width`, `height`,
`view`, `domain`, `y domain`, `samples`, axis labels, `grid=major`,
`colorbar style`, `xtick` and `xticklabel pos=upper/top/right`. Matrix plots
also exercise left, right and bottom mixed anchors, `xshift`, `yshift`, and
width or height based on `\pgfkeysvalueof` for the other parent dimension.
Arbitrary child transforms, detached colorbars and all PGFPlots styles are
not covered. The close title/tick spacing in the physics and bottom examples
is present in the native documents too.

## Verification

```sh
TIKZKIT_TEST_PDFLATEX=1 node --test test/pgfplots-colorbar-top.test.js \
  test/pgfplots-matrix-colorbar.test.js
```

Local evidence is under `outputs/qa/2026-12-15-pgfplots-colorbar/`: `before/`
and `after/` contain workbench screenshots and SVGs, `details/` contains
overlays, and `refs/<case>/` contains the original `native.pdf`, `native.png`,
`genuine.svg` and `genuine-rsvg.png`. The last two are from
`/Library/TeX/texbin/tikztosvg --pdflatex` and `rsvg-convert` with the same
preamble and border. The macOS wrapper reported a temporary-directory cleanup
warning after conversion; the SVGs were checked against a replay of the wrapper.
Native anchor probes are under `outputs/qa/2026-12-15-colorbar-oracle/`.

The reference SVG paints a gradient, separate butt-cap, miter-join strokes
and reusable glyph outlines. Chrome uses the same frame and tick geometry
with embedded Computer Modern text, not HTML overlays. Subpixel raster
differences remain along glyphs, fine gridlines and mesh edges.

The [original eight high-difference figures](2026-12-08-high-difference-eight.md)
were also re-rendered in Chrome. All eight SVGs and screenshots matched their
accepted browser baselines byte for byte. This is a regression check, not a
claim that browser pixels are identical to a PDF raster.
