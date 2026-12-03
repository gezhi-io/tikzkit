# Circuitikz power supplies

The browser used to leave a bare wire at each end of this divider. Its voltage
labels sat on the wire ends, and the editor reported no error. See the
[before sheet](assets/2026-12-03-circuitikz-power-supplies-before.png), then
compare the actual browser and reopened download to the native references:

![Power rail examples at a shared physical scale](assets/2026-12-03-circuitikz-power-supplies.png)

| Editable example | What to look for |
| --- | --- |
| [Bipolar divider](../../test/fixtures/native-supply-rails/bipolar-divider.tex) | The red VCC chevron points up and the blue VEE chevron down. The magenta and teal voltage formulas sit beyond the tips; the resistor bodies and output wire stay put. |
| [Rotated aliases](../../test/fixtures/native-supply-rails/rotated-aliases.tex) | The two teal wires join the electrical terminals. Both rows point outwards. Bare `vdd` and `vss` are styles for `vcc` and `vee`, not PGF shape names to use as `shape=vdd` or `shape=vss`. |
| [Configured returns](../../test/fixtures/native-supply-rails/triangle-returns.tex) | Both triangle tips have the same physical dimensions. Increasing the class scale lengthens the second shaft and moves its label, without enlarging the explicitly dimensioned tip. |

## Native construction

The sources below are in the local TeX Live 2025 distribution, under
`texmf-dist/tex/generic/`, unless otherwise noted.

- `circuitikz/pgfcircmonopoles.tex:270-398` defines both shapes. One step is
  `bipoles/length * power supplies/scale * monopoles/vcc/width`, even for VEE.
  The terminal is the centre, not the centre of the ink. Legacy mode strokes
  an open three-vertex chevron, restores the wire pen, then strokes the shaft.
  The class pen and its bipole fallback are in `pgfcirc.defines.tex:533-550`.
- The text anchor is the **left baseline**. With step `s` and TeX box height
  `h`, its y coordinate is `2s + h/2` for VCC and `-2s - 3h/2` for VEE.
  Two nonpainting moves enlarge the picture beyond the text. They happen
  **before** PGF shifts the node by its placement anchor
  (`pgf/modules/pgfmoduleshapes.code.tex:39-116`). This matters for
  `anchor=text`, including when the TeX box has a descender.
- `pgf/libraries/pgflibraryarrows.meta.code.tex:810,904,1593` defines
  `Latex`, `Stealth` and the zero-inset `Triangle` alias. A configured tip
  shortens the shaft rather than decorating a second, full-length stroke.
  The saved `\scaledwidth` follows the square root of the absolute determinant
  of the shape transform; a fixed `6pt` does not.
- `doc/latex/circuitikz/circuitikzmanual.tex:812-845,2172-2242` provides
  the real circuit and power-symbol examples these controls isolate.

In the strict divider SVG the head and shaft are separate unfilled paths
with butt caps, miter joins and different widths. The negative rail reverses
direction, not the letter shapes. Text is positioned glyph outlines and
`use` references, not a `foreignObject`. The JS scene generates its own
paths and uses the TeX box metrics; it does not embed the reference.

At 384 dpi the divider's upper voltage label cleared its arrow by 2.06 mm
in all four panels. The lower clearances were 2.60 mm in the rasterized PDF
and 2.67 mm in each SVG panel. Across the three pages, the largest measured
difference in a page, wire or tip coordinate or dimension was 0.00142 mm;
the largest nearest-ink displacement was 0.148 mm. No editor diagnostics
were added. Those are physical measurements, not a claim of pixel identity.

## Replay

From the repository root on a machine with MacTeX, librsvg, Poppler and
the local browser dependencies:

```sh
bash test/fixtures/native-supply-rails/replay.sh frozen
bash test/fixtures/native-supply-rails/replay.sh after
TIKZKIT_TEST_PDFLATEX=1 node --test test/circuitikz-supply*.test.js
```

The replay freezes the old JS at `5a40a5ff`. Outputs under
`outputs/qa/2026-12-03-supply-rails/{frozen,after}/` include the original
PDF raster, strict `tikztosvg-svg/` and `tikztosvg-png/`, the actual editor
Render and reopened Download, and the proof and difference sheets. The native
test also reads PDF drawing operations and signed PGF anchor coordinates.
The fixtures do not use best-fit registration between images.

**Scope:** `\node` and inline `node`, `vcc`, `vee`, `vdd`, `vss`, `shape`,
`anchor`, `text`, line width, colors, rotation and named contacts;
`\ctikzset`, `bipoles/length`, `bipoles/thickness`, `power supplies/scale`,
`power supplies/thickness`, `monopoles/vcc/width`, and the two directional
`monopoles/{vcc,vee}/arrow` keys. Configurable tips cover the tested
`Stealth`, `Latex` and `Triangle` options, not arbitrary arrow programs.
Antennas, custom drawing hooks and arbitrary rich or wrapped voltage
paragraphs are not certified. Circuitikz remains **partial**.
