import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { layoutNativeMath } from "../src/tex/mathBox.js";
import { normalizeBrowserMathMacros, normalizeTikzText } from "../src/tikz/text.js";
import { layoutNativeScopedParagraph } from "../src/tikz/textMetrics.js";
import { assertNativePlainText, assertNativeText } from "./helpers/native-math-svg.js";

function fixture(name) {
  const file = new URL("./fixtures/examples/latex-examples/" + name + ".tex", import.meta.url);
  const result = tikzToSvg(readFileSync(file, "utf8"));
  assert.deepEqual(result.diagnostics, []);
  return result;
}

function near(value, target, tolerance = 0.001) {
  assert.ok(Math.abs(value - target) < tolerance, value + "pt vs " + target + "pt");
}

test("a text-width path label reflows inside each forced row without printing the break", () => {
  const { svg } = fixture("agent-environment-diagram-rl");
  const { glyphs } = assertNativePlainText(svg, "Zustand xk, Kosten / Belohnung rk");
  const starts = glyphs.filter(g => ["Z", "x", "K", "B", "r"].includes(g.text));
  assert.deepEqual(starts.map(g => g.text), ["Z", "x", "K", "B", "r"]);
  starts.forEach((g, i) => {
    near(g.x, 0);
    near(g.y, i * 12);
  });
  assert.doesNotMatch(svg, /\\newline/);
});

test("forced rows retain the minipage baseline and do not split a math array", () => {
  const font = { sizePt: 10, baselineSkipPt: 12 };
  const text = String.raw`Alpha beta gamma\newline Delta\\Epsilon`;
  const box = layoutNativeScopedParagraph(normalizeTikzText(text), font, 55, "left");
  assert.ok(box);
  assert.deepEqual(box.rows.map(row => row.baseline), [0, 12, 24, 36]);
  near(box.height, box.rows[0].height);
  near(box.depth, 36 + box.rows.at(-1).depth);
  const array = String.raw`$\begin{matrix}1\\2\end{matrix}$\newline{}end`;
  const mixed = layoutNativeScopedParagraph(normalizeTikzText(array), font, 55, "left");
  assert.equal(mixed.rows.length, 2);
  assert.equal(mixed.items.map(g => g.text).join(""), "12end");
});

test("a size declaration applies across both kinds of minipage break", () => {
  const { svg, diagnostics } = tikzToSvg(String.raw`\begin{tikzpicture}
    \node[align=left,text width=55pt,inner sep=0pt] {\small Alpha beta gamma\newline Delta\\Epsilon};
  \end{tikzpicture}`);
  assert.deepEqual(diagnostics, []);
  const { glyphs } = assertNativePlainText(svg, "Alpha beta gamma Delta Epsilon");
  assert.ok(glyphs.every(g => g.size === 9));
  // The enclosing paragraph's 12pt baselineskip returns on the final row.
  assert.deepEqual(glyphs.filter(g => g.x === 0).map(g => g.y), [0, 11, 22, 34]);
});

test("nicefrac uses the current math quad, optical script font and M-height raise", () => {
  // pdfTeX 2025 \wd, \ht, \dp of \hbox{$...$}, including the slash depth.
  for (const [tex, size, w, h, d] of [
    [String.raw`\nicefrac{6}{10}`, 10, 15.29178, 7.5, 2.5],
    [String.raw`\scriptstyle\nicefrac{6}{10}`, 10, 12.93999, 5.25, 1.75],
    [String.raw`\scriptscriptstyle\nicefrac{6}{10}`, 10, 12.66223, 4.58888, 1.25],
    [String.raw`A~\nicefrac{6}{10}`, 12, 29.35002, 9, 3],
    [String.raw`\nicefrac{1}{2}\cdot x`, 10, 24.24304, 7.5, 2.5],
    [String.raw`\nicefrac{a}{b}`, 10, 11.1877, 7.5, 2.5],
    [String.raw`\unitfrac[25]{m}{s^2}`, 10, 28.64043, 7.5, 2.5]
  ]) {
    const box = layoutNativeMath(normalizeBrowserMathMacros(tex), { fontSizePt: size });
    assert.ok(box, tex);
    near(box.width, w);
    near(box.height, h);
    near(box.depth, d);
  }
});

test("aligned probabilities share their measured box with circle geometry and edge labels", () => {
  const { ir, svg } = fixture("hidden-markov-model-abc-2");
  const { glyphs } = assertNativeText(svg, "A6/10B2/10C2/10");
  for (const [i, x] of [10.83336, 11.42015, 11.19584].entries()) {
    const [letter, numerator, slash, one, zero] = glyphs.slice(5 * i);
    const baseline = (i - 2) * 12;
    near(letter.x, 0);
    near(letter.y, baseline);
    near(numerator.x, x);
    near(numerator.y, baseline - 2.05);
    near(slash.y, baseline);
    near(one.y, baseline);
    near(zero.y, baseline);
    assert.deepEqual([letter, numerator, slash, one, zero].map(g => g.size), [10, 7, 10, 7, 7]);
    assert.match(slash.family, /CMMI/);
  }
  // The PDF path radius is in bp. PGF computes it with integer normalisation.
  near(ir.items.find(n => n.id === "x").width * 72 / 2.54, 2 * 21.465094, 0.005);
  assertNativeText(svg, "8/10");
  assert.doesNotMatch(svg, /<foreignObject/);
});
