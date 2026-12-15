import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { assertNativeText } from "./helpers/native-math-svg.js";
import { niceFractionMathFallback, renderNiceFractionMathFallback } from "../src/renderers/svg/mathNiceFractionFallback.js";

import { tikzToSvg } from "../src/index.js";
import {
  mathFallbackText,
  normalizeBrowserMathMacros,
  tikzHspaceText,
  normalizeTikzText
} from "../src/tikz/text.js";
import { estimateFormulaBox, parseMathText, wrapTeXTextLineByWidth } from "../src/tikz/textMetrics.js";

test("normalizes mathtools and nicefrac macros to browser math primitives", () => {
  const relation = normalizeTikzText(String.raw`$x \coloneqq s$`);
  assert.equal(relation.text, String.raw`$x \mathrel{≔} s$`);
  assert.equal(mathFallbackText(relation.text), "x ≔ s");
  assert.equal(mathFallbackText(String.raw`A~B`), "A B");

  const fraction = normalizeBrowserMathMacros(String.raw`\nicefrac[\mathrm]{a+b}{c_{d+1}}`);
  assert.doesNotMatch(fraction, /\\nicefrac/);
  assert.match(fraction, /\\raisebox\{0\.2em\}/);
  assert.match(fraction, /\\scriptsize\{\}\\mathrm\{a\+b\}/);
  assert.equal(mathFallbackText(fraction), "(a+b)/(c_d+1)");
});

test("normalizes TeX undelimited fraction arguments before browser math rendering", () => {
  assert.equal(normalizeBrowserMathMacros(String.raw`E_k=\frac12mv^2`), String.raw`E_k=\frac{1}{2}mv^2`);
  assert.equal(
    normalizeBrowserMathMacros(String.raw`\frac\pi2+\frac1{x}+\tfrac ab`),
    String.raw`\frac{\pi}{2}+\frac{1}{x}+\tfrac{a}{b}`
  );
});

test("normalizes units package math commands through upright units and nice fractions", () => {
  const normalized = normalizeBrowserMathMacros(String.raw`d=\unit[12]{m},\quad v=\unitfrac[36]{km}{h}`);

  assert.doesNotMatch(normalized, /\\unit(?:frac)?/);
  assert.match(normalized, /12\\,\\mathrm\{m\}/);
  assert.match(normalized, /36\\,\\mathord\{\\raisebox\{0\.2em\}/);
  assert.match(normalized, /\\scriptsize\{\}\\mathrm\{km\}/);
  assert.match(normalized, /\\scriptsize\{\}\\mathrm\{h\}/);

  const result = tikzToSvg(String.raw`
    \documentclass{standalone}
    \usepackage{units}
    \begin{document}
    \begin{tikzpicture}
      \node {$d=\unit[12]{m},\quad v=\unitfrac[36]{km}{h}$};
    \end{tikzpicture}
    \end{document}
  `, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  assert.doesNotMatch(result.svg, /\\unit(?:frac)?/);
  const { glyphs } = assertNativeText(result.svg, "d=12m,v=36km/h");
  assert.deepEqual(glyphs.filter(g => /[dv]/.test(g.text)).map(g => g.style), ["italic", "italic"]);
  const units = glyphs.filter(g => /[kmh]/.test(g.text));
  assert.ok(units.every(g => g.style === "normal"));
  assert.deepEqual(units.map(g => g.size), [10, 7, 7, 7]);
  assert.ok(Math.abs(units[3].y - units[1].y - 2.05) < 0.001);
});

test("keeps variables italic and units upright in multi-line units nodes", () => {
  const source = readFileSync(new URL("./fixtures/examples/units/math-mode-units.tex", import.meta.url), "utf8");
  const result = tikzToSvg(source, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  const { glyphs } = assertNativeText(result.svg, "d=12mv=36km/ha=m/s2");
  const variables = glyphs.filter(g => /[dva]/.test(g.text));
  assert.ok(variables.every(g => g.style === "italic" && g.x === 0));
  assert.deepEqual(variables.map(g => g.y), [-24, -12, 0]);
  assert.ok(glyphs.filter(g => /[kmhs]/.test(g.text)).every(g => g.style === "normal"));
  // A 5pt digit followed by the default tight 3mu space.
  assert.ok(Math.abs(glyphs[4].x - glyphs[3].x - (5 + 10 / 6)) < 0.001);
  assert.equal(glyphs.at(-1).size, 5);
  assert.ok(glyphs.at(-1).y < glyphs.at(-2).y);
});

test("normalizes gensymb default math symbols to their TeX Live fallbacks", () => {
  const degree = normalizeBrowserMathMacros(String.raw`63 \degree`);
  assert.equal(degree, String.raw`63^\circ`);
  assert.equal(mathFallbackText(degree), "63°");

  const symbols = normalizeBrowserMathMacros(String.raw`T=25\celsius,\quad R=10\ohm`);
  assert.equal(symbols, String.raw`T=25^\circ\mathrm{C},\quad R=10\Omega`);
  assert.equal(mathFallbackText(symbols), `T = 25°C,${tikzHspaceText("1em")}R = 10Ω`);
  assert.equal(mathFallbackText(String.raw`a\qquad b`), `a${tikzHspaceText("2em")}b`);

  const result = tikzToSvg(String.raw`\begin{tikzpicture}\node {$T=25\celsius,\quad R=10\ohm,\quad \scriptscriptstyle \varphi = 63 \degree$};\end{tikzpicture}`, {
    mathRenderer: "svg-text"
  });
  assert.deepEqual(result.diagnostics, []);
  const group = assertNativeText(result.svg, "T=25◦C,R=10Ω,φ=63◦");
  assert.equal(group.glyphs[0].size, 10);
  assert.equal(group.glyphs.find(g => g.text === "C").family, "TikZKitCMR10");
  assert.deepEqual(group.glyphs.filter(g => g.text === "◦").map(g => g.size), [7, 5]);
  assert.ok(group.glyphs.filter(g => g.text === "◦").every(g => g.y < 0));
  assert.doesNotMatch(result.svg, />degree|>celsius|>ohm|>quad</);
  const comma = group.glyphs.find(g => g.text === ",");
  assert.ok(group.glyphs.find(g => g.text === "R").x - comma.x > 12);
});

test("normalizes common amssymb relation and empty-set symbols for SVG text", () => {
  const source = String.raw`A\leqslant B,\quad B\nleq C,\quad \varnothing\nsubseteq A,\quad A\rightsquigarrow B,\quad P\therefore Q,\quad Q\because P`;

  assert.equal(mathFallbackText(source), `A ⩽ B,${tikzHspaceText("1em")}B ≰ C,${tikzHspaceText("1em")}∅ ⊈ A,${tikzHspaceText("1em")}A ⇝ B,${tikzHspaceText("1em")}P ∴ Q,${tikzHspaceText("1em")}Q ∵ P`);

  const result = tikzToSvg(String.raw`\begin{tikzpicture}\node {$${source}$};\end{tikzpicture}`, {
    mathRenderer: "svg-text"
  });
  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /⩽/);
  assert.match(result.svg, /≰/);
  assert.match(result.svg, /∅/);
  assert.match(result.svg, /⊈/);
  assert.match(result.svg, /⇝/);
  assert.match(result.svg, /∴/);
  assert.match(result.svg, /∵/);
  assert.doesNotMatch(result.svg, />leqslant|>nleq|>varnothing|>nsubseteq|>rightsquigarrow|>therefore|>because/);
});

test("keeps scoped textbf formatting off later matrix-node lines", () => {
  const normalized = normalizeTikzText(String.raw`\textbf{Enum}\\{\small (), Bool, Char}`);

  assert.equal(normalized.fontWeight, null);
  assert.equal(normalized.lineStyles[0].fontWeight, 700);
  assert.equal(normalized.lineStyles[1].fontWeight, null);
  assert.equal(normalized.lineStyles[1].scale, 0.9);
  assert.equal(normalized.lineStyles[1].fontSizePt, 9);
  assert.equal(normalized.lineStyles[1].baselineSkipPt, 11);
});

test("measures scoped text-width nodes as TeX minipage paragraphs", () => {
  const scoped = tikzToSvg(String.raw`
    \begin{tikzpicture}
      \node[ellipse,thick,draw,inner sep=0pt,text width=3cm,align=center]
        {\textbf{Enum}\\{\small (), Bool, Char, Ordering, Int, Integer, Float, Double}};
    \end{tikzpicture}
  `);
  const normal = tikzToSvg(String.raw`
    \begin{tikzpicture}
      \node[ellipse,thick,draw,inner sep=0pt,text width=3cm,align=center]
        {\textbf{Enum}\\(), Bool, Char, Ordering, Int, Integer, Float, Double};
    \end{tikzpicture}
  `);
  const scopedBox = scoped.ir.items.find((item) => item.type === "nodeBox");
  const normalBox = normal.ir.items.find((item) => item.type === "nodeBox");

  assert.deepEqual(scoped.diagnostics, []);
  assert.deepEqual(normal.diagnostics, []);
  // Local TeX measures this box at 44.61111pt before the ellipse's sqrt(2)
  // expansion, which yields a 2.218cm painted ellipse (plus stroke details).
  assert.ok(scopedBox.height > 2.21 && scopedBox.height < 2.23, `expected TeX minipage height for scoped text, got ${scopedBox.height}`);
  assert.ok(normalBox.height > scopedBox.height + 0.45, `expected normal text to need one extra wrapped line, got ${scopedBox.height} -> ${normalBox.height}`);
});

test("uses conservative English hyphenation for constrained TeX paragraphs", () => {
  const lines = wrapTeXTextLineByWidth(
    "(), Bool, Char, Ordering, Int, Integer, Float, Double",
    3,
    0.9
  );

  assert.deepEqual(lines, [
    "(), Bool, Char, Or-",
    "dering, Int, Integer,",
    "Float, Double"
  ]);
});

test("uses strict, balanced line breaking for centered TikZ text widths", () => {
  assert.deepEqual(
    wrapTeXTextLineByWidth("All except IO, (->), IOError", 3, 1, { lineBreakMode: "center" }),
    ["All except IO,", "(->), IOError"]
  );
  assert.deepEqual(
    wrapTeXTextLineByWidth("Int, Integer, Float, Double", 3, 1, { lineBreakMode: "center" }),
    ["Int, Integer,", "Float, Double"]
  );
  assert.deepEqual(
    wrapTeXTextLineByWidth("Int, Char, Bool, (), Ordering, tuples", 3, 1, { lineBreakMode: "center" }),
    ["Int, Char, Bool, (),", "Ordering, tuples"]
  );
});

test("does not hyphenate TeX commands, URLs, or acronyms while wrapping text", () => {
  const command = wrapTeXTextLineByWidth(String.raw`before \\textbf{Ordering} after words`, 2, 0.9);
  const url = wrapTeXTextLineByWidth("before https://example.com/Ordering after words", 2, 0.9);
  const acronym = wrapTeXTextLineByWidth("before ORDERING after words", 2, 0.9);

  assert.ok(command.every((line) => !line.includes("Or-")));
  assert.ok(url.every((line) => !line.includes("Or-")));
  assert.ok(acronym.every((line) => !line.includes("OR-")));
});

test("measures nicefrac as a compact script-sized slash fraction", () => {
  const options = { texTextMetrics: true, widthPadding: 0, minWidth: 0 };
  const nice = estimateFormulaBox(String.raw`\nicefrac{1}{10}`, options);
  const plain = estimateFormulaBox("1/10", options);
  const stacked = estimateFormulaBox(String.raw`\frac{1}{10}`, options);

  assert.ok(nice.width < plain.width);
  assert.ok(nice.height + nice.depth < stacked.height + stacked.depth);
  assert.ok(nice.depth >= plain.depth);

  const parsed = parseMathText(String.raw`$\nicefrac{1}{3}$`);
  assert.ok(parsed);
  assert.doesNotMatch(parsed.tex, /\\nicefrac/);
  assert.match(parsed.tex, /\\raisebox\{0\.2em\}/);
});

test("renders nicefrac with optical script glyphs and TeX mu kerns", () => {
  const result = tikzToSvg(String.raw`\begin{tikzpicture}
    \node {$\nicefrac{1}{2} \cdot x$};
  \end{tikzpicture}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  const { glyphs } = assertNativeText(result.svg, "1/2\u00b7x");
  const [one, slash, two] = glyphs;
  assert.match(one.family, /CMR7/);
  assert.equal(two.family, one.family);
  // CMR7 digit advance and CMMI10 slash advance, reduced by 2mu and 1mu.
  assert.ok(Math.abs(slash.x - one.x - (3.98613 - 20 / 18)) < 0.001);
  assert.ok(Math.abs(two.x - slash.x - (5 - 10 / 18)) < 0.001);

  const inline = tikzToSvg(String.raw`\begin{tikzpicture}\node[align=left] {$A~\nicefrac{6}{10}$\\$B~\nicefrac{2}{10}$};\end{tikzpicture}`, {
    mathRenderer: "svg-text"
  });
  const { glyphs: row } = assertNativeText(inline.svg, "A6/10B2/10");
  assert.ok(Math.abs(row[1].x - (7.5 + 10 / 3)) < 0.001);
});

test("nicefrac SVG fallback keeps its prefix, scoped units, nested scripts and suffix", () => {
  const render = tex => renderNiceFractionMathFallback({ x: 0, y: 0 },
    niceFractionMathFallback(normalizeBrowserMathMacros(tex)), 10, 100, "black");
  const text = render(String.raw`A~\nicefrac{1}{2} \cdot x`);
  assert.match(text, /class="tikz-nicefrac"/);
  assert.match(text, /tikz-nicefrac-prefix">A\u00a0<\/tspan>/);
  assert.match(text, /class="tikz-nicefrac-numerator"[^>]*font-family="TikZKitCMR7, TikZKitCMUSerif, serif"/);
  assert.match(text, /class="tikz-nicefrac-solidus"[^>]*dx="-/);
  assert.match(text, /class="tikz-nicefrac-denominator"[^>]*dx="-[^"]*"[^>]*font-family="TikZKitCMR7, TikZKitCMUSerif, serif"/);
  assert.match(text, /class="tikz-nicefrac-suffix"/);
  assert.match(text, />⋅<\/tspan><tspan dx="[^"]+"><\/tspan>x/);
  const speed = render(String.raw`d=\unit[12]{m},\quad v=\unitfrac[36]{km}{h}`);
  assert.match(speed, /tikz-math-upright[^>]*font-style="normal"[^>]*>m<\/tspan>/);
  assert.match(speed, /tikz-nicefrac-numerator[^>]*>km<\/tspan>/);
  assert.match(speed, /tikz-nicefrac-denominator[^>]*>h<\/tspan>/);
  const acceleration = render(String.raw`a=\unitfrac{m}{s^2}`);
  assert.match(acceleration, /tikz-nicefrac-denominator[^>]*><tspan>s<\/tspan><tspan[^>]*baseline-shift="super"[^>]*>2<\/tspan><\/tspan>/);
});

test("measures simple ASCII math with Computer Modern height and depth", () => {
  const options = { texTextMetrics: true, widthPadding: 0, minWidth: 0 };
  const x = estimateFormulaBox("x", options);
  const fx = estimateFormulaBox("f(x)", options);
  const ptPerCm = 28.45274;

  assert.ok(Math.abs(x.height * ptPerCm - 4.3056) < 0.01, `unexpected x height: ${x.height * ptPerCm}pt`);
  assert.ok(Math.abs(x.depth * ptPerCm) < 0.01, `unexpected x depth: ${x.depth * ptPerCm}pt`);
  assert.ok(Math.abs((fx.height + fx.depth) * ptPerCm - 10) < 0.01, `unexpected f(x) total height: ${(fx.height + fx.depth) * ptPerCm}pt`);
  assert.ok(fx.height + fx.depth > x.height + x.depth);
});

test("renders the force-distance and hidden-markov fixtures without package macro leaks", () => {
  const cases = [
    { name: "force-distance-diagram", expected: ["≔"] },
    { name: "force-distance-diagram-constant", expected: ["≔"] },
    { name: "hidden-markov-model-abc", expected: ["1/3", "9/10"] },
    { name: "hidden-markov-model-abc-2", expected: ["6/10", "8/10"] }
  ];

  for (const fixture of cases) {
    const source = readFileSync(
      new URL(`./fixtures/examples/latex-examples/${fixture.name}.tex`, import.meta.url),
      "utf8"
    );
    const result = tikzToSvg(source);
    assert.deepEqual(result.diagnostics, [], fixture.name);
    assert.doesNotMatch(result.svg, /coloneqq|\\nicefrac/, fixture.name);
    for (const expected of fixture.expected) {
      if (!expected.includes("/")) {
        assert.ok(result.svg.includes(expected), `${fixture.name}: expected ${expected}`);
        continue;
      }
      const group = assertNativeText(result.svg, expected);
      const index = group.text.indexOf(expected);
      const parts = group.glyphs.slice(index, index + expected.length);
      assert.ok(parts.every(g => g.size === (g.text === "/" ? 10 : 7)));
    }
  }
});
