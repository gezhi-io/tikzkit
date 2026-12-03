import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { pgfFixedMultiply } from "../src/engine/pgf-fixed-math.js";
import { lineWidthFromPt } from "../src/engine/units.js";
import { legacyAntennaGeometry, legacyAntennaLocalAnchor, legacyAntennaParts } from "../src/extensions/circuitikz/legacyAntennas.js";

const pt = 2.54 / 72.27;
const kinds = ["antenna", "txantenna", "rxantenna"];
const env = { circuitikz: { "bipoles/length": "40pt" } };
const pen = { stroke: "blue", lineWidth: lineWidthFromPt(2), fill: "yellow" };
const identity = { a: 1, b: 0, c: 0, d: 1 };
const toPt = cm => cm / pt;
const draw = (kind, options = {}, scope = env, style = pen, frame = identity, canvasScale = 1) =>
  legacyAntennaParts(legacyAntennaGeometry(kind, options, scope), options, scope, style, frame, canvasScale);

function near(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < .00002, `${label}: got ${actual}, native ${expected}`);
}
function point(p, expected, label) {
  assert.ok(p, label);
  near(toPt(p.x), expected[0], label + ".x");
  near(toPt(p.y), expected[1], label + ".y");
}
function rows(part, convert = toPt) {
  return part.commands.map(c => {
    switch (c.type) {
      case "moveTo": return ["m", convert(c.x), convert(c.y)];
      case "lineTo": return ["l", convert(c.x), convert(c.y)];
      case "curveTo": return ["c", ...[c.x1, c.y1, c.x2, c.y2, c.x, c.y].map(convert)];
      default: assert.fail("Unexpected antenna command: " + c.type);
    }
  });
}
function checkRows(actual, expected, label) {
  assert.deepEqual(actual.map(r => r[0]), expected.map(r => r[0]), label + " operators");
  actual.forEach((row, i) => {
    assert.equal(row.length, expected[i].length, label);
    row.slice(1).forEach((v, j) => near(v, expected[i][j + 1], label + " command " + i));
  });
}

// TeX Live 2025: PGF soft path at each pgfusepath, in pt, with Rlen=40pt
// and linewidth=2pt. The final triangle line is not a closepath.
const plain = [
  [["m", -1, 0], ["l", -1, 60]],
  [["m", -1, 60], ["l", 9, 60], ["l", -1, 40], ["l", -11, 60], ["l", -1, 60]]
];
const tailed = [
  [["m", 0, 0], ["l", 40, 0], ["m", 39, 0], ["l", 39, 60]],
  [["m", 39, 60], ["l", 49, 60], ["l", 39, 40], ["l", 29, 60], ["l", 39, 60]]
];
const tx = [
  ["m", 55, 60], ["c", 58.57224, 53.81270, 58.57224, 46.18730, 55, 40],
  ["m", 60, 62.5], ["c", 64.46529, 54.76587, 64.46529, 45.23413, 60, 37.5],
  ["m", 65, 65], ["c", 70.35835, 55.71904, 70.35835, 44.28096, 65, 35],
  ["m", 70, 67.5], ["c", 76.25140, 56.67221, 76.25140, 43.32779, 70, 32.5],
  ["m", 75, 70], ["c", 82.14447, 57.62538, 82.14447, 42.37462, 75, 30]
];
const rx = [
  ["m", 60, 70], ["c", 52.85553, 57.62538, 52.85553, 42.37462, 60, 30],
  ["m", 65, 67.5], ["c", 58.74860, 56.67221, 58.74860, 43.32779, 65, 32.5],
  ["m", 70, 65], ["c", 64.64165, 55.71904, 64.64165, 44.28096, 70, 35],
  ["m", 75, 62.5], ["c", 70.53471, 54.76587, 70.53471, 45.23413, 75, 37.5],
  ["m", 80, 60], ["c", 76.42776, 53.81270, 76.42776, 46.18730, 80, 40]
];
for (const [kind, paths] of [["antenna", plain], ["txantenna", [...tailed, tx]], ["rxantenna", [...tailed, rx]]]) {
  test(kind + ": native open paths, control points and scoped pens", () => {
    const parts = draw(kind, { draw: "blue", fill: "yellow", "circuitikz/color": "red" });
    const base = "circuitikz-" + kind;
    assert.deepEqual(parts.map(p => p.subtype), [base + "-lead", base, base + "-waves"].slice(0, paths.length));
    parts.forEach((part, i) => {
      assert.equal(part.type, "path");
      checkRows(rows(part), paths[i], part.subtype);
      assert.equal(part.style.stroke, i === 1 ? "red" : "blue");
      assert.equal(part.style.fill, "none");
      near(part.style.lineWidth / lineWidthFromPt(1), i === 1 ? 4 : 2, part.subtype + " pen");
    });
  });
}

test("geographical and numeric anchors use the saved antenna corner, not the ink bounds", () => {
  // pgfpointanchor with Rlen=40pt: the TX/RX north x=20pt is not
  // halfway from west (0pt) to east (50pt). Numeric 90 is not north.
  const positions = [
    ["center", [0, 0], [0, 0]], ["north", [0, 60], [20, 60]], ["east", [10, 30], [50, 30]],
    ["south", [0, 0], [20, 0]], ["west", [-10, 30], [0, 30]], ["north east", [10, 60], [50, 60]],
    ["north west", [-10, 60], [0, 60]], ["south east", [10, 0], [50, 0]], ["south west", [-10, 0], [0, 0]],
    ["text", [3.99994, 30], [3.99994, 30]]
  ];
  for (const kind of kinds) {
    const g = legacyAntennaGeometry(kind, {}, env);
    assert.equal(g.kind, kind);
    near(toPt(g.width), kind === "antenna" ? 20 : 50, kind + " saved width");
    near(toPt(g.height), 60, kind + " saved height");
    for (const [name, a, b] of positions) point(legacyAntennaLocalAnchor(name, g), kind === "antenna" ? a : b, kind + "." + name);
    for (const name of [0, "90", "-60", "+12.5"]) point(legacyAntennaLocalAnchor(name, g), [0, 0], kind + "." + name);
    for (const name of ["left", "right", "top", "bottom", "waves", "base", "mid", "northeast"]) {
      assert.equal(legacyAntennaLocalAnchor(name, g), null, kind + "." + name);
    }
  }
  assert.equal(legacyAntennaGeometry("bareantenna"), null);
  assert.equal(legacyAntennaLocalAnchor("east", null), null);
  assert.deepEqual(legacyAntennaParts(null), []);
});

// CMR10 Ag, measured by TeX, in local cm.
const box = { width: 12.50003 * pt, height: 6.83331 * pt, depth: 1.94444 * pt };
test("default RF size and the saved left baseline are independent of the text box", () => {
  for (const kind of kinds) {
    const g = legacyAntennaGeometry(kind, {}, {}, box);
    point(g.textAnchor, [3.98330, 29.87526], kind + " default baseline");
    point(g.textCenter, [10.233315, 32.319695], kind + " Ag center");
    point(legacyAntennaGeometry(kind).textCenter, [3.98330, 29.87526], kind + " empty box");
    near(toPt(g.height), 59.75052, kind + " default height");
  }
});

test("different saved and painted widths, RF scale, and per-kind signed label factors", () => {
  const scope = { circuitikz: { ...env.circuitikz, "RF/scale": 2, "monopoles/antenna/width": .125,
    "monopoles/txantenna/width": .5, "monopoles/rxantenna/width": .25 } };
  for (const [kind, fx, fy, ne, baseline, center, top] of [
    ["antenna", -.75, -.5, [7.5, 45], [-5.625, -15], [.625015, -12.555565], [-.25, 45]],
    ["txantenna", -.5, 1.25, [37.5, 45], [-3.75, 37.5], [2.500015, 39.944435], [119.75, 180]],
    ["rxantenna", 1.5, -.4, [37.5, 45], [11.25, -11.99982], [17.500015, -9.555385], [59.75, 90]]
  ]) {
    const label = "circuitikz/monopoles/" + kind + "/label/";
    const opts = { "/tikz/circuitikz/RF/scale": 1.5, [label + "xanchor"]: fx, [label + "yanchor"]: fy };
    const g = legacyAntennaGeometry(kind, opts, scope, box);
    point(legacyAntennaLocalAnchor("north east", g), ne, kind + " corner");
    const [lead] = legacyAntennaParts(g, opts, scope, { ...pen, lineWidth: lineWidthFromPt(.5) }, identity, 1);
    point(lead.commands.at(-1), top, kind + " top of mast");
    opts[label + "xanchor"] = 0;
    point(g.textAnchor, baseline, kind + " saved baseline");
    point(legacyAntennaLocalAnchor("text", g), baseline, kind + ".text");
    point(g.textCenter, center, kind + " Ag center");
  }
});

test("only the triangle reselects component ink and RF or legacy bipole thickness", () => {
  const scope = { circuitikz: { ...env.circuitikz, "bipoles/thickness": 4, "RF/thickness": 3,
    color: "red", tikzDrawInk: "blue" }, texCurrentColor: "green" };
  const style = { ...pen, stroke: "none", lineCap: "round", lineJoin: "bevel", dashArray: [3, 5],
    strokeOpacity: .6, markerEnd: { kind: "stealth" }, shortenStart: 5 };
  for (const [options, stroke, width] of [
    [{}, "red", 6], [{ "circuitikz/RF/thickness": "none", "circuitikz/color": "none" }, "blue", 8],
    [{ "circuitikz/color": "." }, "green", 6]
  ]) {
    const parts = draw("txantenna", { draw: "none", fill: "yellow", ...options }, scope, style);
    assert.deepEqual(parts.map(p => p.style.stroke), ["blue", stroke, "blue"]);
    parts.forEach((p, i) => {
      near(p.style.lineWidth / lineWidthFromPt(1), i === 1 ? width : 2, "line width");
      assert.equal(p.style.fill, "none");
      assert.equal(p.style.lineCap, "round");
      assert.equal(p.style.lineJoin, "bevel");
      assert.deepEqual(p.style.dashArray, [3, 5]);
      assert.equal(p.style.strokeOpacity, .6);
      assert.equal(p.style.markerEnd, undefined);
      assert.equal(p.style.shortenStart, undefined);
    });
  }
});

test("local pen offsets undo backend canvas scaling, not the node coordinate transform", () => {
  const frame = { a: 0, b: 6, c: -3, d: 0 };
  for (const [options, style] of [[{}, { ...pen, lineWidth: lineWidthFromPt(6) }], [{ "line width": "2pt" }, {}]]) {
    const [lead, triangle] = draw("txantenna", options, env, style, frame, 3);
    checkRows(rows(lead), tailed[0], "local lead with 2pt physical pen");
    checkRows(rows(triangle), tailed[1], "local triangle with 2pt offset pen");
    near(lead.style.lineWidth / lineWidthFromPt(1), 6, "canvas wire pen");
    near(triangle.style.lineWidth / lineWidthFromPt(1), 12, "canvas triangle pen");
  }
});

test("fractional steps and all cubic controls replay against installed Circuitikz PDF paths", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1 to replay"
}, () => {
  const settings = { "bipoles/length": "37.5pt", "RF/scale": 1.125, "monopoles/antenna/width": .297,
    "monopoles/txantenna/width": .193, "monopoles/rxantenna/width": .241 };
  const dir = mkdtempSync(join(tmpdir(), "circuitikz-legacy-antennas-"));
  try {
    const tex = String.raw`\documentclass{article}\usepackage{circuitikz}\pdfcompresslevel=0
\makeatletter\def\markantenna#1{\pgfsysprotocol@literal{/#1 BMC}%
  \node[#1,line width=.7pt] at (0,0) {};\pgfsysprotocol@literal{EMC}}\makeatother
\begin{document}\begin{tikzpicture}
\ctikzset{${Object.entries(settings).map(([k, v]) => k + "=" + v).join(",")}}
${kinds.map(k => "\\markantenna{" + k + "}").join("\n")}
\end{tikzpicture}\end{document}`;
    writeFileSync(join(dir, "antennas.tex"), tex);
    execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex", ["-no-shell-escape", "-halt-on-error",
      "-interaction=nonstopmode", "antennas.tex"], { cwd: dir, timeout: 30000 });
    const pdf = readFileSync(join(dir, "antennas.pdf"), "latin1");
    for (const kind of kinds) {
      const block = pdf.split("/" + kind + " BMC")[1]?.split("EMC")[0];
      assert.ok(block, kind + " marked PDF content");
      const reference = block.trim().split(/\r?\n/).map(line => line.trim().split(/\s+/))
        .filter(words => ["m", "l", "c", "h", "S", "s", "B", "f"].includes(words.at(-1)))
        .map(words => [words.at(-1), ...words.slice(0, -1).map(Number)]);
      const parts = draw(kind, {}, { circuitikz: settings }, { ...pen, lineWidth: lineWidthFromPt(.7) });
      // pgfsys converts TeX pt to bp using the fixed-point factor .99627.
      checkRows(parts.flatMap(p => [...rows(p, cm => pgfFixedMultiply(toPt(cm), .99627)), ["S"]]), reference, kind);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
