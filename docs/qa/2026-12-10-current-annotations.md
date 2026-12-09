# External current arrows in CircuitikZ

The horizontal controlled sinusoidal source used to put its current arrow on
the tip of the diamond. The native drawing puts it midway along the outgoing
wire. The same defect affected vertical sources and passive bipoles.

| Check | MacTeX rule |
| --- | --- |
| `csI`, `cI`, `R,i` | Reuse the component's actual contact, not its bounding box or a guessed body width. |
| `i>^`, `i^>`, `i<_`, `i_<` | The suffix order selects the lead. The angle bracket sets direction; the caret or underscore selects the label side. |
| `current/distance` | Interpolate from the path start to the first contact, or from the last contact to the target. A short uses the full path. |
| `current arrow scale`, `bipoles/length` | One step is the reference length divided by the arrow scale. The tip is one step forward, the base 0.7 steps back, and its half-width is 0.8 steps. |
| `no i symbols`, `i symbols` | Suppress or restore the painted arrow without moving its label. |

The installed CircuitikZ 1.8.3 sources were read through `circuitikz.sty`:
`pgfcircpath.tex` saves the contacts, `pgfcirccurrent.tex` selects the lead and
compass anchor, and `pgfcircshapes.tex` declares the arrow. Unlike its named
north anchor, its numeric 90-degree anchor is the center: this shape inherits
PGF's default border routine from `pgfmoduleshapes.code.tex`.

For the 3 cm branch in the controlled sinusoidal fixture, the native current
origin is x = 2.544 cm and its tip is x = 2.6315 cm. The old tip was at
2.22 cm. The thick path also contributes half its pen width to the text anchor.

Compare the three original fixtures in Chrome at 4x against the original
MacTeX PDFs and separately generated `tikztosvg` SVGs. The local report is
`outputs/qa/2026-12-10-current-annotations/index.html`. The resistor's
question mark and both controlled-source current labels now sit over or beside
their own wire arrows. Voltage signs, voltage label spacing and the resulting
page bounds still differ. These are not a whole-package visual pass.

Registering only on the downstream wire endpoint, the three arrow tips are
within 0.0003 bp of the PDF and the worst label-origin difference is 0.0015 bp.
The unregistered page overlays are retained: the horizontal source drawing
sits 3.487 bp above native, and the vertical one 2.708 bp to its left.

Regression: `node --test test/circuitikz-current-annotations.test.js`.
