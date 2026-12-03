# Split circular plot marks in TikZ and PGFPlots

The [original four-marker PGFPlots example](../../test/fixtures/examples/plotmarks/halfcircle-variants.tex)
checks default white, an alternate color, a quarter turn and no secondary
fill. It did not expose two errors: direct TikZ filled the opposite half,
and PGFPlots rotated the diameter but ignored stretch, mirror, shear and
translation for both its plot and its legend. A circular outline alone
cannot reveal whether a reflected mark is correct.

## Native behavior

Read in the local TeX Live 2025 / MacTeX installation:

- `tikzlibraryplotmarks.code.tex` loads `pgflibraryplotmarks.code.tex`.
  Lines 275-329 of the latter define the two marks and the secondary-ink scope.
  The plot-marks manual describes the empty and `none` cases; its installed source is
  `doc/generic/pgf/pgfmanual-en-library-plot-marks.tex`, lines 61-73.
- `pgfcorepathconstruct.code.tex`, lines 85-104, 289-401 and 907-1006:
  the 180-degree arc has two cubic segments. Each quarter uses the tangent
  factor 0.55228475. The circle uses four cubics. PGF applies the coordinate
  matrix to the geometry, not to the physical pen, and surveys control points
  as well as endpoints.
- `pgfmanual-en-tikz-plots.tex`, lines 498-509: `mark options` replaces
  `every mark`. `pgfplots.code.tex`, lines 2007-2025: the line legend actually
  plots three coordinates at 0, 0.3 and 0.6 cm with repeat/phase 2. Its sample
  must use the series' mark, including the legend's own local options.

| Command or key | Result checked |
| --- | --- |
| `\draw ... plot ... coordinates`; `\addplot[only marks]`; `\addlegendentry` | The mark is painted in its data or legend location; no case-specific coordinates. |
| `halfcircle` | Optional lower fill (180 through 360 degrees); diameter and full outline stroked together. The upper half is transparent. |
| `halfcircle*` | Upper fill (0 through 180 degrees) in the current fill ink, optional lower fill in the secondary ink, full outline, no stroked divider. |
| `mark color`, `/pgf/mark color` | Empty/unset means **white**, `none` skips that paint operation, `.` names the current color. `fill` does not overwrite the secondary ink. |
| `mark size`, `line width`, `line cap`, `line join` | Radius is local to the glyph; the pen and its cap/join are independent of the stretch. |
| `mark options` with `rotate`, `xscale/yscale`, `xslant/yslant`, `xshift/yshift` | Transform the fills, diameter and rim about the data point in key order, including negative scale. |

The strict output from `/Library/TeX/texbin/tikztosvg` for the
[four-mark strip](../../test/fixtures/native-split-marks/split-marks-tikz-affine.tex)
has viewBox `0 0 236.426 66.348`. Its orange lower fill contains two cubics
and no explicit close (fill closes it implicitly). The blue rim contains
one line segment plus four cubics, stroked at 0.79701 bp. The reflected
starred mark has separate red/blue fill paths followed by a 1.19553 bp teal
rim with no divider. The marker is painted as paths, not SVG text or an
SVG arrow marker.

This is not a claim of support for arbitrary PGF mark declaration programs,
arbitrary TeX transforms, or all PGFPlots legend layouts.

## Visual acceptance

![Native PDF, strict SVG, browser Render and reopened download, before and after](assets/plotmarks-affine-halfcircles.png)

Against the native PDF, the old browser output passed the original four-mark
control but failed the affine strip, data/legend pair, standalone mark, and
shift-order strip. In particular, the natural mark put orange on the wrong
side of the diameter (7.58 mm maximum native path deviation for that fill).
The PGFPlots samples were rounder and smaller than the data and legend marks
in the reference. After the fix the left/right and upper/lower halves follow
the transformed local axes; the round cap stays round. In the PGFPlots row the
largest measured rim deviation is now 0.0031 mm or less. All five rows pass the
physical checks both when rendering in the editor and reopening its download.
The [signed differences](assets/plotmarks-affine-halfcircles-diff.png) still
show rasterizer antialiasing; this is not a pixel-identity claim.

The separate `latex-examples-csv-line-plot-two-axes` corpus control also
rendered from its CSV tables in JS, MacTeX and strict tikztosvg with no
diagnostics. The horizontal orange series uses untransformed halfcircles;
its marks remain visible. Its right-axis ticks are sparser in JS than in
the reference: whole-chart parity for that example is **not** accepted here.

To reproduce locally from the repo root, use an empty output directory for
the pair. The [driver](../../test/fixtures/native-split-marks/replay.sh)
requires MacTeX, Poppler, librsvg, Chrome with Playwright and the Python
measurement dependencies listed in the script:

```sh
bash test/fixtures/native-split-marks/replay.sh frozen
bash test/fixtures/native-split-marks/replay.sh after
```

Under `outputs/qa/2026-12-03-split-marks/after/`, `tikztosvg-svg/` and
`tikztosvg-png/` are the strict external outputs; `capture/` contains live
Chrome, reopened downloads and native PDF panels. `measurements.json` stores
per-mark geometry and ink comparisons in physical units.
