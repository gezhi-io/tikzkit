# Standalone page versus picture bounds

In the [convolution diagram](../../test/fixtures/examples/latex-examples/convolution-linear.tex),
the first input column used to touch the left edge of the Chrome page. It
should touch that edge **only when rendering the body as a picture fragment**.
The original document is 46.492 bp wider on the left. No grid or caption
coordinate needs to change.

![Convolution at one physical scale: Chrome before, Chrome after, and the corresponding native reference](assets/2026-12-12-standalone-glue.png)

| Input | Reference | Left grid stroke at 384 dpi, before / after / reference |
| --- | --- | --- |
| Untouched standalone document | Original MacTeX pdfLaTeX page, 698.859 bp wide | 0 / 248 / 248 px |
| Exact body including the 14 declarations | Local tikztosvg SVG, 652.367 bp wide | 0 / 0 / 0 px |

We rendered both inputs in the Chrome workbench, waited for its fonts, and
compared from the top-left page origin without fitting or translating. In
the full-page overlay, the double image of all three matrices disappears.
The fragment's before/after Chrome captures are pixel-identical. Against
their respective references, the right and bottom ink bounds still differ
by one and two raster pixels. Neither run reported browser or renderer errors.
The fragment reference reuses the verified output of
`/Library/TeX/texbin/tikztosvg --pdflatex`, rasterized by `rsvg-convert`.
Its SVG has a zero-origin viewBox, glyph outlines and stroked grid paths
with a y-flip; it has no leading blank column.

## Why the widths differ

In MacTeX 2025, `standalone.cls` opens the document with
`\standalone\ignorespaces` and uses `\sa@boxit` to construct a horizontal
box in ordinary crop mode. A newline after the closing brace of each of
the 14 macro declarations becomes a word space. Starting a comment
immediately after that brace suppresses the newline; an ordinary space
*before* the comment survives. At 10 pt each emitted space is 218453 scaled
points, measured at `\sa@handlebox` before the class applies its border.
In contrast, registered-picture mode boxes just the environment. TikZ's
`tikz.code.tex` and `\pgfsys@typesetpicturebox` in `pgfcorescopes.code.tex`
deliver the same picture box in either case.

The frontend reads the prefix **before** stripping comments or expanding
macros. It counts spaces after recognized `\newcommand`, `\renewcommand`,
`\providecommand` (including starred and optional arguments), `\def`,
`\gdef`, `\tikzset`, `\pgfplotsset` and three-argument `\definecolor`.
The engine uses the selected CM text face's interword space at the class
size; SVG expands the left page limit, not the scene's coordinates or
the border. Even a zero output margin must preserve this document material.

## Controls and limits

The unchanged native picture width in a 20 pt control is 1310720 scaled
points; adding one space changes it by 218453, 239206 or 256680 at class
sizes 10, 11 or 12 pt. We also compiled original/no-glue pairs for
`2d-epochs-overfitting` and `2d-light-bulb` (two color declarations each),
and `cylinder` (one plot configuration). Their native width deltas are
6.642, 6.642 and 3.321 bp; neither picture extents nor page heights change.
For the light bulb, the pure picture is 397.813 bp wide and the original
page including the two spaces and 2 pt border is 408.440 bp wide.

![Three original pages, same-scale left-edge details and no-glue controls](assets/2026-12-12-standalone-crosscases.png)

The three original pages now measure 397.847, 408.440 and 425.044 bp in
Chrome, versus 397.848, 408.440 and 425.041 bp in their native PDFs.
The axis labels and first grid strokes move right together. In each pair
the SVG children are identical: only the page viewport changes. This is a
check of page placement, not pixel-identical PGFPlots text or surface paint.

This is single-picture, default CM document layout, not a general TeX
page builder. The [T1 flowchart follow-up](2026-12-12-flowchart-standalone.md)
measures the different EC Roman word space after three legacy style declarations.
Custom preambles/fonts,
additional printed material, multipage layout and explicit glue inside
`varwidth` are outside this change. The extension registry catalogs packages
and libraries, not document classes.

To run the regression, including the independent native box-width probe:

```sh
TIKZKIT_TEST_PDFLATEX=1 node --test test/standalone-leading-glue.test.js
```
