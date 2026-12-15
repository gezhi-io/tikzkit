import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { tikzToSvg } from "../src/index.js";
import { renderArrowMarkerDef, resolvedArrowMarker } from "../src/renderers/svg/index.js";

const SOURCE = readFileSync(
  new URL("./fixtures/examples/circuitikz/variable-capacitors.tex", import.meta.url),
  "utf8"
);

const PT_PER_CM = 72.27 / 2.54;
const SP_PER_CM = PT_PER_CM * 65536;
const arrowType = "circuitikz-variable-capacitor-arrow";

function circuit(body) {
  const { ir, diagnostics } = tikzToSvg("\\begin{circuitikz}" + body + "\\end{circuitikz}");
  assert.deepEqual(diagnostics, []);
  return ir;
}

// CircuitikZ 1.8.3: \pgfpointanchor and soft path operands in scaled points.
function nearSp(point, x, y) {
  assert.ok(point, "missing point");
  const actual = [point.x, point.y].map(v => Math.round(v * SP_PER_CM));
  assert.ok(Math.abs(actual[0] - x) <= 8 && Math.abs(actual[1] - y) <= 8,
    `expected [${x}, ${y}] sp, got [${actual}]`);
}

test("vC label baselines follow the actual height, class scale and strut", () => {
  const { svg, diagnostics } = tikzToSvg(SOURCE, { unit: PT_PER_CM, mathRenderer: "svg-text" });
  assert.deepEqual(diagnostics, []);
  const baselines = [...svg.matchAll(/data-math-layout="cm-tex-box"[^>]*transform="translate\([-\d.]+ ([-\d.]+)\)/g)];
  const expected = [1073116, 728513, -2656242, -2656242];
  assert.equal(baselines.length, expected.length);
  baselines.forEach(([, y], i) => assert.ok(Math.abs(-Number(y) * 65536 - expected[i]) < 32,
    "incorrect label baseline: " + y + "pt"));
});

test("vC saved wiper is distinct from west and independent of the legacy arrow switch", () => {
  const ir = circuit(String.raw`
    \ctikzset{bipoles/fix tunable direction=false}
    \draw (0,0) to[vC,name=A] (3,0);
    \draw (A.W) -- (A.w) (A.tip) -- (A.e);`);
  nearSp(ir.coordinates["A.W"], 2013888, -783169);
  nearSp(ir.coordinates["A.w"], 2535968, 0);
  nearSp(ir.coordinates["A.tip"], 3580148, 783169);
  nearSp(ir.items.find(i => i.subtype === arrowType).commands[0], 2013868, 783169);
});

test("vC scales label glyphs only with transform shape, retaining the physical gap", () => {
  // The native text.text anchor is at the left end of the baseline.
  for (const [picture, side, target, x, y] of [
    ["", "l_", "(3,0)", 2539380, -1517803],
    ["", "l^", "(0,3)", -1482579, 2655934],
    ["scale=2", "l", "(3,0)", 5336398, 1073116],
    ["scale=2,transform shape", "l", "(3,0)", 5078760, 1934606]
  ]) {
    const src = `\\begin{circuitikz}[${picture}]\\draw (0,0) to[vC,${side}=$C$] ${target};\\end{circuitikz}`;
    const { svg, diagnostics } = tikzToSvg(src, { unit: PT_PER_CM, mathRenderer: "svg-text" });
    assert.deepEqual(diagnostics, []);
    const paint = svg.match(/data-math-layout="cm-tex-box"[^>]*transform="translate\(([-.\d]+) ([-.\d]+)\)/);
    assert.ok(paint, src);
    assert.ok(Math.abs(Number(paint[1]) * 65536 - x) < 32 && Math.abs(-Number(paint[2]) * 65536 - y) < 32,
      src + " produced " + paint[0]);
  }
});

test("vC applies rotation, invert and mirror to local anchors and plate strokes", () => {
  for (const [options, end, wiper, left, plate] of [
    ["mirror", "(3,0)", [2013888,783169], [2535968,0], [2535968,-783169]],
    ["invert", "(3,0)", [3580148,-783169], [3058068,0], [3058068,783169]],
    ["", "(0,3)", [783169,2013888], [0,2535968], [-783169,2535968]],
    ["", "(2,2)", [1864706,757138], [1680089,1680089], [1126305,2233873]]
  ]) {
    const ir = circuit("\\draw (0,0) to[variable capacitor,n=A," + options + "] " + end + ";");
    nearSp(ir.coordinates["A.wiper"], ...wiper);
    nearSp(ir.coordinates["A.left"], ...left);
    nearSp(ir.items.find(i => i.subtype === "circuitikz-variable-capacitor").commands[0], ...plate);
  }
});

test("capacitor class setters respect assignment order, local overrides and short leads", () => {
  const ir = circuit(String.raw`
    \ctikzset{capacitors/width=.3,bipoles/vcapacitor/width=.2,capacitors/height=.45}
    \draw (0,0) to[vC,bipoles/vcapacitor/height=.6,bipoles/vcapacitor/tunable width=2,n=A] (.12,0);
    \draw (0,1) to[C] (3,1);
    \begin{scope}
      \ctikzset{bipoles/vcapacitor/width=.15,capacitors/width=.4}
      \draw (0,2) to[vC] (3,2);
    \end{scope}
    \draw (0,3) to[vC] (3,3);`);
  const bodies = ir.items.filter(i => i.subtype === "circuitikz-variable-capacitor" || i.subtype === "circuitikz-capacitor");
  assert.equal(bodies.length, 4);
  for (const [i, [gap, span]] of [[.28,.84], [.42,.63], [.56,.63], [.28,.63]].entries()) {
    const [p, q, r] = bodies[i].commands;
    assert.ok(Math.abs(r.x - p.x - gap) < .00002 && Math.abs(p.y - q.y - span) < .00002);
  }
  assert.ok(Math.abs(ir.coordinates["A.tip"].x - .34) < .00002);
});

test("vC uses class pen and fill and supports start-only tunable arrows", () => {
  const ir = circuit(String.raw`
    \ctikzset{capacitors/thickness=3,capacitors/modifier thickness=.5,capacitors/fill=red}
    \draw (0,0) to[vC,tunable start arrow=latexslim,tunable end arrow={}] (3,0);`);
  const plates = ir.items.find(i => i.subtype === "circuitikz-variable-capacitor");
  const shaft = ir.items.find(i => i.subtype === arrowType);
  assert.ok(ir.items.some(i => i.style?.fill === "red" && i.style.stroke === "none"));
  assert.ok(Math.abs(plates.style.lineWidth / shaft.style.lineWidth - 2) < .0001);
  const heads = ir.items.filter(i => i.subtype === arrowType + "-head");
  assert.equal(heads.length, 1);
  nearSp(heads[0].commands[0], 2013868, -783169);
  nearSp(shaft.commands[1], 3580168, 783169);
});

test("renders circuitikz vC variable capacitors with native tunable geometry", () => {
  const result = tikzToSvg(SOURCE, { margin: 0, mathRenderer: "svg-text" });
  const capacitors = result.ir.items.filter((item) => item.subtype === "circuitikz-variable-capacitor");
  const arrows = result.ir.items.filter((item) => item.subtype === arrowType);
  const heads = result.ir.items.filter((item) => item.subtype === arrowType + "-head");
  const labels = result.ir.items.filter((item) => item.type === "textNode").map((item) => item.text);

  assert.deepEqual(result.diagnostics, []);
  assert.equal(capacitors.length, 4);
  assert.equal(arrows.length, 4);
  // Native latexslim paints a closed, fill-only outline after shortening
  // the shaft. Check both endpoints rather than just the marker name.
  const targets = [
    [3580168, 783169, 3435594, 638589],
    [11195541, 469895, 11054870, 399562],
    [3580168, -4512527, 3435594, -4367947],
    [10843080, -2946189, 10720408, -3109764]
  ];
  assert.equal(heads.length, 4);
  heads.forEach((head, i) => {
    const [x, y, shaftX, shaftY] = targets[i];
    assert.deepEqual(head.commands.map(c => c.type), ["moveTo", "curveTo", "curveTo", "curveTo", "closePath"]);
    assert.equal(head.style.fill, "black");
    assert.equal(head.style.stroke, "none");
    nearSp(head.commands[0], x, y);
    nearSp(arrows[i].commands[1], shaftX, shaftY);
  });
  assert.equal(arrows[0].direction, "bottom-left-to-top-right");
  assert.equal(arrows[2].direction, "top-left-to-bottom-right");
  assert.ok(arrows[1].style.lineWidth < arrows[0].style.lineWidth, "modifier thickness should reduce the control arrow");
  assert.ok(capacitors[1].plateSpan < capacitors[0].plateSpan, "capacitors/height should shorten plates");
  assert.ok(capacitors[3].plateGap < capacitors[0].plateGap, "capacitors/width should narrow the plate gap");
  assert.ok(result.ir.coordinates["default.wiper"]);
  assert.deepEqual(result.ir.coordinates["default.W"], result.ir.coordinates["default.wiper"]);
  assert.ok(result.ir.coordinates["default.tip"]);
  for (const label of ["$C_{\\mathrm{default}}$", "$C_{\\mathrm{compact}}$", "$C_{\\mathrm{legacy}}$", "$C_{\\mathrm{narrow}}$"]) {
    assert.ok(labels.includes(label), `expected ${label} to retain its l= label`);
  }
});

test("renders Circuitikz latexslim arrows as fill-only pinched tips", () => {
  const result = tikzToSvg(String.raw`\begin{tikzpicture}\draw[thick,-{latexslim}] (0,0) -- (2,0);\end{tikzpicture}`, {
    margin: 0,
    mathRenderer: "svg-text"
  });

  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /class="tikz-arrow-tip tikz-arrow-latexslim"/);
  assert.match(result.svg, /tikz-arrow-latexslim" d="M 0 0 C [^"]+ C [^"]+ C [^"]+ Z" fill="black" stroke="none"/);
  assert.match(result.svg, /<path d="M 0 0 L 189\.\d+ 0"/);
});

test("keeps the latexslim marker-definition fallback fill-only", () => {
  const marker = resolvedArrowMarker("latexslim", { stroke: "red", lineWidth: 2 });
  const definition = renderArrowMarkerDef(marker);

  assert.ok(marker.length > marker.width, "the source tip is longer than it is wide");
  assert.match(definition, /<marker[^>]+><path d="M [^"]+ C [^"]+ C [^"]+ C [^"]+ Z" stroke="none" fill="red" stroke-width="0"/);
});
