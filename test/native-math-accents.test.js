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
