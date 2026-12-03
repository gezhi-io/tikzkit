# Titles on the top and right axes

In this [public example](../../test/fixtures/examples/pgfplots/outer-axis-titles-top-right.tex), the upper x axis is labeled **Hours** and the right y axis **Mass**. Before the fix the ticks and curve were correct, but both titles were on the opposite edges. The images below use one physical scale; none were fitted to a common bounding box.

![MacTeX and strict tikztosvg above; the old and corrected editor and download beneath](assets/pgfplots-outer-axis-titles.png)

## Why it changed

- In MacTeX's `pgfplots.code.tex:888-900,2912-2914,2958-2963`, modern exterior titles use `at={(ticklabel cs:0.5)},anchor=near ticklabel`. The y title rotates 90 degrees. In `pgfplotscoordprocessing.code.tex:312-360`, 0.5 is halfway along the **displayed** tick-label axis, not halfway between the numerical limits.
- In `pgfplotsticks.code.tex:428-496`, PGFPlots measures the far edge of each tick node in the outward direction. This includes the outer separation of the near anchor once. It is not a fixed padding between the title and the plot rectangle.
- The JS [title placement](../../src/pgfplots/labels.js) shares the [side selection](../../src/pgfplots/ticks.js) used for tick marks and labels. The [tick-box measurement](../../src/pgfplots/tickTitleOffsets.js) handles numeric or simple text boxes and counts the projecting part of a centered or outside tick. It no longer constructs a synthetic user-supplied `at` for supported bar labels.

## Source coverage

| Input in the example | What the check observes |
| --- | --- |
| `standalone[border=2pt]`, `pgfplots`, `compat=1.18`, `tikzpicture`, `axis` | Original PDF page, SVG page, and placement relative to the plot frame. |
| `axis x line*=top`, `axis y line*=right`, `scale only axis`, `width=100pt,height=70pt` | Two frame edges; the titles face the visible tick labels, and the y title reads from bottom to top. |
| `xmin=0,xmax=4,ymin=0,ymax=6,enlargelimits=false`, `xtick={0,2,4},ytick={0,3,6}` | Six ticks. Reversing a data direction changes the curve but does not swap the physical title sides. |
| `xlabel={Hours},xlabel style={color=red}`, `ylabel={Mass},ylabel style={color=blue}` | Glyph origins, direction, color, and visible ink, not just the resulting node commands. |
| `addplot[mark=none,green!50!black] coordinates {(0,1)(2,5)(4,2)}` | Both segments retain their positions relative to the frame. |

## Verification

The original source was compiled with MacTeX pdfLaTeX. The independent SVG reference came from `/Library/TeX/texbin/tikztosvg` and was rasterized with `rsvg-convert`. The reference SVG places outline glyphs using `<use>`; TikZKit draws font glyphs instead. The editor's actual Render and reopened Download were checked against reference ink in the same Chrome at 384 dpi.

Before the fix, **Hours** was 38.77 mm too low and **Mass** 48.30 mm too far left, relative to the native frame. After the fix, the baseline discrepancy on either coordinate was under 0.001 mm on this example. The ink is not pixel-identical: the largest measured title-ink distance was 0.094 mm in the editor and 0.067 mm in the download. The [grouped-bars control](../../test/fixtures/examples/latex-examples/bar-chart-grouping.tex) with explicit positions produced byte-identical SVGs and screenshots before and after.

Run the [glyph-origin regressions](../../test/pgfplots-outer-axis-titles.test.js) with `TIKZKIT_TEST_PDFLATEX=1 node --test test/pgfplots-outer-axis-titles.test.js`. For the browser comparison, run the [replay](../../test/fixtures/native-outer-axis-titles/replay_titles.py) first with `frozen`, then `after`; each run needs a fresh stage directory. Its default output is `outputs/qa/2026-12-03-outer-axis-titles/`. Each stage contains the original/reference information, browser capture, strict SVG/PNG, difference sheets and measurements.

The scoped checks use `compat=1.18`. A later manual `at` and `anchor` still override default placement. PGFPlots 1.3-1.7 compatibility uses different defaults for **unstarred** top/right lines, including fixed shifts of 15 pt and 33 pt. Those modes, placing a style before a later line setter that resets it, rotated or multiline tick boxes, extra tick passes, and 3D titles are not covered here.
