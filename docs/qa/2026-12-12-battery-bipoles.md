# CircuitikZ battery geometry and labels

The original [battery example](../../test/fixtures/examples/circuitikz/batteries.tex)
has three vertical branches, a thick wire, a 1.2 battery scale, and labels
`B`, `B_1` and `B_2`. The previous renderer used the component pen for the
inner leads. The labels also enlarged the left page margin, shifting all
three branches to the right. The new rendering keeps the leads continuous
at wire width and attaches each label using its measured TeX box.

Two controls vary the input without changing the renderer:

- [Dimensions and polarity](../../test/fixtures/battery-controls/dimensions.tex):
  each symbol has its own width and height. The short diagonal uses a body
  wider than the wire and the label follows the branch angle. The long plates
  swap sides with `RPvoltages`; `battery2` keeps its thick stroke on the short plate.
- [Voltage shorthand](../../test/fixtures/battery-controls/voltage.tex):
  `battery2=45` and `battery2,v=45` draw the same voltage text and math signs.
  Inverting the battery changes the body, not the default voltage annotation.
  Ordinary `l=45` is a component label and does not generate signs.

## Native rules

Reviewed the installed TeX Live 2025 CircuitikZ sources:

- `pgfcircbipoles.tex:1959-1964,2095-2201,3803-3808`: the four-plate
  form places the middle pair at one sixth of full width. Single cells
  place their pair at .33 of half-width and paint the stubs before changing
  pens. The battery shorthand sets the voltage key, not the label key.
- `circuitikz.sty:91-108` and `pgfcirc.defines.tex:533-550,694-806,893-899`:
  class and fallback thickness, fixed body size, border anchors and the
  independent RP/EF polarity switch.
- `pgfcircpath.tex:125-183`, `pgfcirclabel.tex:114-300` and
  `pgfcircvoltage.tex:64-83,373-449,544-603,716`: oriented body,
  measured component label and separate generator sign/label anchors.
- `circuitikzmanual.tex:1623,2904-2911`: an inverted labeled cell and the
  documented battery family, distinct from ordinary voltage sources.

## Verification

![Original MacTeX, local tikztosvg, and live Chrome before and after on the dimensions and polarity control](assets/2026-12-12-battery-bipoles.png)

Chrome rendered the original and both controls at 384 dpi with the editor
grid disabled. The references are the original pdfLaTeX document and a
separate run of local `/Library/TeX/texbin/tikztosvg --pdflatex` with the
document's preamble and border preserved. Its SVG draws stroked paths in
a flipped coordinate system and places math as outlined glyphs. On the
original the three pen widths are 0.79701, 1.59404 and 4.78214 bp: wire,
normal plate and heavy short plate. No SVG markers are needed.
`rsvg-convert` rasterized the genuine reference SVG, not the native PDF.

Measured from the page origin (no realignment), the largest single-axis
endpoint error on the original dropped from 2.369 to 0.016 bp. On the
short oblique control it dropped from 8.062 to 0.016 bp, and on the
voltage shorthand control from 3.925 to 0.015 bp. Antialiasing still differs.

In `outputs/qa/2026-12-12-batteries/`, `refs/<case>/` contains `native.png`,
`genuine.svg` and `genuine-rsvg.png`; `after-labels/` contains the live browser
SVGs and screenshots. The regression checks use native pen widths, plate
coordinates and text baselines, not just path counts:

```sh
node --test test/circuitikz-batteries.test.js test/circuitikz-battery-geometry.test.js
```

This does not certify all of CircuitikZ. Named ports, arbitrary nonuniform
shape transforms, custom text and raised voltage modes were not visually
verified here. The eight original high-difference fixtures were separately
rerun in Chrome; all eight SVGs and all eight screenshots matched the
previously reviewed outputs byte for byte, with no diagnostics.
