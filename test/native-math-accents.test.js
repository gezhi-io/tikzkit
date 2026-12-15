import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { layoutNativeMath } from "../src/tex/mathBox.js";
import { nativeMathGroups } from "./helpers/native-math-svg.js";

const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 0.001,
  `${label}: ${actual} TeX pt differs from native ${expected} TeX pt`);

// Widths, heights and horizontal shifts from pdfTeX's shipped boxes in
// fixtures/native-math-accent-metrics.tex. Accent hboxes have zero advance.
test("ordinary math accents use the OT1 mark and the skew of the nucleus", () => {
  for (const [tex, mark, width, height, depth, shift] of [
    ["\\dot q", "\u02d9", 4.8229, 6.67859, 1.94444, 1.85593],
    ["\\ddot q", "\u00a8", 4.8229, 6.67859, 1.94444, 0.74481],
    ["\\tilde f", "\u02dc", 5.97226, 9.31749, 1.94444, 2.15285],
    ["\\bar f", "\u00af", 5.97226, 8.31667, 1.94444, 2.15285],
    ["\\acute x", "\u00b4", 5.71527, 6.94444, 0, 0.63542],
    ["\\grave x", "\u02cb", 5.71527, 6.94444, 0, 0.63542],
    ["\\check x", "\u02c7", 5.71527, 6.28473, 0, 0.63542],
    ["\\breve x", "\u02d8", 5.71527, 6.94444, 0, 0.63542],
    ["\\mathring x", "\u02da", 5.71527, 6.94444, 0, -0.61458]
  ]) {
    const box = layoutNativeMath(tex);
    assert.ok(box, tex);
    assert.equal(box.items[0].family, "TikZKitCMR10", tex);
    assert.equal(box.items[0].text, mark, tex);
    close(box.items[0].x, shift, tex);
    close(box.width, width, tex);
    close(box.height, height, tex);
    close(box.depth, depth, tex);
  }
});

test("fixed accents retain the original nucleus when attaching scripts and selecting optical fonts", () => {
  for (const [tex, options, width, height, depth, shift, role] of [
    ["\\bar f^{-1}", {}, 16.7084, 8.31667, 1.94444, 2.15285, "CMR10"],
    ["\\dot q^2_1", {}, 9.30904, 8.14003, 2.4821, 1.85593, "CMR10"],
    ["\\dot{xy}", {}, 10.97687, 6.67859, 1.94444, 4.09955, "CMR10"],
    ["\\scriptstyle\\ddot{\\theta}_2", {}, 7.71184, 6.55556, 1, 0.66492, "CMR7"],
    ["\\bar{\\dot q}", {}, 4.8229, 8.05081, 1.94444, -0.08855, "CMR10"],
    ["\\bar i", { fontSizePt: 9 }, 3.16519, 7.19958, 0, -0.72989, "CMR9"],
    ["\\dot x", { mathVersion: "bold" }, 6.59027, 6.94444, 0, 2.01736, "CMBX10"]
  ]) {
    const box = layoutNativeMath(tex, options);
    assert.ok(box, tex);
    assert.equal(box.items[0].family, "TikZKit" + role, tex);
    close(box.items[0].x, shift, tex);
    close(box.width, width, tex);
    close(box.height, height, tex);
    close(box.depth, depth, tex);
  }
  assert.equal(layoutNativeMath("\\mathnormal{\\dot x}"), null);
});

test("vector marks use OML char boxes, even inside a roman or bold alphabet", () => {
  // The native probe reports the shift of the zero-width accent hbox.
  for (const [tex, options, width, height, depth, shift, role] of [
    ["\\vec F", {}, 7.81946, 9.67221, 0, 1.474, "CMMI10"],
    ["\\vec F_1", {}, 10.91669, 9.67221, 1.49998, 1.474, "CMMI10"],
    ["\\vec{F}_1", {}, 10.91669, 9.67221, 1.49998, 1.474, "CMMI10"],
    ["\\vec b_{\\vec a}", {}, 9.12930, 9.78334, 1.58667, -1.12326, "CMMI10"],
    ["\\vec{AB}", {}, 15.58682, 9.67221, 0, 4.52432, "CMMI10"],
    ["\\scriptstyle\\vec e_1", {}, 7.69695, 5.03110, 1, -0.25935, "CMMI7"],
    ["\\scriptscriptstyle\\vec x", {}, 3.95836, 3.61221, 0, -0.07205, "CMMI5"],
    ["\\mathbf{\\vec x}", {}, 6.06941, 7.28334, 0, -0.23439, "CMMI10"],
    ["\\mathnormal{\\vec x}", {}, 5.71527, 7.14444, 0, -0.13367, "CMMI10"],
    ["\\vec x", { fontSizePt: 9 }, 5.24304, 6.44, 0, -0.12620, "CMMI9"],
    ["\\vec x", { mathVersion: "bold" }, 6.59027, 7.24443, 0, -0.03471, "CMMIB10"]
  ]) {
    const box = layoutNativeMath(tex, options);
    assert.ok(box, tex);
    assert.equal(box.items[0].family, "TikZKit" + role, tex);
    assert.equal(box.items[0].text, "\ue07e", tex);
    close(box.items[0].x, shift, tex);
    close(box.width, width, tex);
    close(box.height, height, tex);
    close(box.depth, depth, tex);
  }
});

test("vector glyphs and nested scripts share their measured positions with SVG", () => {
  const { svg, diagnostics } = tikzToSvg(String.raw`\begin{tikzpicture}
    \node {$\vec F_1$};
    \node at (1,0) {$m\vec g$};
    \node at (2,0) {$\vec b_{\vec a}$};
  \end{tikzpicture}`);
  assert.deepEqual(diagnostics, []);
  assert.doesNotMatch(svg, /<foreignObject/);
  const groups = nativeMathGroups(svg);
  assert.deepEqual(groups.map(group => group.text), ["\ue07eF1", "m\ue07eg", "\ue07eb\ue07ea"]);
  const [arrow, F, sub] = groups[0].glyphs;
  close(arrow.y - F.y, -2.52777, "F accent");
  close(sub.x - F.x, 6.43056, "F subscript");
  close(sub.y - F.y, 1.49998, "F subscript");
  const [, gravity, g] = groups[1].glyphs;
  close(gravity.x - g.x, -0.42708, "g accent");
  close(gravity.y, g.y, "g baseline");
  const [, b, inner, a] = groups[2].glyphs;
  assert.equal(inner.family, "TikZKitCMMI7");
  close(inner.x - a.x, -0.41815, "script accent");
  close(a.y - b.y, 1.58667, "vector subscript");
});

test("dots between vectors use three punctuation atoms and script-dependent glue", () => {
  for (const [tex, text, width, height] of [
    ["\\dots", "...", 11.66661, 1.05554],
    ["\\ldots", "...", 11.66661, 1.05554],
    ["\\cdots", "\u00b7\u00b7\u00b7", 11.66661, 4.44444],
    ["\\scriptstyle\\ldots", "...", 7.125, 0.80556],
    ["a\\ldots b", "a...b", 24.57741, 6.94444],
    ["a_1,a_2,\\ldots", "a1,a2,...", 40.09947, 4.30554]
  ]) {
    const box = layoutNativeMath(tex);
    assert.ok(box, tex);
    assert.equal(box.items.map(item => item.text).join(""), text, tex);
    close(box.width, width, tex);
    close(box.height, height, tex);
  }
  assert.equal(layoutNativeMath("\\dots+1").items[0].family, "TikZKitCMMI10");
  assert.equal(layoutNativeMath("\\dots+1", { mathExtension: "ams" }).items[0].family, "TikZKitCMSY10");
});

test("vector chains place every successive node at its MacTeX center", () => {
  const source = readFileSync(new URL("fixtures/native-math-vectors.tex", import.meta.url), "utf8");
  const { svg, diagnostics, ir } = tikzToSvg(source);
  assert.deepEqual(diagnostics, []);
  // \pgfpointanchor{<name>}{center} in the original positioning picture.
  for (const [name, x] of Object.entries({ X1: 0, x_dots_1: 22.47044, Xj: 44.8046, x_dots_2: 72.13876, Xn: 100.08781 })) {
    close(ir.coordinates[name].x * 72.27 / 2.54, x, name);
  }
  const groups = nativeMathGroups(svg);
  assert.equal(groups.filter(g => g.text === "...").length, 2);
  assert.ok(groups.some(g => g.glyphs.some(mark => mark.text === "\ue07e" && mark.family === "TikZKitCMMIB10")));
  assert.doesNotMatch(svg, /<foreignObject/);
});

test("the fixed accent sheet emits separate MacTeX accents, nuclei and scripts", () => {
  const source = readFileSync(new URL("fixtures/native-math-accents.tex", import.meta.url), "utf8");
  const { svg, diagnostics } = tikzToSvg(source);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(nativeMathGroups(svg).map(group => group.text), [
    "\u02d9q\u00a8q\u02dcf\u00aff\u22121\u02d9q21",
    "\u00b4x\u02cbx\u02c7x\u02d8x\u02dax",
    "\u00af\u02d9q\u02d9x\u02d9xyA\u00a8\u03b82"
  ]);
});

test("the measured dotted formula positions the ellipse split and its connecting paths", () => {
  const source = readFileSync(new URL("fixtures/examples/shapes/ellipse-split-physics.tex", import.meta.url), "utf8");
  const pt = 72.27 / 2.54;
  for (const options of [{}, { mathRenderer: "svg-text" }]) {
    const { ir, svg, diagnostics } = tikzToSvg(source, options);
    assert.deepEqual(diagnostics, []);
    const paths = ir.items.filter(item => item.type === "path");
    const [, east, lower, corner] = paths.map(path => path.commands[0]);
    close(east.x * pt, 49.01033, "east");
    close(lower.x * pt, -27.37267, "lower x");
    close(lower.y * pt, -11.90001, "lower y");
    close(corner.x * pt, -34.65556, "north west x");
    close(corner.y * pt, 24.42581, "north west y");
    const formula = nativeMathGroups(svg).find(group => group.text === "p(t)=m\u02d9q(t)");
    assert.ok(formula);
    const [dot, q] = formula.glyphs.slice(6, 8);
    close(dot.x - q.x, 1.85593, "dot offset");
    close(dot.y, q.y, "dot baseline");
  }
});
