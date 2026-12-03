# PGFPlots: legacy top and right axis titles

The [public example](../../test/fixtures/examples/pgfplots/legacy-outer-axis-titles.tex) uses `compat=1.7`. In the old browser rendering, **Mass** was 4.235 mm too close to the right edge and **Hours** was 0.156 mm too high. The curve and the ticks were not the cause.

![Native PDF and tikztosvg above, previous editor and download in the middle, fixed editor and download below](assets/pgfplots-legacy-axis-titles.png)

## What determines the position?

In MacTeX 2025's `pgfplots.code.tex`, lines 4415-4441 select the default title style separately from the action taken by an unstarred line setter. In particular:

| Input | Effect |
| --- | --- |
| `compat=1.3` through `1.7`, `axis x line=top` | Replaces the x title style: top center of the physical frame, south anchor, shifted up 15 TeX pt. |
| Same compatibility, `axis y line=right` | Replaces the y title style: right edge at half height, shifted right 33 TeX pt, then rotated 90 degrees. |
| Starred line setters | Change the axis and tick side without replacing the title style. |
| `compat=1.8` and newer | Unstarred upper axes install a title positioned beyond the ticks instead of using fixed offsets. |
| `label style`, `xlabel style`, `y label style` and their aliases | Append in source order. A replacing setter clears earlier appends only for its axis. |

The corresponding native definitions are at lines 888-900, 2503-2520, 2713-2734, 2764-2837 and 2874-2970. The example fixes the plot frame at 100 by 70 TeX pt with `scale only axis`, explicit limits, no enlargement, and three numeric ticks per axis. Both segments of the green coordinate plot were checked against that frame.

## Verification

Original pdfLaTeX and local `/Library/TeX/texbin/tikztosvg` ran on the same source. The reference SVG places outline glyphs with `<use>`; TikZKit uses font glyphs. The actual editor Render and the reopened Download were compared to the native baseline and to reference ink in the same Chrome, at 384 dpi. In both outputs the largest baseline discrepancy on either coordinate is below **0.001 mm**. The largest measured title-ink distance was **0.148 mm** in the editor and **0.067 mm** in the download. The [modern starred control](../../test/fixtures/examples/pgfplots/outer-axis-titles-top-right.tex) produced byte-identical SVGs and screenshots before and after.

This is a title fix, not whole-image parity: the unstarred axes still lack the native arrowheads at their top-right junction. Middle-axis style interactions, 3D titles and general rotated tick-label metrics are outside this check.

Run the [glyph tests](../../test/pgfplots-outer-axis-titles.test.js) with `TIKZKIT_TEST_PDFLATEX=1 node --test test/pgfplots-outer-axis-titles.test.js`. For the [browser replay](../../test/fixtures/native-outer-axis-titles/replay_titles.py), use `frozen --preset legacy` and then `after --preset legacy` in a fresh output directory. The default is `outputs/qa/2026-12-03-legacy-axis-titles/`; look under `after/legacy-top-right/` for the frame-registered and signed differences and `after/titles.json` for the measurements.
