# Independent frames and ticks on a two-axis CSV chart

The [public example](../../test/fixtures/examples/latex-examples/csv-line-plot-two-axes.tex) overlays a middle axis and a right-hand axis in one picture. Previously the second axis inherited the first one's undersized rectangle: the orange plateau was too low, the right zero was misplaced, and the labels 50, 150 and 250 were missing. The fix is in axis sizing and tick preparation, not in the CSVs or the example.

![Original PDF, strict tikztosvg, before and after in the editor and reopened SVG](assets/pgfplots-dual-axis-frames.png)

![Right ticks and the ends of the four curves at equal physical scale](assets/pgfplots-dual-axis-ticks.png)

## Native behavior

Read in the local TeX Live 2025 tree (`tex/generic/pgfplots/`):

- `pgfplots.scaling.code.tex`, lines 146-176: each axis converts the requested outer dimensions to an inner frame; the usual reserve is 45 TeX pt in each dimension unless `scale only axis` applies. There is no lookup for a preceding axis with similar dimensions.
- `pgfplots.code.tex`, lines 6252-6373 and 6603-6650: limits and enlargement sides are prepared before scaling. Numeric subkeys are ordered: `{upper,abs=3}` enables both sides; `{abs=3,upper}` changes only the upper limit. The pre-1.3 y scale-label style uses the top-left axis-description point and a south-west anchor, rather than the modern tick-label placement.
- `pgfplotsticks.code.tex`, lines 1936-1968, 2143-2159 and 2397-2512: choose tick spacing from the axis length and tick-count settings, then filter the candidate ticks to determine what is actually painted. Counting candidates outside the frame would give a false pass.

Both frames measure about 381.791 by 182.621 TeX pt. After native fixed-point enlargement, the primary y interval is `[-2000122,22000122]`; the secondary data `0..299` spans `[-29.90182,328.90182]`. Both zero levels are one twelfth of the frame height above its bottom. Different secondary settings (such as `scale only axis`, explicit `at`, or `try min ticks`) must still work independently.

## Source coverage

| In the original | Checked behavior |
| --- | --- |
| `tikzpicture`, two `axis` environments, `width=15cm,height=8cm` | The frames coincide because each gets the same physical size and placement, not because the second copies the first. |
| `axis x line=middle`, `axis y line=middle`, `enlarge y limits=true`, `xmin=0,xmax=2150,ymin=0,ymax=20000000` | Preserve horizontal extent; enlarge the vertical data range without shrinking the frame. X labels are 200 through 2000; the left y labels are 0.5, 1, 1.5 and 2 with a multiplier of ten million. The middle-axis crossing does not get a zero label. |
| `grid=major`, `grid style={dashed, gray!30}`, `xlabel=seconds`, `ylabel=Stored game situations` | Labels, grid strokes and four paths were compared together, including the old default compatibility mode for the scale label. |
| `hide x axis`, `axis y line*=right` | Hide secondary x decorations without discarding its independent transform. The right border has seven labelled ticks `0,50,...,300`. |
| Four `\addplot table` calls, `col sep=comma`, `x=seconds`, `y=situations` or `y=mirrored` | Render the actual [table resources](../../test/fixtures/examples/resources/csv-line-plot-two-axes): the blue and orange curves have 147 points each, the red and black ones 630 each. Preserve the default primary styles and the secondary `orange,mark=halfcircle` and `black,mark=x`. |
| `\legend{linear probing,quadratic probing}`, `legend style={at={(0.1,-0.1)},anchor=north}` | The two keys belong to the primary axis and remain below its frame; content and placement are checked separately. |
| `standalone[varwidth=true,border=2pt]`, `inputenc[utf8]`, `babel[ngerman]`, `fontenc[T1]`, `geometry[margin=2.5cm]`, `\usepackage{pgfplots}` | The original document is compiled unchanged for the native reference. The JS checks concern the figure; they do not establish general LaTeX page-layout or language-package compatibility. |

## Verification and limits

The original PDF was rendered by local `pdflatex`; local `/Library/TeX/texbin/tikztosvg` generated a separate strict SVG, rasterized with `rsvg-convert`. In Chrome the editor rendered the public source and the downloaded SVG was opened independently. Charts are shown at equal physical scale, with no image registration. From the primary origin, all 1,554 live path vertices agree with the native PDF to within 0.002 mm. This is **not** pixel identity: absolute page positions differ by up to 0.57 mm, and the live legend border differs by up to 0.41 mm. Subtracting the primary origin is appropriate for testing the data transform, not for testing the page crop or legend.

At the end of the **frame fix** (`4dc2d99f`), the seven right-axis numerals in the downloaded JS SVG still sat about 0.35 mm higher than strict SVG in the same Chrome and covered 23.5% more ink. The separate text fix is described below. The legend frame was 0.07-0.10 mm higher than strict; this is not a data-transform error.

Replay from the repository root using the [fixture prerequisites](../../test/fixtures/native-auto-tick-density/README.md):

```sh
TIKZKIT_TEST_PDFLATEX=1 QA_LATEX_ENGINE=/Library/TeX/texbin/pdflatex \
  node --test test/pgfplots-native-auto-tick-density.test.js test/pgfplots-csv-overlay.test.js
python3 test/fixtures/native-auto-tick-density/replay.py frozen /tmp/tikzkit-dual-axis-replay
python3 test/fixtures/native-auto-tick-density/replay.py after-final /tmp/tikzkit-dual-axis-replay
```

Use a fresh output directory. The replay retains the native probe, strict SVG/PNG, editor capture, reopened download, per-vertex measurements and signed differences. Set `PW` to an installed Playwright `index.mjs` if necessary. This change covers numeric enlargement on explicitly bounded linear middle axes and independent overlaid frames. Inferred middle-axis ranges, physical-dimension padding and 3D/logarithmic sizing are not newly validated here.

## Follow-up: right-axis numeral placement

![Same page crop at 384 dpi: direct MacTeX, strict SVG, old download, corrected editor and corrected download](assets/pgfplots-dual-axis-numerals.png)

In MacTeX's `pgfplots.code.tex`, `\axisdefaultticklabel` passes `\pgfmathprintnumber{\tick}` through the tick-label typesetter; the default style adds no strut. In `pgfplotsticks.code.tex`, `\pgfplots@drawticklabels@onorientedsurf@prepareanchor` selects a side and anchor, not a new font. Hiding the x axis does not change the y label's math box. Previously the JS right axis emitted whole strings with the browser's `dominant-baseline="middle"`; the left axis already used TeX metrics. The visible sides now use the same CM glyph advances and measured node anchors on both axes. No per-value offsets or font-weight adjustments were added. This does not migrate picture-scaled or non-CM description families.

The same seven labels (`0` through `300` in steps of `50`) were checked separately from their tick strokes in Chrome at 384 dpi. Relative to strict SVG in that browser, mean vertical ink-center offsets changed from -0.388 to +0.014 mm in the editor and from -0.350 to +0.051 mm in the reopened download. Integrated ink area changed from 123.4% and 123.5% of reference to 99.8% in both. These are raster measurements, not claims of identical pixels or a new correction to the frame geometry.

The [glyph regression](../../test/pgfplots-outer-tick-glyphs.test.js) also reads native PDF glyph origins relative to the tick endpoints. For example, `50` starts 3.533 TeX pt to the right of the outside end, with its baseline 3.222 pt below the tick. A math minus adds depth: the baseline of `-1.5` belongs only 2.805 pt below the tick. Preserving this distinction is why a fixed shift would not be a valid fix.

To repeat the [browser ink check](../../test/fixtures/native-auto-tick-density/README.md#right-numeral-acceptance), compare a current capture to `4dc2d99f` in the same Chrome. All seven previously failed in both Render and Download; all fourteen now pass. A separate mixed-side control (`axis x line*=top,axis y line*=right,compat=1.18`) still places the **axis titles** below and left instead of above and right. This predates the numeral fix and is not covered by its acceptance result.
