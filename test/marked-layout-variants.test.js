import assert from "node:assert/strict";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { nativeTextGroups } from "./helpers/native-math-svg.js";

const near = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 0.002, actual + " differs from " + expected);
const texPtPerCm = 72.27 / 2.54;
const preview = (body, preamble = "") =>
  "\\documentclass{article}\n" + preamble + "\n\\begin{document}\\begin{preview}\n" + body
  + "\n\\end{preview}\\end{document}";

test("marked tabular honors l/c/r, actual rules and configured glue", () => {
  const result = tikzToSvg(preview(String.raw`
\begin{tabular}{l|cr}
1\tikzmark{first}2 & 1 & 1\\
\hline\hline
345 & 345 & 345\\
\end{tabular}`, String.raw`
\setlength\tabcolsep{3pt}
\setlength{\arrayrulewidth}{1pt}
\setlength\doublerulesep{4pt}`));
  assert.deepEqual(result.diagnostics, []);
  const groups = nativeTextGroups(result.svg);
  const narrow = groups.filter(g => g.text === "1");
  const wide = groups.filter(g => g.text === "345");
  assert.equal(wide.length, 3);
  narrow.forEach((g, i) => {
    near((g.x - wide[i].x) / g.scale, [0, 5, 10][i]);
    near((wide[i].y - g.y) / g.scale, 18);
  });
  near(result.ir.coordinates.first.x * texPtPerCm, 3 + 5);
  const paths = result.ir.items.filter(i => i.type === "path").map(i => i.commands);
  const horizontal = paths.filter(([a, b]) => a.y === b.y);
  const vertical = paths.filter(([a, b]) => a.x === b.x);
  assert.equal(horizontal.length, 2);
  near((horizontal[0][0].y - horizontal[1][0].y) * texPtPerCm, 5);
  assert.equal(new Set(vertical.map(([a]) => a.x)).size, 1, "no implicit exterior rules");
});

test("marked tabular retains an escaped ampersand, an empty row and its paragraph measure", () => {
  const table = String.raw`\begin{tabular}{l}R\&D\tikzmark{x}\\ \\X\\\end{tabular}`;
  const overlay = String.raw`\begin{tikzpicture}[overlay]\draw (x) -- +(0,1);\end{tikzpicture}`;
  const sizes = [];
  for (const separator of [" ", "\n\n"]) {
    const result = tikzToSvg(preview(table + separator + overlay, "\\setlength{\\textwidth}{150pt}"));
    assert.deepEqual(result.diagnostics, []);
    const rows = nativeTextGroups(result.svg);
    const a = rows.find(g => g.text === "R&D"), b = rows.find(g => g.text === "X");
    near((b.y - a.y) / b.scale, 24);
    sizes.push(Number(result.svg.match(/\bwidth="([\d.]+)pt"/)[1]));
  }
  assert.ok(sizes[0] < 60);
  near(sizes[1], 150 * 72 / 72.27);
});

test("marks within a single array cell keep distinct cursor positions and use the supplied fit padding", () => {
  const formula = String.raw`$\left[\begin{array}{*{2}{r}}
    \tikzmark{start}{$x$}12\tikzmark{end}{}3 & 1\\
    9 & 0
    \end{array}\right]
    \begin{tikzpicture}[overlay]\node[draw,inner sep=PAD,fit=(start.north west) (end.south east)] {};\end{tikzpicture}$`;
  const fits = ["0pt", "4pt"].map(padding => {
    const { diagnostics, ir } = tikzToSvg(preview(formula.replace("PAD", padding)));
    assert.deepEqual(diagnostics, []);
    near((ir.coordinates.end.x - ir.coordinates.start.x) * texPtPerCm, 10);
    return ir.items.find(i => i.type === "nodeBox" && i.style.stroke === "black");
  });
  near((fits[1].width - fits[0].width) * texPtPerCm, 8);
  near((fits[1].height - fits[0].height) * texPtPerCm, 8);
});

test("retains the previous mark/overlay path for non-basic tabular preambles", () => {
  const { ir, diagnostics } = tikzToSvg(preview(String.raw`
    \begin{tabular}{l@{}r}A & B\tikzmark{top}\\C & D\tikzmark{bottom}\\\end{tabular}
    \begin{tikzpicture}[overlay]\draw (top) -- (bottom);\end{tikzpicture}`));
  assert.deepEqual(diagnostics, []);
  assert.ok(ir.coordinates.top.y > ir.coordinates.bottom.y);
  assert.ok(ir.items.some(i => i.text === "D"));
});
