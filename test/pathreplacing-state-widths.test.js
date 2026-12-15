import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";

function fixture(id) {
  return readFileSync(new URL("./fixtures/examples/decorations/pathreplacing-" + id + ".tex", import.meta.url), "utf8");
}

function render(source) {
  const result = tikzToSvg(source);
  assert.deepEqual(result.diagnostics, []);
  return result;
}

const arcs = path => path.commands.filter(c => c.type === "curveTo");

test("the manual wave diagram includes the last red arc and its full paper extent", () => {
  const { ir, svg } = render(fixture("waves"));
  const waves = ir.items.filter(item => item.commands && arcs(item).length);
  assert.deepEqual(waves.map(item => [item.style.stroke, arcs(item).length]), [["blue", 5], ["red", 5]]);
  const [, width, height] = svg.match(/width="([\d.]+)pt" height="([\d.]+)pt"/);
  assert.ok(Math.abs(width - 119.392) < .03 && Math.abs(height - 101.958) < .03, width + " x " + height);
});

// Measured with pgfmoduledecorations: 4 * (1cm) - 5 * (8mm) is 1sp.
// TeX scans .8cm and 8mm differently; explicit 4cm is not 4 * (1cm).
const boundaries = [
  ["(4,0)", "8mm", 5, 5], ["(4,0)", ".8cm", 4, 4],
  ["(4,0)", "1cm", 4, 3], ["(4cm,0)", "1cm", 4, 4],
  ["(40mm,0)", "8mm", 5, 5], ["(3,4)", "1cm", 5, 5],
  ["(20pt,0)", "5pt", 4, 3], ["(1,0)--(1,1)", ".25cm", 8, 8]
];

function wavePaths(point, step) {
  return ["waves", "expanding waves"].map(name =>
    "\\draw[decorate,decoration={" + name + ",angle=20,segment length=" + step + "}] (0,0)--" + point + ";"
  ).join("\n");
}

function document(body) {
  return "\\documentclass{article}\n\\usepackage{tikz}\n\\usetikzlibrary{decorations.pathreplacing}\n" +
    "\\begin{document}\n\\begin{tikzpicture}\n" + body + "\n\\end{tikzpicture}\n\\end{document}";
}

function counts(source) {
  return render(source).ir.items.filter(i => i.type === "path").map(i => arcs(i).length);
}

test("fixed and expanding wave states distinguish short, exact and positive sp remainders", () => {
  for (const [point, step, fixed, expanding] of boundaries) {
    assert.deepEqual(counts(document(wavePaths(point, step))), [fixed, expanding], point + " by " + step);
  }
});

test("postactions keep physical coordinates and do not change the original path", () => {
  const source = document(String.raw`
    \def\step{1cm}
    \draw[decoration={expanding waves,angle=15,segment length=\step},postaction={decorate,draw,red}]
      (0,0) -- ++(4cm,0);
    \draw[decoration={expanding waves,angle=15,segment length=\step},postaction={decorate,draw,red}]
      (0,1) -- ++(4,0);`);
  assert.deepEqual(counts(source), [0, 4, 0, 3]);
});

test("the ticks final state sees the last input leg or the pre/post boundary", () => {
  const { ir } = render(document(String.raw`
    \draw[decorate,decoration={ticks,segment length=10pt,amplitude=2pt}]
      (0,0) -- (5pt,0) -- (5pt,15pt);
    \draw[decorate,decoration={ticks,segment length=10pt,amplitude=2pt,pre length=5pt,post length=5pt}]
      (0,0) -- (50pt,0);`));
  const [turn, straight] = ir.items.filter(i => i.type === "path");
  const inPt = c => [c.x, c.y].map(n => Math.round(n * 72.27 / 2.54 * 1e4) / 1e4);
  assert.deepEqual(turn.commands.slice(-2).map(inPt), [[3, 0], [7, 0]]);
  assert.deepEqual(straight.commands.slice(-4).map(inPt), [[45, 2], [45, -2], [45, 0], [50, 0]]);
});

test("invalid and impractically small decoration widths stop before allocating states", () => {
  for (const [step, warning] of [["0pt", "decoration-step"], ["1sp", "decoration-state-limit"]]) {
    const source = document("\\draw[decorate,decoration={ticks,segment length=" + step + "}] (0,0) -- (1,0);");
    const { diagnostics, ir } = tikzToSvg(source);
    assert.deepEqual(diagnostics.map(d => d.code), [warning]);
    assert.equal(ir.items.find(i => i.type === "path").commands.length, 2);
  }
});

test("curved post sections start after the remaining curve time, not at the last full step", () => {
  // Start of the final straight stroke, in the original pdf2svg path's PDF points.
  for (const [id, x, y] of [
    ["fixed-waves/math", 57.13025, 26.29975],
    ["border-states/physics", 58.18394, 2.41947],
    ["expanding-waves/physics", 203.15853, 5.92603]
  ]) {
    const { ir } = render(fixture(id));
    const tail = ir.items.find(i => i.commands?.length > 10 && i.commands.at(-1).type === "lineTo").commands.at(-2);
    assert.equal(tail.type, "moveTo");
    assert.ok(Math.hypot(tail.x * 72 / 2.54 - x, tail.y * 72 / 2.54 - y) < .05, id + ": " + JSON.stringify(tail));
  }
});

test("the source cubic contributes its control points at the decoration's own pen width", () => {
  for (const [name, height] of [["fixed-waves/physics", 86.091], ["border-states/physics", 88.814]]) {
    const { svg } = render(fixture(name));
    const [, actual] = svg.match(/height="([\d.]+)pt"/);
    assert.ok(Math.abs(Number(actual) - height) < .01, name + ": " + actual);
  }
});

test("wave counts agree with installed PGF state execution", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1"
}, () => {
  const draws = boundaries.map(([point, step]) => wavePaths(point, step)).join("\n");
  const source = document(draws);
  const observe = String.raw`\makeatletter
\let\runstate\pgf@decorate@do@code
\def\pgf@decorate@do@code{\typeout{EXEC:\pgf@decorate@current@state}\runstate}
\makeatother`;
  const native = document(observe + "\n" + draws.replaceAll("\\draw", "\\typeout{PATH}\n\\draw"));
  const cwd = mkdtempSync(join(tmpdir(), "tikzkit-wave-"));
  try {
    writeFileSync(join(cwd, "waves.tex"), native);
    execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex", [
      "-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", "waves.tex"
    ], { cwd, timeout: 30000 });
    const log = readFileSync(join(cwd, "waves.log"), "utf8");
    const measured = log.split(/^PATH$/m).slice(1).map(block => (block.match(/^EXEC:(wave|last)$/gm) || []).length);
    assert.equal(measured.length, 2 * boundaries.length);
    assert.deepEqual(counts(source), measured);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
