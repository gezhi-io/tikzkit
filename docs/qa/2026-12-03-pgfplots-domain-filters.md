# PGFPlots: filter the data before drawing the curve

PGFPlots domain restrictions are not a clipping rectangle. They change the
observations from which the axes, curve and marks are constructed. The
distinction matters for asymptotes, bad measurements and logarithmic tables.

```latex
\begin{axis}[domain=-4.5:4.5,samples=91,restrict y to domain=-10:10]
  \addplot[blue,mark=none] {tan(deg(x))};
\end{axis}
```

The unstarred key removes observations outside the inclusive interval and
sets `unbounded coords=jump`: a line resumes at the next valid point rather
than crossing a pole. A later `unbounded coords=discard` connects the retained
observations. `restrict y to domain*=min:max` instead keeps the point at the
nearest boundary; it neither resets the jump policy nor adds interpolated
observations. The equivalent keys work on x. A rejected tuple contributes to
neither automatic limit.

## What the local implementation does

The installed TeX Live 2025 `pgfplots.sty` loads `pgfplots.code.tex`.
Lines 2219-2288 append each restriction to its component's filter, while
`pgfplotsplothandlers.code.tex` (1143-1200) prepares x, filters x, prepares
y, filters y, then tests boundedness. A later expression can replace or append
to that chain. In an x filter, `x` is the original coordinate and
`\pgfmathresult` is the current register; in the y filter, `x` is the finished
x register. `rawx` and `rawy` still identify the original values.
Filter-time `\coordindex` visits every observation; `nodes near coords`
numbers the retained observations at visualization time.

The installed manual source (`pgfplots.reference.coordfiltering.tex`,
in `pgfplots.doc.src.tar.bz2`) illustrates a tangent and explains why the
logarithmic bounds are already exponents. For the sign of an intermediate
infinity the installed macro and its emitted path are authoritative: an
unstarred filter produces **positive** infinity below the lower end and
**negative** infinity above the upper end. A later starred filter can see the
difference.

`pgfplotscoordprocessing.code.tex` (2223-2256), `pgflibraryfpu.code.tex`
(2024-2045) and `pgfmathfunctions.basic.code.tex` (336-499) supply the log
algorithm: PGF separates the base-ten exponent, reduces the mantissa, evaluates
a polynomial in TeX dimensions, then multiplies by the fixed-point reciprocal
of the selected base's logarithm. For instance, in a base-two survey, the
register for 8 is slightly greater than 3. The native unstarred upper bound
of 3 therefore drops that point; a tolerance around JavaScript's exact
`Math.log2(8)` would incorrectly keep it.

## Visual evidence

![Native PDF and tikztosvg beside the old and new browser and downloaded SVGs](assets/pgfplots-domain-filters.png)

| Case | Before | After, in both the editor and the reopened SVG |
| --- | --- | --- |
| Two coordinate series | The red outlier created a peak; the blue line ran to the sides of the plot. | The red series has two separate runs of three marks. The five blue marks stay between x=20 and x=60, with vertical end segments. |
| Sampled tangent | Two near-vertical strokes joined opposite sides of the poles. | Of 91 samples, 87 remain in three branches of 29. Neither gap contains blue ink. |
| Base-two logarithmic table | All seven points climbed instead of stopping at the specified bounds. | The first three and last three points form horizontal plateaus while the middle point retains its original value. |

The native `tikztosvg` tangent is a single blue path with three moveto
commands, butt caps, miter joins and a 0.3985-point SVG stroke; it does not
hide a connecting line behind a mask. The coordinate markers are filled
Bezier paths, not SVG markers. Its viewBox uses PDF points and a transform
flips the y axis. The checks therefore compare physical positions in mm,
not unscaled numbers from the two SVGs.

At 384 dpi the greatest vector difference across the three cases against
either reference was **0.00688 mm**. The largest nearest-ink distance was
**0.1323 mm**, at a stroke edge in the reopened download. Both plateaus
had full ink coverage. Chrome's Render and Download paths reported no
diagnostics. The [ink overlays](assets/pgfplots-domain-filters-diff.png)
show the residual edge differences; this is not a claim of pixel equality.

## Coverage and limits

| Input or option | Verified behavior |
| --- | --- |
| `coordinates`, `table[x=...,y=...]`, `\addplot` expressions, 2D parametric samples | Filter before limits and paint; only accepted observations receive marks. |
| `restrict x/y to domain`, `restrict x/y to domain*`, `unbounded coords=jump/discard` | Inclusive bounds, append order, per-plot scope, distinct behavior on nan and signed infinity. |
| `x/y filter/.expression`, `/.append expression` | Numeric register replacement/append, x before y, row index, and original vs filtered variables. Not arbitrary TeX execution. |
| `semilogyaxis`, `xmode=log`, `log basis x/y` | Natural-log register by default; explicit base changes the bounds. Nonpositive and nonfinite log input is not a finite endpoint. |
| `domain`, `samples`, `samples at`, `mark`, `mark size`, `nodes near coords` | Survey and paint use the same retained observations, including repeated coordinates after clamping. |
| `xtick=data`, `ytick=data`, signed poles | Data ticks use accepted samples from the first series. Starred restrictions can clamp a reciprocal pole of either sign to the corresponding finite endpoint. |
| Frames in the visual fixtures | `scale only axis`, `width`, `height`, `enlargelimits=false`, fixed limits and empty tick lists isolate physical geometry. |

This is not a general `x filter/.code` interpreter. It does not add 3D/z
filters, `restrict expr to domain`, or new surface, statistics or matrix
topologies. The corpus chi-squared PDF is a JS regression for the distinction
between gnuplot's `yrange` and PGFPlots' filter. That original was **not**
certified end-to-end with an external gnuplot binary on this machine.

## Reproduce

The [three TeX originals and replay driver](../../test/fixtures/native-domain-filters/)
use the installed `pdflatex` and `tikztosvg`, without shell escape or a network
dependency. The browser captures exercise the workbench **Render** button and
reopen the actual **Download SVG** file. The native PDF, strict tikztosvg SVG
and PNG, live SVG, downloads, physical comparison sheets and measurements
are saved under the output directory supplied to the driver.

```sh
TIKZKIT_TEST_PDFLATEX=1 node --test test/pgfplots-*domain-filter*.test.js
qa="$PWD/outputs/qa/domain-filter-replay"
bash test/fixtures/native-domain-filters/replay.sh frozen "$qa"
bash test/fixtures/native-domain-filters/replay.sh after "$qa"
```
