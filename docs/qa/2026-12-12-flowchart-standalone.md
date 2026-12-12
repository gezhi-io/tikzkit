# Flowchart: the three spaces before the picture

In the [original flowchart](../../test/fixtures/examples/latex-examples/flowchart.tex),
the left tip of the first decision diamond does **not** touch the page edge.
TikZKit used to crop the complete standalone document as if it were just the
picture. Changing the first node's coordinate or padding every SVG would fix
one input and break the other.

![Before and after in Chrome; original MacTeX page and tikztosvg fragment](assets/2026-12-12-flowchart-standalone.png)

| Input (same drawing) | Chrome before | Chrome after | Local reference |
| --- | ---: | ---: | ---: |
| Complete standalone document | 452.077 bp | 462.037 bp | 462.113 bp (MacTeX) |
| Suppress the three newlines with a trailing `%` on each style | 452.077 bp | 452.077 bp | 452.152 bp (MacTeX) |
| Standalone in registered-picture mode, zero border | 452.077 bp | 452.077 bp | 452.152 bp (tikztosvg) |

The browser captures are from the workbench's Render button, not an SVG to
PNG export. At 384 dpi, compared from the page origin without aligning ink,
the double outlines of the diamonds, start box and bottom return line
disappear. All nodes, line breaks, edge labels and anchors keep their relative
positions. The after page is still about 0.076 bp narrower and 0.010 bp taller
than the original PDF. This is a page-placement fix, not pixel-level parity.

![Full-page and fragment differences from the original page origin](assets/2026-12-12-flowchart-overlay.png)

## What the local sources do

- `standalone.cls` boxes the document or just the registered picture,
  depending on class options. In ordinary crop mode each of the three
  post-declaration newlines contributes one word space to the document box.
  The same declarations before the document contribute none.
- In MacTeX 2025, `fontenc.sty` (lines 78-116) processes the supplied
  encodings in order. `t1cmr.fd` selects the EC Roman design by size. At
  10/10.95/12 pt, parameter 2 in `ecrm1000/ecrm1095/ecrm1200.tfm` gives
  218400/237931/256620 scaled points. The OT1 controls give
  218453/239206/256680. The full flowchart therefore needs exactly
  655200 scaled points, or 9.960208 bp, of leading glue. No font is downloaded.
- `tikz.code.tex` (lines 1524-1549) parses the legacy style before passing
  it to the key system. A braced `\tikzstyle{s}[v]=[...]` sets a default;
  `\tikzstyle{s}+=[...]` appends without losing the old body.
  Changing the default on an append changes the argument for the whole
  chain. Explicit empty arguments are not missing arguments. The final
  ungrouped `]` ends the declaration; only the following source trivia can
  add a document space. The frontend uses that same reader for both jobs.

The two-stroke control separates style evaluation from page cropping. Before
the fix the bare style produced a black line even though its default was blue.
In the final Chrome render the top stroke is blue and the explicit override is
red; both inherit the appended 2 pt width and dashed pattern. The measured
native and browser widths are respectively 1.992550 and 1.992528 bp.

![Blue default and red override, both with appended width and dashing](assets/2026-12-12-legacy-style-strokes.png)

The unchanged fixture exercises `decision`, `block` and `line` styles;
diamond/rounded rectangle shapes, `blue!20`, text width/alignment,
inner separation/minimum height, `below of`, `right of`, node distances,
`auto`, `-latex'`, straight and orthogonal paths with edge labels.
The correction applies to the page around these objects, not to their
dimensions. Unsupported font families/encodings, arbitrary Babel shorthands,
unusual TeX delimiter tricks, general multipage/varwidth layout and
T1 glyph substitution throughout a picture are **not** covered.

## Reproduction

```sh
TIKZKIT_TEST_PDFLATEX=1 node --test test/standalone-leading-glue.test.js \
  test/legacy-tikzstyle-parser.test.js test/legacy-tikzstyle-semantics.test.js
```

The native probe reads the class box register before border rounding. The
original page and the percent-suppressed control were also independently
compiled with pdfLaTeX. Under `outputs/qa/2026-12-12-flowchart-standalone/`,
`refs/flowchart/native.png` is the original. For the fragment, the local
`/Library/TeX/texbin/tikztosvg --pdflatex -p qa-flowchart -o genuine.svg input.tex`
received the original document body and matching preamble with zero border.
`refs/fragment/` contains the actual wrapper, its PDF, the genuine SVG and
`genuine-rsvg.png` rasterized with librsvg. The local wrapper reported a
cleanup error **after** emitting the SVG; the comparison does not substitute
the original PDF for that SVG.
