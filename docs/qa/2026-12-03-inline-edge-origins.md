# Edges from inline nodes

A node can be the source of an `edge` without being the current point of the surrounding path. This matters in state and protocol diagrams: before this fix an arrow could hit a formula instead of its box, and a self-loop could enclose empty space. The fix is **after 1.0.0**.

![Original MacTeX PDF, strict tikztosvg SVG, live browser Render, and reopened Download](assets/2026-12-03-inline-edge-origins.png)

[View the same three pages before the fix](assets/2026-12-03-inline-edge-origins-before.png).

| Case | Before and after |
| --- | --- |
| [Protocol results](../../test/fixtures/native-edge-origins/protocol-result.tex), adapted from the installed `tikzpeople.tex` protocol example | The red reverse arrow used to penetrate the anonymous result box by 2.5 mm and end on its XOR symbol. It now ends at the top rim, like the blue named-node control. |
| [Node away from the pen](../../test/fixtures/native-edge-origins/displaced-pen.tex) | The red arrow used to start at the lower blue line. It now leaves the right rim of S toward T. The blue line still runs horizontally from the original pen; neither its length nor its endpoint changed. |
| [Offset self-loop](../../test/fixtures/native-edge-origins/offset-loop.tex), adapted from the PGF edge library manual | The red loop and its label used to sit over the gray pen dot to the left of state a. Both now sit above a and match the translated blue loop over b. |

## What TikZ does

- `pgfmanual-en-tikz-shapes.tex` (edge operation) and `tikz.code.tex` (`tikz@do@after@path@smuggle`, `tikz@edge@plain`, `tikz@scan@one@point`): after a node is placed, an independent edge uses its shape border. An inline coordinate has a point but no border. A new explicit point switches back to the pen. Drawing an edge does not consume the figure or change the parent's saved base for `+` and `++`.
- `tikz.code.tex` (`tikz@@to@or@edge@coordinate`, `tikz@do@to`, `tikz@@endscope`): `to` advances the pen. The target is usually passed as tokens; relative, calc and option-prefixed targets are scanned before entering the route's group. The group exports the pen and outgoing tangent, but not its node-placement timer. Thus `to node[pos=.25] {...} (B)` and `to (B) node[pos=.25] {...}` need not put the label in the same place.
- `tikzlibrarytopaths.code.tex` and `pgfmanual-en-library-edges.tex`: a loop replaces its destination with its source. The two border contacts and control points must therefore use the saved shape, not the nearby pen.

The [source-based regression tests](../../test/inline-edge-origin-native.test.js) check native coordinates in TeX points. They distinguish the figure, pen, relative origin, label timer and tangent, including consecutive edges, brace groups, an explicit anchor, anonymous nodes and labels before or after endpoints. The geometry is computed from the measured shape, not inferred from these pictures.

## Visual replay

The comparison uses local MacTeX 2025, `/Library/TeX/texbin/tikztosvg`, `rsvg-convert` and Chrome. It clicks Render, downloads the resulting SVG, and reopens the file in a new browser document. Pages are compared at the same physical scale without fitting to the ink. In the strict loop SVG (`viewBox="0 0 140.048 74.851"`), the shaft is a cubic with butt caps and miter joins; the arrow has a separately transformed path with round caps and joins. The reference uses glyph outlines, not SVG text anchors.

Across the three pages, the largest difference in a measured path, rim, arrow or page coordinate was below 0.002 mm for both browser outputs against both references. All three were diagnostic-free. The four images are not pixel-identical: slight differences remain in antialiasing and glyph edges. This check does not establish support for arbitrary TeX callbacks or every custom node shape.

```sh
TIKZKIT_TEST_PDFLATEX=1 node --test test/inline-edge-origin-native.test.js test/topaths-native.test.js
bash test/fixtures/native-edge-origins/replay.sh frozen "$PWD/outputs/qa/edge-origin-replay"
bash test/fixtures/native-edge-origins/replay.sh after "$PWD/outputs/qa/edge-origin-replay"
```

Each stage contains `proof.png`, `diff.png`, `measurements.json`, `mactex-png/`, `tikztosvg-svg/`, `capture/live/` and `capture/download/`. This run used `outputs/qa/2026-12-03-edge-origins/{frozen,after-verified}/`. On the pinned baseline `4a07fad6`, 17 of the 22 geometry cases failed and five controls passed. All 22 cases and the separate native replay pass after the fix.
