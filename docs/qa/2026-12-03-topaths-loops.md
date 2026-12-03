# State diagram loops

A loop in TikZ is a replacement for the current `to path`, not a special case of two equal coordinates. In 1.0.0, an automaton transition such as `(q) edge[loop above] ()` could report an unknown coordinate and draw a straight line to the origin. The correction is **after** the 1.0.0 release.

![MacTeX PDF, strict tikztosvg, live editor and reopened Download at the same physical scale](assets/2026-12-03-topaths-loops.png)

| Case | What changed or stayed fixed |
| --- | --- |
| [Two automaton states](../../test/fixtures/native-loop-routes/automata-empty.tex) | Both empty targets return to their own state. The red arrow returns from above, the blue from below. Their labels follow the unshortened cubic at one quarter and three quarters. Neither edge points to the origin. |
| [Hidden Markov transitions](../../test/fixtures/native-loop-routes/hmm-transition.tex) | The small state's orange return is no longer inflated by a spurious 5 mm minimum; the large state's red loop and the straight blue transition remain intact. The final `above` on each sloped label wins over the earlier `anchor=center`, keeping the fractions and the digit outside the curves. The [complete corpus model](../../test/fixtures/examples/latex-examples/hidden-markov-model-abc-2.tex) was also rendered without changing its source. |
| [Same options in a different order](../../test/fixtures/native-loop-routes/target-order.tex) | `distance=5mm,loop right` returns to A with an arrow. `loop right,distance=5mm` instead runs from C to D without the loop arrow. This is the behavior of local TikZ, even though the latter curve enters the far side of D. |

## Native implementation

Paths below are relative to the local MacTeX 2025 `texmf-dist` tree. Use `kpsewhich tikzlibrarytopaths.code.tex` to locate the installation.

- `tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarytopaths.code.tex`: the last curve or path setter selects the route. An active loop substitutes its source for the target, sets looseness to 8 and minimum distance to 5 mm, then applies `every loop`. A bare loop inherits the curve angles (45 and 135 degrees); the four directional styles set their own angles and node direction first.
- `tex/generic/pgf/frontendlayer/tikz/tikz.code.tex`: an `edge` owns a separate painted path. A `to` constructs its curve in a group; the loop's default end arrow and extra 1 pt shortening do not repaint the enclosing path. Collected nodes use the unshortened cubic and its local tangent.
- `doc/generic/pgf/pgfmanual-en-library-edges.tex` and `pgfmanual-en-library-automata.tex`: unnamed targets, directional loops, a replacement `every loop` style, and state-machine transitions.

The strict SVG for the first fixture has a `151.386 x 106.032` viewBox in PDF points. Each shaft is one cubic with a butt cap and miter join. Each arrow is a separately transformed pair of curves with round caps and joins, not an SVG marker. The reference paints text as reused glyph outlines. The comparison uses physical page coordinates, not matching element types or resizing each image to its ink.

## Verification

The [native probes](../../test/topaths-loop-native.test.js) check path controls, source and target anchors, ordered overrides, edge versus parent paint, relative continuations, and label position and rotation. The [visual replay](../../test/fixtures/native-loop-routes/replay.sh) uses `/Library/TeX/texbin/pdflatex`, `/Library/TeX/texbin/tikztosvg`, Poppler, `rsvg-convert`, Chrome with Playwright, and Python with PyMuPDF, Pillow, NumPy and SciPy. It clicks Render, downloads the actual SVG and opens it in a fresh document.

```sh
TIKZKIT_TEST_PDFLATEX=1 node --test test/topaths-loop-native.test.js test/topaths-native.test.js
bash test/fixtures/native-loop-routes/replay.sh frozen "$PWD/outputs/qa/loop-replay"
bash test/fixtures/native-loop-routes/replay.sh after "$PWD/outputs/qa/loop-replay"
```

This run retained `proof.png`, `diff.png`, measurements, `capture/live/`, `capture/download/`, `mactex-png/` and `tikztosvg-svg/` under `outputs/qa/2026-12-03-loop-routes/after-final/`. The unchanged baseline is under `frozen/`. Across the three fixtures, the largest measured vector difference against the PDF for either browser output was 0.017 mm (rounded up); the largest label-ink difference was 0.30 mm, in the Markov fractions. All three finished without diagnostics. This is not pixel identity or a claim about every graph: arbitrary TeX callbacks in a custom path and general font differences remain outside this check.

The separate CLI `svg-text` export passes the route and arrow checks, but its Markov fraction glyphs differ from strict reference ink by up to 0.482 mm, beyond the 0.45 mm text tolerance. That text fallback still needs work; it is not the output of the browser's Download button.

Another reproducible boundary is a node created *inside* a path immediately before an edge: `\path (2,1) node[draw,circle,minimum size=1cm]{A} edge[loop above] ();`. TikZ starts the edge on the last shape's rim; TikZKit still uses the path coordinate in this form. Declaring the node first and starting the edge at its name, as in the state-machine fixtures above, is supported.
