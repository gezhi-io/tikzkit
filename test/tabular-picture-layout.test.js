import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { parseTikz, tikzToSvg } from "../src/index.js";

const B_TREE_EVOLUTION = "test/fixtures/examples/latex-examples/b-tree-3-evolution.tex";

const pt = 72.27 / 2.54;
function nearPt(value, expected) {
  assert.ok(Math.abs(value * pt - expected) < 0.01, "expected " + expected + "pt, got " + value * pt + "pt");
}

function table(source) {
  const result = tikzToSvg(source, { mathRenderer: "svg-text", unit: pt, margin: 0 });
  assert.deepEqual(result.diagnostics, []);
  const items = result.ir.items;
  const corner = items.find(i => i.subtype === "tabular-layout-bounds").commands[2];
  const rules = subtype => items.filter(i => i.subtype === subtype).map(i => i.commands[0]);
  const view = result.svg.match(/\bviewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
  return { items, view, width: corner.x, height: -corner.y, horizontal: rules("tabular-hline"), vertical: rules("tabular-vrule") };
}

test("matches the TeX boxes and baselines of the eight B-tree pictures", () => {
  const { items, view, width, height, horizontal, vertical } = table(fs.readFileSync(B_TREE_EVOLUTION, "utf8"));
  // pdfTeX \tracingoutput and \pdfsavepos, article 10pt, measured before the preview border.
  nearPt(width, 388.60133);
  nearPt(height, 220.86327);
  nearPt(width, view[2]);
  nearPt(height, view[3]);
  nearPt(vertical[0].x, 179.21153);
  [24.77623, 61.75250, 98.72877].forEach((y, index) => nearPt(-horizontal[index].y, y));
  const frames = items.filter(i => i.type === "nodeBox" && i.shape === "rectangle");
  assert.equal(frames.length, 12);
  nearPt(frames[0].x, 89.60577);
  nearPt(frames[1].x, 283.90643);
  nearPt(frames[0].y - frames[0].height / 2, -20.77623);
  nearPt(frames[1].y - frames[1].height / 2, -20.77623);
  const arrows = items.filter(i => i.type === "path" && !i.subtype);
  assert.equal(arrows.length, 4);
  [7, 8, 10, 11].forEach((child, i) => {
    const tip = arrows[i].commands.at(-1);
    nearPt(tip.x - frames[child].x, 0);
    nearPt(tip.y - frames[child].y, .4 * pt);
  });
  const text = items.find(i => i.subtype === "tabular-text");
  nearPt(text.x, 89.60577);
  nearPt(-text.y, 104.82873);
});

test("aligns unequal pictures on the row baseline and counts only explicit blank rows", () => {
  const source = String.raw`\begin{tabular}{|l||r|}
    \hline
    \begin{tikzpicture}\fill (0,0) rectangle (10pt,20pt);\end{tikzpicture} &
    \begin{tikzpicture}\fill (0,0) rectangle (8pt,6pt);\end{tikzpicture}\\
    \hline\\
    \hline\hline
  \end{tabular}`;
  const { items, width, height, horizontal, vertical } = table(source);
  nearPt(width, 44);
  nearPt(height, 38.8);
  assert.equal(horizontal.length, 4);
  assert.equal(vertical.length, 4);
  [0, 22, 24, 44].forEach((x, i) => nearPt(vertical[i].x, x));
  [0.2, 24.2, 36.6, 38.6].forEach((y, i) => nearPt(-horizontal[i].y, y));
  const fills = items.filter(i => i.type === "path" && !i.subtype);
  assert.equal(fills.length, 2);
  for (const fill of fills) nearPt(-fill.commands[0].y, 20.4);
});

test("respects both explicit and named picture baselines, including depth below the row", () => {
  const source = String.raw`\begin{tabular}{cc}
    \begin{tikzpicture}[baseline=2pt]\fill (0,-5pt) rectangle (4pt,16pt);\end{tikzpicture}&
    \begin{tikzpicture}[baseline=(b)]\coordinate (b) at (0,6pt);\fill (0,0) rectangle (7pt,9pt);\end{tikzpicture}\\
  \end{tabular}`;
  const { items, width, height } = table(source);
  nearPt(width, 35);
  nearPt(height, 21);
  const fills = items.filter(i => i.type === "path");
  nearPt(-fills[0].commands[0].y, 21);
  nearPt(-fills[1].commands[0].y, 20);
});

test("uses the enclosing text font for nested pictures and counts only real trailing glue", () => {
  const widths = [];
  for (const gap of ["", " ", "\n  "]) {
    const result = tikzToSvg(String.raw`\tikzset{font=\tt,every picture/.style={thick}}
      \begin{tikzpicture}
        \node[draw] at (3,3) {\tikz \node[rectangle split,rectangle split horizontal,
          rectangle split parts=5,draw,rectangle split empty part width=1.5] (A)
          {\nodepart{one}\nodepart{two}7\nodepart{three}\nodepart{four}11\nodepart{five}};${gap}};
      \end{tikzpicture}`);
    assert.deepEqual(result.diagnostics, []);
    const frames = result.ir.items.filter(i => i.type === "nodeBox");
    const inner = frames.find(i => i.id === "A"), outer = frames.find(i => i.id !== "A");
    nearPt(inner.width, 71.36330);
    nearPt(outer.x - inner.x, gap ? 2.62498 : 0);
    nearPt(outer.width, gap ? 84.07928 : 78.82932);
    nearPt(outer.height, 20.57623);
    widths.push(outer.width);
  }
  nearPt(widths[1] - widths[0], 5.24995);
});

test("keeps pictures and text in one cell in source order, respecting interword glue", () => {
  const { items, width } = table(String.raw`\begin{tabular}{@{}c@{}}
    \begin{tikzpicture}\fill (0,0) rectangle (10pt,4pt);\end{tikzpicture} A%
    \begin{tikzpicture}\fill (0,0) rectangle (12pt,4pt);\end{tikzpicture}
  \end{tabular}`);
  const fills = items.filter(i => i.type === "path");
  // The space before A is 3.33333pt; the commented newline supplies no glue.
  nearPt(width, 32.83333);
  nearPt(fills[0].commands[0].x, 0);
  nearPt(fills[1].commands[0].x, 20.83333);
});

test("counts array package pens and distinguishes added depth from negative row skips", () => {
  const { width, height, vertical } = table(String.raw`\usepackage{array}
    \begin{tabular}[t]{|c||c|}
      \begin{tikzpicture}[baseline]\fill (0,-7pt) rectangle (10pt,10pt);\end{tikzpicture} & \\[2pt]
      & \\*[-1pt]
      \hline\hline
    \end{tabular}`);
  nearPt(width, 37.6);
  // The first row is already deeper than the requested 3.6pt + 2pt.
  nearPt(height, 17 + 12 - 1 + 2.8);
  [0.2, 22.6, 25, 37.4].forEach((x, i) => nearPt(vertical[i].x, x));
});

test("nested picture placement does not translate its saved, unremembered node anchors", () => {
  const result = tikzToSvg(String.raw`\begin{tikzpicture}
    \node[draw] at (1,2) {\tikz \node[draw] (B) at (5pt,2pt) {B}; };
    \draw (B.center) -- (0,0);
  \end{tikzpicture}`);
  assert.deepEqual(result.diagnostics, []);
  const inner = result.ir.items.find(item => item.id === "B");
  nearPt(inner.x, pt - 5 / 3);
  nearPt(inner.y, 2 * pt);
  nearPt(result.ir.coordinates.B.x, 5);
  nearPt(result.ir.coordinates.B.y, 2);
});

test("bare split anchors follow the text boxes, not the outer border separation", () => {
  const source = fs.readFileSync("test/fixtures/examples/latex-examples/b-tree-node.tex", "utf8");
  const { ir, diagnostics } = tikzToSvg(source);
  assert.deepEqual(diagnostics, []);
  const split = ir.items.find(i => i.shape === "rectangleSplit");
  const parts = split.shapeData.rectangleSplit.parts;
  const pointers = ir.items.filter(i => i.type === "path");
  assert.equal(pointers.length, 6);
  // The first text origin is half the inner rectangle width minus .3333em.
  nearPt(ir.items.find(i => i.text?.includes("isLeaf")).x, -94.4775);
  pointers.forEach((item, i) => {
    const part = parts[2 * (i + 1)];
    nearPt(item.commands[0].x, part.originX * pt);
    nearPt(item.commands[0].y - .15, part.originY * pt);
  });
});

test("records a document tabular as structural picture layout metadata", () => {
  const source = fs.readFileSync(B_TREE_EVOLUTION, "utf8");
  const parsed = parseTikz(source);
  const layout = parsed.ast.tabularLayouts[0];

  assert.deepEqual(parsed.diagnostics, []);
  assert.ok(layout, "expected the B-tree evolution table to be recognized");
  assert.deepEqual(layout.columns.map((column) => column.align), ["c", "c"]);
  assert.equal(layout.columns[0].rightRule, true, "expected the c|c column separator");
  assert.equal(layout.rows.length, 7);
  assert.deepEqual(layout.rows[0].cells.map((cell) => cell.pictureIndices), [[0], [1]]);
  assert.equal(layout.rows[1].blank, true, "expected the explicit row after the first hline");
  assert.equal(layout.rows[3].blank, true, "expected the explicit row after the second hline");
  assert.deepEqual(layout.rows[6].cells.map((cell) => cell.pictureIndices), [[6], [7]]);
  assert.equal(layout.rows[5].cells[0].text, "Node is full $\\rightarrow$ first split node");
  assert.equal(layout.rows[1].rulesBefore, 1);
  assert.equal(layout.rows[3].rulesBefore, 1);
  assert.equal(layout.rows[5].rulesBefore, 1);
});

test("lays out tabular tikzpictures into rows and columns rather than inline source order", () => {
  const source = fs.readFileSync(B_TREE_EVOLUTION, "utf8");
  const result = tikzToSvg(source, { mathRenderer: "svg-text" });
  const verticalRules = result.ir.items.filter((item) => item.subtype === "tabular-vrule");
  const horizontalRules = result.ir.items.filter((item) => item.subtype === "tabular-hline");
  const tableText = result.ir.items.find((item) => item.subtype === "tabular-text");
  const viewBox = result.svg.match(/\bviewBox="([^"]+)"/)?.[1]?.split(/\s+/).map(Number);

  assert.deepEqual(result.diagnostics, []);
  assert.equal(verticalRules.length, 1, "expected the c|c separator");
  assert.equal(horizontalRules.length, 3, "expected each source hline");
  assert.equal(tableText?.text, "Node is full $\\rightarrow$ first split node");
  assert.ok(viewBox, "expected an SVG viewBox");
  assert.ok(viewBox[3] > viewBox[2] * 0.45, `expected a multi-row table, got ${viewBox[2]} x ${viewBox[3]}`);
  assert.doesNotMatch(result.svg, /\\hline/, "table rules must be painted paths, not literal text");
});

test("keeps a selected figure independent from its enclosing document tabular", () => {
  const source = fs.readFileSync(B_TREE_EVOLUTION, "utf8");
  const parsed = parseTikz(source, { activeFigureId: "figure:0" });

  assert.equal(parsed.ast.pictures.length, 1);
  assert.deepEqual(parsed.ast.tabularLayouts, []);
  assert.equal(parsed.ast.pictures[0].tabularLayout, null);
});
