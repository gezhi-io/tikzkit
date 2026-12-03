import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { normalizeColor } from "../src/engine/colors.js";
import { parseArrowTipSpec } from "../src/engine/options.js";
import { lineWidthFromPt, TIKZ_UNIT } from "../src/engine/units.js";
import { circuitikzSupplyArrow } from "../src/extensions/circuitikz/supplyArrow.js";
import { computeSvgBounds } from "../src/renderers/svg/bounds.js";
import { scaleItemForRenderUnit } from "../src/renderers/svg/layout.js";
import { layoutArrowedPath, resolveInlineArrowTip } from "../src/renderers/svg/paths.js";
import { stealthMetaArrowGeometryFromLineWidth } from "../src/tikz/metrics.js";

const pt = lineWidthFromPt(1);
const scaledTriangle = String.raw`Triangle[width=.8*\scaledwidth,length=\scaledwidth]`;
const closePt = (units, points) => assert.ok(Math.abs(units / pt - points) < .001,
  `${units / pt}pt != ${points}pt`);

test("the manual's Stealth and Latex shorten a page-space lead once using its pen", () => {
  // TeX Live 2025, pgf@ar@setup@{Stealth,Latex}, with the normal 0.4pt pen.
  for (const [raw, kind, color, sign, shorteningPt] of [
    ["{Stealth[red, width=6pt, length=9pt]}", "stealth", "red", 1, 9 - 3.10430],
    ["{Latex[blue]}", "latex", "blue", -1, 4.59998]
  ]) {
    const markerEnd = circuitikzSupplyArrow(raw);
    assert.equal(markerEnd.kind, kind);
    assert.equal(markerEnd.meta, true);
    const style = { markerEnd, lineWidth: .4 * pt, stroke: "black", fill: "none" };
    const lead = [{ type: "moveTo", x: 2, y: 0 }, { type: "lineTo", x: 2, y: sign * .42 }];
    const { commands, placements } = layoutArrowedPath({ commands: lead, style }, TIKZ_UNIT);
    assert.equal(placements.length, 1);
    assert.deepEqual(placements[0].outward, { x: 0, y: sign });
    assert.equal(placements[0].tip.fill, color);
    assert.equal(placements[0].tip.stroke, color);
    closePt(placements[0].tip.strokeWidth, .4);
    closePt((lead[1].y - commands[1].y) * sign * TIKZ_UNIT, shorteningPt);
    assert.deepEqual(commands[0], lead[0]);
    assert.equal(style.stroke, "black");
  }
});

test("only the saved width follows the node scale; all physical lengths follow canvas scale once", () => {
  const options = { scaledWidthCm: .28 * .6, canvasScale: 2 };
  const arrow = circuitikzSupplyArrow(scaledTriangle, options);
  assert.equal(arrow.kind, "stealth");
  assert.equal(arrow.meta, true);
  assert.equal(arrow.customInset, true);
  assert.equal(arrow.inset, 0);
  assert.equal(arrow.customWidth, true);
  assert.equal(arrow.customLength, true);
  closePt(arrow.width, .8 * 4.77985 * 2);
  closePt(arrow.length, 4.77985 * 2);
  assert.equal(arrow.widthSpec.dimension, arrow.width);
  assert.equal(arrow.lengthSpec.dimension, arrow.length);
  const fixed = circuitikzSupplyArrow("Triangle[width=6pt,length=8pt]", options);
  closePt(fixed.width, 12);
  closePt(fixed.length, 16);
});

test("ordinary and supply Triangle use the same flat base, front miter and native pen cap", () => {
  const raw = "Triangle[length=8pt,width=6pt]";
  for (const marker of [parseArrowTipSpec(raw), circuitikzSupplyArrow(raw)]) {
    const { geometry: g } = resolveInlineArrowTip(marker, { lineWidth: .4 * pt });
    closePt(g.terminalPlacement, 7.9);
    closePt(g.placement, 8 - .2 - 7.23042); // Native inner length, plus half the rear pen.
    closePt(g.bounds.maxY - g.bounds.minY, 6);
    const { geometry: thick } = resolveInlineArrowTip(marker, { lineWidth: 3 * pt });
    closePt(thick.lineWidth, 2); // Quarter of length - inset.
    closePt(thick.terminalPlacement, 7.5);
  }
  const stealth = resolveInlineArrowTip(circuitikzSupplyArrow("Stealth[width=6pt,length=9pt]"), { lineWidth: .4 * pt });
  closePt(stealth.geometry.placement, .63246); // Front miter uses the outer corners, not the notch.
});

test("missing dimensions stay pen-dependent, including the 60-degree Triangle projection", () => {
  assert.deepEqual(circuitikzSupplyArrow("Latex"), parseArrowTipSpec("Latex"));
  const resolvePt = (spec, penPt) => spec.dimension / pt + spec.lineWidthFactor * penPt;
  const latex = circuitikzSupplyArrow("Latex", { canvasScale: 2 });
  assert.equal(latex.customLength, undefined);
  assert.equal(latex.widthSpec, undefined); // Default width' is .75 of the resolved length.
  assert.equal(resolvePt(latex.lengthSpec, .8), 2 * (3 + 4.5 * .4));
  const triangle = circuitikzSupplyArrow("Triangle");
  closePt(resolvePt(triangle.lengthSpec, .4) * pt, 3.58533);
  closePt(resolvePt(triangle.widthSpec, .4) * pt, 4.13995);
  const long = circuitikzSupplyArrow("Triangle[length=12pt]");
  assert.deepEqual(long.widthSpec, triangle.widthSpec); // angle fixes width independently of length=.
});

test("uniform canvas scaling multiplies the painted tip, its hull and its shortening once", () => {
  for (const raw of ["Stealth", "Latex[blue]", "Triangle", scaledTriangle, "Triangle[width=6pt,length=8pt]"]) {
    const paint = scale => resolveInlineArrowTip(circuitikzSupplyArrow(raw, { scaledWidthCm: .28, canvasScale: scale }),
      { lineWidth: .4 * pt * scale }).geometry;
    const one = paint(1), two = paint(2);
    for (const key of ["lineWidth", "terminalPlacement", "placement", "assemblyLength"]) {
      closePt(two[key], 2 * one[key] / pt);
    }
    closePt(two.bounds.maxY, 2 * one.bounds.maxY / pt);
  }
});

test("changing SVG output units preserves the physical 4.75pt cut on a 1pt lead", () => {
  const item = { style: { lineWidth: pt, markerEnd: circuitikzSupplyArrow("Triangle[length=5pt,width=4pt]") },
    commands: [{ type: "moveTo", x: 0, y: 0 }, { type: "lineTo", x: 0, y: 15 * pt / TIKZ_UNIT }] };
  for (const unit of [50, 100, 150]) {
    const scale = unit / TIKZ_UNIT;
    const { commands, placements } = layoutArrowedPath(scaleItemForRenderUnit(item, scale), unit);
    closePt(commands[1].y * TIKZ_UNIT, 10.25);
    closePt(placements[0].tip.geometry.bounds.maxY / scale, 2);
  }
});

test("a diagonal Triangle surveys its PGF hull vertices, not a rotated rectangle", () => {
  const item = { type: "path", style: { stroke: "black", lineWidth: .4 * pt,
    markerEnd: circuitikzSupplyArrow("Triangle[length=3pt,width=8pt]") },
    commands: [{ type: "moveTo", x: 0, y: 0 }, { type: "lineTo", x: 12 * pt / TIKZ_UNIT, y: 9 * pt / TIKZ_UNIT }] };
  const box = computeSvgBounds([item], { unit: TIKZ_UNIT });
  // pgf@picminx/y and pgf@picmaxx/y after (0pt,0pt)--(12pt,9pt).
  for (const [key, value] of Object.entries({ minX: -.2, minY: -.2, maxX: 12.2, maxY: 10.39992 })) {
    closePt(box[key] * TIKZ_UNIT, value);
  }
});

test("tip-local color, fill and open execute in order without recoloring the rail", () => {
  const style = { stroke: "blue", fill: "yellow", lineWidth: pt };
  for (const [options, stroke, fill] of [
    ["", "blue", "blue"],
    ["red!50!white", normalizeColor("red!50!white"), normalizeColor("red!50!white")],
    ["red,color=blue,red", "red", "red"],
    ["fill=green,red", "red", normalizeColor("green")],
    ["open,red", "red", "none"],
    ["red,fill=none,fill=white", "red", "white"],
    ["fill=green,open,color=red,fill", "red", normalizeColor("green")]
  ]) {
    for (const name of ["Stealth", "Latex", "Triangle"]) {
      const tip = resolveInlineArrowTip(circuitikzSupplyArrow(name + "[" + options + "]"), style);
      assert.equal(tip.stroke, stroke);
      assert.equal(tip.fill, fill);
    }
  }
  assert.deepEqual(style, { stroke: "blue", fill: "yellow", lineWidth: pt });
});

test("dimension expressions use local variables and the saved width shadows a namesake", () => {
  const variables = Object.freeze({ factor: .5, scaledwidth: "100pt", insetSize: "1pt", ink: "red" });
  const raw = String.raw`{Triangle[\ink, width={\factor*\scaledwidth+\insetSize}, length=8mm]}`;
  const tip = circuitikzSupplyArrow(raw, { variables, scaledWidthCm: 8 * pt / TIKZ_UNIT });
  closePt(tip.width, 5);
  closePt(tip.length, .8 * TIKZ_UNIT / pt);
  assert.equal(tip.fill, "red");
  assert.equal(variables.scaledwidth, "100pt");
});

test("legacy, malformed dimensions and options outside the bounded syntax produce no marker", () => {
  for (const raw of [undefined, "", "{legacy}", "stealth", "-Latex", "Stealth Latex", "[red]Latex",
    "Open Triangle", "Triangle[width=]", "Latex[length=0pt]", "Stealth[length=-3pt]",
    "Stealth[length=garbage]", "Latex[blue", "Latex[draw=red]", "Triangle[harpoon]", "Latex[unknown]"]) {
    assert.equal(circuitikzSupplyArrow(raw), undefined, String(raw));
  }
  assert.equal(circuitikzSupplyArrow(scaledTriangle), undefined);
});

test("installed PGF: Stealth inner length and half-width after independent scaling", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1 to replay"
}, () => {
  const variants = [["", {}], ["scale=1.5", { scale: 1.5 }],
    ["scale length=1.8,scale width=.65", { lengthScale: 1.8, widthScale: .65 }]];
  const drawings = variants.map(([options], i) =>
    String.raw`\draw[-{Stealth[${options}]}] (0,${i}) -- (2,${i});`).join("\n");
  const source = String.raw`\documentclass{article}
    \usepackage{tikz}\usetikzlibrary{arrows.meta}\makeatletter
    \g@addto@macro\pgf@ar@setup@Stealth{\typeout{MITER:\the\pgfutil@tempdima,\the\pgfutil@tempdimb}}
    \makeatother\begin{document}\begin{tikzpicture}[line width=1.2pt]
    ${drawings}\end{tikzpicture}\end{document}`;
  const dir = mkdtempSync(join(tmpdir(), "tikzkit-stealth-"));
  try {
    writeFileSync(join(dir, "probe.tex"), source);
    execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex",
      ["-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", "probe.tex"], { cwd: dir, timeout: 30000 });
    const log = readFileSync(join(dir, "probe.log"), "utf8");
    const rows = [...log.matchAll(/^MITER:([\d.]+)pt,([\d.]+)pt/gm)];
    assert.equal(rows.length, variants.length);
    for (const [i, [, lengthPt, halfWidthPt]] of rows.entries()) {
      const g = stealthMetaArrowGeometryFromLineWidth(1.2 * pt, variants[i][1]);
      closePt(g.length, Number(lengthPt));
      closePt(g.halfWidth, Number(halfWidthPt));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
