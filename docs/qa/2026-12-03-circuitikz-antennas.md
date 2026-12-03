# Circuitikz antenna nodes

An antenna's `center` is the electrical connection, not the center of the
painted symbol. For instance, these two radio symbols face one another
while their feeding wires stay vertical:

```latex
\begin{circuitikz}
  \draw (0,-1) -- (0,0) node[bareTXantenna] (T) {Tx};
  \draw (4,-1) -- (4,0) node[bareRXantenna] (R) {Rx};
\end{circuitikz}
```

## Native construction

The reference is Circuitikz 1.8.3 from local TeX Live 2025. In
`pgfcircmonopoles.tex` (37-50, 534-575, 683-865 and 1124-1313), the
following are **different PGF shapes**, not mirrored copies of one drawing.

| Node options | Ink and placement |
| --- | --- |
| `bareantenna` | A closed bevel-joined triangle and a separate, thinner center stroke. The terminal is its bottom vertex. |
| `bareTXantenna`, `bareRXantenna` | Six stroked circles seen through a triangular clip. RX translates the wave source; simply reflecting TX reverses the curvature incorrectly. The `waves` anchor is outside the body. TX puts its label on the left using the text box width; RX puts it on the right. |
| `dinantenna` | An open mast with two branches; no triangle to fill. Width and height are independent settings. |
| `antenna`, `txantenna`, `rxantenna` | A lead, a separately stroked triangle and, on TX/RX, five open arcs. The legacy mast is displaced by half the incoming pen width. The compass anchors use the shared `antenna/width` even when an individual TX/RX width changes the ink. |

`pgfcirc.defines.tex` (74-109, 136-139, 473-489, 533-551 and 1101-1103)
defines the RF class scale, draw/fill selection and fallback to the bipole
pen. `pgfmoduleshapes.code.tex` (39-116) places a node using the selected
anchor, then ships its already measured TeX box at the shape's text anchor.
The local manual's RF section (`circuitikzmanual.tex`, 5808-5861) shows the
bare and legacy types and a DIN antenna wired by name; line 4486 shows an
inline antenna at the end of a wire.

## Commands and scope

- Standalone `\node`, inline `node` on `\draw`, explicit `shape=...`,
  named nodes, `anchor`, compass/numeric anchors, `rotate` and axis reflection.
  The four modern shapes also have `top`, `bottom`, `left` and `right`; only
  bare TX/RX declare `waves`.
- `\ctikzset` and scoped `circuitikz/...` keys: `bipoles/length`,
  `bipoles/thickness`, `RF/scale`, `RF/thickness`, `RF/fill`,
  `monopoles/{antenna,txantenna,rxantenna,bareantenna}/width`,
  their `label/xanchor` and `label/yanchor`, and
  `monopoles/dinantenna/{width,height}`.
- Text or math in a node, `color`, `draw`, `fill` and `line width` use the
  same text and graphics engines as the rest of the picture. An empty node
  does not invent an antenna label.

The package remains **partial**. Standalone `waves` and `harmonics` nodes have a
[separate native comparison](2026-12-03-circuitikz-rf-waves.md). TV and microstrip
components, arbitrary user-defined RF shapes and wrapped label typography are
not covered by this antenna acceptance.

## Browser evidence

[Before and after: seven cases at a common physical scale](assets/circuitikz-antennas-comparison.png) |
[Signed differences, including native PDF vs. strict SVG](assets/circuitikz-antennas-diff.png)

At `f5470f30`, the bare catalog showed four wires ending in empty space,
without a diagnostic. Legacy labels appeared at the wire contacts instead of
beside the masts. The [receiver example](../../test/fixtures/native-antennas/rf-manual.tex)
now has both DIN branches and the triangular antenna at the end of the SWR
wire; its frequency label follows the actual south anchor. This example uses
plain receiver blocks. The replay also compiles the two original manual
diagrams as separate native exhibits, not as passing JS cases.

The [modern](../../test/fixtures/native-antennas/bare-catalog.tex) and
[legacy](../../test/fixtures/native-antennas/legacy-catalog.tex) catalogs,
plus anchor, fill/scale and two unframed examples, were checked by clicking
**Render** in the editor and reopening its **Download SVG** in Chrome.
`/Library/TeX/texbin/tikztosvg` used the original sources with `pdflatex`;
`rsvg-convert` rasterized the independent SVG. The modern reference uses
clip paths and cubic subpaths for the fans, not markers. The receiver uses
positioned glyph references for its text, not `foreignObject`.

| Check | Before | After and local reference |
| --- | --- | --- |
| Natural TX page, mm | 3.749 x 6.148 | 19.746 x 15.476 |
| Natural RX page, mm | 3.749 x 6.148 | 23.246 x 15.476 |
| Waves per directional node | None | Six clipped circles (modern); five open arcs (legacy) |

All seven examples passed in both browser views, without render or export
diagnostics. Measured page, path, anchor and pen differences were at most
0.002 mm against either reference; nearest visible ink differed by up to
0.148 mm at 384 dpi. The fourth legacy RX arc crossed the analytic scanline
0.127 mm from its ideal position in **both** standalone SVG screenshots.
Comparing all five RX crossings directly in the same browser gave a maximum
difference of 0.0331 mm (half a device pixel); their PDF vs. JS cubic control
points differed by at most 0.0017 mm. These are not pixel-identical images.
A clean checkout replay reproduced all 56 physical PNGs (four views of seven
inputs, before and after) byte for byte.

## Replay

From the repository root, with MacTeX, Poppler, librsvg, local Playwright
and Python with PyMuPDF, NumPy, Pillow and SciPy:

```sh
qa=$(mktemp -d "${TMPDIR:-/tmp}/tikzkit-antennas.XXXXXX")
bash test/fixtures/native-antennas/replay.sh frozen "$qa"
bash test/fixtures/native-antennas/replay.sh after "$qa"
TIKZKIT_TEST_PDFLATEX=1 node --test test/circuitikz-*antenna*.test.js
```

The recorded run is under `outputs/qa/2026-12-03-circuitikz-antennas/`;
the commands above write to a fresh directory instead. In `after/`, `capture/pdf/` holds
native PNGs, `tikztosvg-svg/` the original reference SVGs, `capture/rsvg/`
their 384 dpi rasters, and `capture/live/` and `capture/download/` the
actual browser SVGs and PNGs. `measurements.json` records all comparisons
and the renderer fingerprint. To regenerate the three workbench references
in a fresh checkout without rendering the rest of the gallery:

```sh
npm run web:output -- --strict-tikztosvg \
  --only circuitikz-antenna-bare-nodes --only circuitikz-antenna-legacy-nodes \
  --only circuitikz-antenna-receiver
```
