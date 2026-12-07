import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { nativeMathGroups, nativeTextGroups } from "./helpers/native-math-svg.js";

const fixture = name => readFileSync("test/fixtures/examples/latex-examples/" + name + ".tex", "utf8");
const jordan = fixture("jordan-normal-form-block");
const texPtPerCm = 72.27 / 2.54;
const close = (value, expected, tolerance = 0.005) =>
  assert.ok(Math.abs(value - expected) < tolerance, value + " differs from " + expected);

function pageSize(svg) {
  return svg.match(/\bwidth="([\d.]+)pt" height="([\d.]+)pt"/).slice(1).map(Number);
}

test("typesets the marked Jordan equation and fits the actual remembered nodes", () => {
  const { svg, ir, diagnostics } = tikzToSvg(jordan);
  assert.deepEqual(diagnostics, []);
  assert.equal(ir.previewBorder, 0.2);
  const [width, height] = pageSize(svg);
  // Two-pass pdfLaTeX MediaBox in bp.
  close(width, 149.224);
  close(height, 77.745);
  const groups = nativeMathGroups(svg);
  const equation = groups.find(group => group.text.startsWith("Aλi="));
  assert.ok(equation.glyphs.some(g => g.family.includes("CMEX")), "expected assembled CM delimiters");
  assert.ok(equation.text.includes("λi1λi...0"));
  assert.equal(groups.filter(group => group.text === "λi").length, 2);
  const [blue, red] = ir.items.filter(item => item.type === "nodeBox");
  assert.equal(blue.style.fill, "rgb(217 217 255)");
  assert.equal(red.style.fill, "rgb(255 217 217)");
  assert.equal(blue.style.fillOpacity, 0.5);
  close(blue.width, 1.91465);
  close(blue.height, 1.4062);
  close(red.width, 0.47965);
  close(red.height, 0.5627);
  // The last two nodes share a baseline and x, not a center. Their native
  // pgfsyspdfmark y coordinates differ by 178404 scaled points.
  close(ir.coordinates["3"].x, ir.coordinates["4"].x);
  close((ir.coordinates["3"].y - ir.coordinates["4"].y) * texPtPerCm, 178404 / 65536);
  close((ir.coordinates["3"].x - ir.coordinates["1"].x) * texPtPerCm, (8269112 - 3354442) / 65536);
});

test("measures the cache tabular as a paragraph, with aligned text, baselines and a brace", () => {
  const { svg, ir, diagnostics } = tikzToSvg(fixture("cache-4-way-associative"));
  assert.deepEqual(diagnostics, []);
  const [width, height] = pageSize(svg);
  close(width, 355.050);
  close(height, 231.114);
  const groups = nativeTextGroups(svg);
  const find = text => groups.find(g => g.text === text);
  close(find("Tag").x, find("0").x);
  close(find("16").x, find("0").x);
  close((find("0").y - find("Tag").y) / find("0").scale, 14.8);
  close((find("16").y - find("0").y) / find("0").scale, 16 * 12);
  close((ir.coordinates.a.y - ir.coordinates.b.y) * texPtPerCm, 36);
  close(ir.coordinates.a.x * texPtPerCm, (7366732 - 372935) / 65536);
  const brace = ir.items.find(i => i.type === "path" && i.commands.length === 7);
  const label = ir.items.find(i => i.text?.includes("blibla"));
  assert.equal(label.rotation, 90);
  assert.ok(label.x > Math.max(...brace.commands.map(c => c.x)) + 0.2);
});

test("keeps ordinary matrices fitted and preserves the matrix fallback for unsupported native math", () => {
  const ordinary = tikzToSvg("\\begin{tikzpicture}\\matrix [matrix of math nodes] { a & 1 \\\\ };\\end{tikzpicture}");
  assert.ok(ordinary.ir.items.some(i => i.text === "$a$" && i.fitBox));
  const fallback = tikzToSvg(jordan.replace("\\ddots", "\\sum_{i=1}^n"));
  assert.deepEqual(fallback.diagnostics, []);
  assert.ok(fallback.ir.items.some(i => i.text?.includes("\\sum")));
  assert.ok(fallback.ir.items.some(i => i.subtype === "matrix-delimiter"));
  assert.equal(fallback.ir.items.filter(i => i.type === "nodeBox" && i.style.fill.startsWith("rgb")).length, 2);
});
