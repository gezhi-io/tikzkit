import assert from "node:assert/strict";
import { assertNativePlainText } from "./helpers/native-math-svg.js";
import { readFile, mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { preprocessTikzSource } from "../src/frontend/latex-shell.js";
import { layoutNativeText } from "../src/tex/textBox.js";
import { renderExampleFixtures } from "../scripts/render-example-fixtures.js";

function near(actual, expected, tolerance = 0.0001) {
  assert.ok(Math.abs(actual - expected) < tolerance, "expected " + expected + " cm, got " + actual);
}

function bounds({ commands }) {
  const xs = commands.map(c => c.x).filter(Number.isFinite);
  const ys = commands.map(c => c.y).filter(Number.isFinite);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.max(...ys), bottom: Math.min(...ys) };
}

function checkPage(svg, width, height) {
  const page = svg.match(/<svg\b[^>]*\bwidth="([\d.]+)pt" height="([\d.]+)pt"/);
  assert.ok(page, "expected a physical page size");
  // pdfTeX rounds the media box to 0.001 bp.
  for (const [actual, expected] of [[page[1], width], [page[2], height]]) {
    assert.ok(Math.abs(Number(actual) - expected) < .002, "expected " + expected + " bp, got " + actual);
  }
}

test("lowers PGFPlots' standalone custom legend internals into normal TikZ primitives", () => {
  const source = String.raw`\begin{tikzpicture}
\begingroup
\csname pgfplots@init@cleared@structures\endcsname
[legend entries={one,two},legend style={at={(2,-3)},anchor=center}]
\csname pgfplots@addlegendimage\endcsname{blue,fill=blue!20,area legend}
\csname pgfplots@addlegendimage\endcsname{->,red,sharp plot}
\csname pgfplots@createlegend\endcsname
\endgroup
\end{tikzpicture}`;

  const result = preprocessTikzSource(source);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.source.includes("pgfplots@createlegend"), false);
  assert.equal(result.source.includes("\\begingroup"), false);
  assert.match(result.source, /\\draw\[blue,fill=blue!20,area legend\]/);
  assert.match(result.source, /\\draw\[->,red,sharp plot\]/);
  const { ir, diagnostics } = tikzToSvg(source);
  assert.deepEqual(diagnostics, []);
  const [frame, area, line] = ir.items.filter(item => item.type === "path");
  const labels = ir.items.filter(item => item.type === "textNode");
  // MacTeX matrix anchors in cm. Frame anchors include half of the .4pt pen.
  const pen = .2 * 2.54 / 72.27;
  near(bounds(frame).left - pen, 1.236850);
  near(bounds(frame).top + pen, -2.545628);
  near(bounds(area).left, 1.356347);
  near(bounds(area).top, -2.695261);
  near(bounds(area).bottom, -2.895261);
  near(bounds(line).right, 1.956347);
  near(bounds(line).top, -3.172310);
  assert.equal(line.style.stroke, "red");
  assert.ok(line.style.markerEnd);
  assert.deepEqual(labels.map(label => label.font.sizePt), [10, 10]);
  for (const label of labels) near(label.x, 2.307031);
  near(labels[0].y - labels[1].y, .377049);
});

test("custom legend measures explicit smaller left-aligned labels, descenders and math", () => {
  const { ir, svg, diagnostics } = tikzToSvg(String.raw`\documentclass[border=4pt]{standalone}
  \begin{document}
  \begin{tikzpicture}
    \begingroup
    \csname pgfplots@init@cleared@structures\endcsname
    [legend entries={one,H,gyp,Longer label,$\frac{A_i}{g_j}$},
     legend style={at={(2,-3)},anchor=north west,font=\small},legend cell align=left]
    \csname pgfplots@addlegendimage\endcsname{blue,fill=blue!20,area legend}
    \csname pgfplots@addlegendimage\endcsname{red,sharp plot}
    \csname pgfplots@addlegendimage\endcsname{->,red,sharp plot}
    \csname pgfplots@addlegendimage\endcsname{blue,fill=blue!20,area legend}
    \csname pgfplots@addlegendimage\endcsname{red,sharp plot}
    \csname pgfplots@createlegend\endcsname
    \endgroup
  \end{tikzpicture}
  \end{document}`);
  assert.deepEqual(diagnostics, []);
  checkPage(svg, 85.809, 68.010);
  const [frame, ...samples] = ir.items.filter(item => item.type === "path");
  const labels = ir.items.filter(item => item.type === "textNode");
  near(bounds(frame).left, 2 + .2 * 2.54 / 72.27);
  near(bounds(frame).top, -3 - .2 * 2.54 / 72.27);
  assert.equal(labels.length, 5);
  for (const label of labels) {
    assert.equal(label.font.sizePt, 9);
    assert.equal(label.svgTextAnchor, "start");
    near(label.svgTextX, 2.796822);
  }
  const centers = [-3.242065, -3.611534, -3.981003, -4.352229, -4.799735];
  samples.forEach((sample, i) => near((bounds(sample).top + bounds(sample).bottom) / 2, centers[i]));
  assert.ok(labels[2].y < centers[2]);
  assert.ok(labels[4].y < centers[4]);
});

test("custom legend respects grouped commas, picture font and the legend image post style", () => {
  const { ir, svg, diagnostics } = tikzToSvg(String.raw`\documentclass[border=4pt]{standalone}
    \begin{document}
    \begin{tikzpicture}[font=\footnotesize]
      \begingroup
      \csname pgfplots@init@cleared@structures\endcsname
      [legend entries={{one, two},{red, blue}},legend image post style={thick},
       legend style={at={(2,-3)},anchor=center}]
      \csname pgfplots@addlegendimage\endcsname{blue,fill=blue!20,area legend}
      \csname pgfplots@addlegendimage\endcsname{->,red,sharp plot}
      \csname pgfplots@createlegend\endcsname
      \endgroup
    \end{tikzpicture}
    \end{document}`);
  assert.deepEqual(diagnostics, []);
  const labels = ir.items.filter(item => item.type === "textNode");
  assert.deepEqual(labels.map(label => [label.text, label.font.sizePt]), [["one, two", 8], ["red, blue", 8]]);
  const [frame, area, line] = ir.items.filter(item => item.type === "path");
  assert.equal(area.style.lineWidth, 2 * frame.style.lineWidth);
  assert.equal(line.style.lineWidth, area.style.lineWidth);
  assert.ok(line.style.markerEnd);
  checkPage(svg, 68.605, 33.749);
});

test("renders the actual standalone PGFPlots custom legend in the dependency graph", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "tikzkit-custom-legend-"));
  const summary = await renderExampleFixtures({
    fixtureRoot: path.resolve("test", "fixtures", "examples"),
    outputRoot,
    only: ["latex-examples-informatikstudium-kit-abhaengigkeitsgraph"],
    skipTikztosvg: true,
    skipPng: true
  });

  const [entry] = summary.cases;
  assert.deepEqual(entry.diagnostics, []);
  const svg = await readFile(path.join(outputRoot, entry.tikzkitSvg), "utf8");
  assertNativePlainText(svg, "Pflichtmodul");
  assert.match(svg, /Harte Abhängigkeit/);
});

test("KIT custom legend centers all six labels and keeps the picture's arrow tips", async () => {
  const file = new URL("./fixtures/examples/latex-examples/informatikstudium-kit-abhaengigkeitsgraph.tex", import.meta.url);
  const { ir, diagnostics } = tikzToSvg(await readFile(file, "utf8"));
  assert.deepEqual(diagnostics, []);
  const first = ir.items.findIndex(item => item.text === "Pflichtmodul");
  const items = ir.items.slice(first - 1);
  const labels = items.filter(item => item.type === "textNode");
  const samples = items.filter(item => item.type === "path");
  assert.equal(labels.length, 6);
  assert.equal(samples.length, 6);
  // The source selects T1. MacTeX reports the ecrm1000 row centers and
  // baselines relative to the matrix center (-3,-12), in TeX points.
  const centers = [30.966949, 18.580170, 6.193390, -6.193390, -18.580170, -30.966949];
  const baselines = [28.273132, 15.886353, 3.499573, -8.887207, -21.273987, -33.660767];
  for (const [index, label] of labels.entries()) {
    assert.equal(label.font.sizePt, 10);
    near(label.x, -2.692966);
    const { top, bottom } = bounds(samples[index]);
    near((top + bottom) / 2, -12 + centers[index] * 2.54 / 72.27);
    const box = layoutNativeText(label.text, label.font);
    near(label.y - (box.height - box.depth) * 1.27 / 72.27, -12 + baselines[index] * 2.54 / 72.27);
  }
  for (const sample of samples.slice(0, 4)) {
    const { left, right, top, bottom } = bounds(sample);
    near(right - left, .6);
    near(top - bottom, .2);
  }
  assert.deepEqual(samples.slice(4).map(p => p.style.markerEnd?.kind), ["stealth-prime", "stealth-prime"]);
  assert.deepEqual(samples.slice(4).map(p => p.style.stroke), ["black", "red"]);
});
