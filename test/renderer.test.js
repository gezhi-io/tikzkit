import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { assertNativePlainText, assertNativeText, nativeMathGroups, nativeTextGroups } from "./helpers/native-math-svg.js";
import { layoutNativeMath } from "../src/tex/mathBox.js";
import { renderSvg, tikzToSvg, tikzToSvgAsync } from "../src/index.js";
import { wrapSvgTextLineWithSource } from "../src/renderers/svg/index.js";
import { wrapSvgTextTokensByWidth, svgTextWrapTokens } from "../src/renderers/svg/textLayout.js";
import { mathFallbackText, normalizeTikzText } from "../src/tikz/text.js";
import { applyNodeLineBreakSemantics, nodeLineBreaksEnabled } from "../src/tikz/commands/node.js";
import { estimateFormulaBox } from "../src/tikz/textMetrics.js";
import {
  createArrowTip,
  latexArrowGeometryFromLineWidth,
  lineWidthFromPt,
  stealthArrowLengthFromLineWidth,
  stealthMetaArrowGeometryFromLineWidth,
  stealthArrowShortenFromLength
} from "../src/tikz-metrics.js";

function formatted(value) {
  const rounded = Math.round((value + Number.EPSILON) * 1e6) / 1e6;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function richLineTexts(svg) {
  return [...svg.matchAll(/<div class="tikz-rich-line"[^>]*>(.*?)<\/div>/gs)].map((match) =>
    match[1]
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

test("normalizes TeX strut, escaped dollars, and cdots for timeline labels", () => {
  assert.equal(normalizeTikzText(String.raw`\strut$n-1$`).text, "$n-1$");
  assert.equal(mathFallbackText(String.raw`$\$ 1$`), "$1");
  assert.equal(mathFallbackText(String.raw`$\cdots$`), "…");
  assert.equal(mathFallbackText(String.raw`$\cdot 10^{-2}$`), "⋅10^-2");
});

test("renders cdot with the supported upright math glyph", () => {
  const result = tikzToSvg(String.raw`\begin{tikzpicture}\node at (0,0) {$\cdot 10^{-2}$};\end{tikzpicture}`, {
    mathRenderer: "svg-text"
  });

  // fontmath.ltx declares CMSY slot 01, encoded as U+00B7 in our
  // MacTeX subset. It is not an upright fallback-font U+22C5.
  const group = assertNativeText(result.svg, "\u00b710\u22122");
  assert.equal(group.glyphs[0].family, "TikZKitCMSY10");
  assert.equal(group.glyphs[0].size, 10);
  assert.deepEqual(group.glyphs.slice(1, 3).map(glyph => glyph.family), ["TikZKitCMR10", "TikZKitCMR10"]);
  assert.ok(group.glyphs.slice(3).every(glyph => glyph.size === 7 && glyph.y < group.glyphs[1].y));
});

test("renders a standalone cdot from the native Computer Modern symbol font", () => {
  const result = tikzToSvg(String.raw`\begin{tikzpicture}\node at (0,0) {$\cdot$};\end{tikzpicture}`, {
    mathRenderer: "svg-text"
  });

  const group = assertNativeText(result.svg, "\u00b7");
  assert.equal(group.glyphs.length, 1);
  assert.equal(group.glyphs[0].family, "TikZKitCMSY10");
  assert.equal(group.glyphs[0].size, 10);
  assert.equal(group.glyphs[0].style, "normal");
  assert.equal(group.glyphs[0].y, 0);
  assert.doesNotMatch(result.svg, /<foreignObject\b/);
  assert.doesNotMatch(result.svg, />⋅<\/tspan>/);
});

test("normalizes TeX spacing and nu in math fallback labels", () => {
  assert.equal(mathFallbackText(String.raw`\;\strut qq\nu\nu\;`), "qqνν");
  assert.equal(mathFallbackText(String.raw`\strut jj\nu\nu`), "jjνν");
});

test("keeps standard TeX phi variants and named operators in math fallback", () => {
  assert.equal(mathFallbackText(String.raw`\phi`), "ϕ");
  assert.equal(mathFallbackText(String.raw`\varphi`), "φ");
  assert.equal(mathFallbackText(String.raw`\tanh(x)`), "tanh (x)");
});

test("renders the standard math colon without leaking its command name", () => {
  assert.equal(mathFallbackText(String.raw`f\colon X\to Y`), "f: X→ Y");
});

test("renders logical operators inside overline accents in math fallback", () => {
  assert.equal(mathFallbackText(String.raw`a \overline{\lor} b`), "a ∨̄ b");
  assert.equal(mathFallbackText(String.raw`p \land q \vee r`), "p ∧ q ∨ r");
});

test("renders blackboard bold letters and digits in math fallback", () => {
  assert.equal(mathFallbackText(String.raw`I \in \mathbb{R}^{7 \times 7}`), "I ∈ ℝ^7 × 7");
  assert.equal(mathFallbackText(String.raw`\mathbb{CNPQZab01}`), "ℂℕℙℚℤ𝕒𝕓𝟘𝟙");
});

test("renders grouped superscripts on blackboard bold atoms in the SVG fallback", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$I \in \mathbb{r}^{7 \times 7}$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.match(svg, /<tspan>𝕣<\/tspan><tspan[^>]+baseline-shift="super"[^>]*>7 × 7<\/tspan>/);
  assert.doesNotMatch(svg, /\^7/);
});

test("normalizes nested denominator fractions in SVG text math fallback", () => {
  const text = mathFallbackText(String.raw`\displaystyle\frac{1}{1+\exp\{-(\theta_0+\theta_1 x)\}}`);

  assert.doesNotMatch(text, /frac/);
  assert.match(text, /^1\//);
  assert.match(text, /\/\(/);
  assert.match(text, /θ₀/);
  assert.match(text, /θ₁/);
});

test("strips displaystyle before alphabetic fraction numerators in SVG text math fallback", () => {
  const text = mathFallbackText(String.raw`\displaystyle\frac{n}{1+\exp\{-(\theta_0+\theta_1 x)\}}`);

  assert.doesNotMatch(text, /displaystyle/);
  assert.match(text, /^n\//);
  assert.match(text, /θ₀/);
});

test("preserves multiline dollar math before styled text cleanup", () => {
  const normalized = normalizeTikzText(String.raw`
    $\theta_r+\displaystyle\frac{\theta_s-\theta_r}{
      (1+(\alpha\exp\{x\})^n)^m}$\\
  `);

  assert.equal(normalized.lines.length, 1);
  assert.match(normalized.lines[0], /\\frac\{/);
  assert.doesNotMatch(normalized.lines[0], /\\frac\\theta/);
  assert.match(mathFallbackText(normalized.lines[0]), /θ_r\+\(θ_s-θ_r\)\//);
});

test("treats ordinary source newlines in text nodes as TeX paragraph spaces", () => {
  const normalized = normalizeTikzText(String.raw`
    When we assume that $\color{red}AB$ and $\color{blue}CD$ are
    parallel, i.\,e., $\color{red}AB \parallel \color{blue}CD$.
  `);

  assert.equal(normalized.lines.length, 1);
  assert.match(normalized.lines[0], /are parallel/);
});

test("normalizes fixed-width hboxes without exposing spacing commands", () => {
  const normalized = normalizeTikzText(String.raw`\hbox to 50pt{Jim\rule{10pt}{0pt}}`);

  assert.equal(normalized.text, "Jim");
  assert.ok(Math.abs(normalized.boxWidth - 50 / 28.45274) < 1e-9);
});

test("unwraps shortstack math and inline tikz node references", () => {
  const normalized = normalizeTikzText(String.raw`\shortstack[l]{$f(x)=\begin{array}{ll}\tikz[baseline=-.5ex]\node{\ref{one}}; & 1\\\tikz\node{\ref{two}}; & 0\end{array}$}`);

  assert.match(normalized.text, /^\$f\(x\)=/);
  assert.doesNotMatch(normalized.text, /shortstack|\\tikz|\\node|\\ref/);
  assert.equal((normalized.text.match(/\?\?/g) || []).length, 2);
});

test("normalizes TeX array spacing columns for the browser math renderer", () => {
  const source = String.raw`$\left\lbrace\begin{array}{@{}l@{}l@{}l@{}}??&1&x\in\mathbb Q\end{array}\right.$`;
  const normalized = normalizeTikzText(source);
  const svgTextNormalized = normalizeTikzText(source, { mathRenderer: "svg-text" });

  assert.match(normalized.text, /\\begin\{array\}\{lll\}/);
  assert.doesNotMatch(normalized.text, /@\{\}/);
  assert.match(svgTextNormalized.text, /\\begin\{array\}\{@\{\}l@\{\}l@\{\}l@\{\}\}/);
  const fallback = mathFallbackText(normalized.text);
  assert.doesNotMatch(fallback, /beginarray|lll|lbrace/);
  assert.match(fallback, /\?\? 1 x ∈ ℚ/);
});

test("normalizes TeX newline commands as explicit text line breaks", () => {
  const normalized = normalizeTikzText(String.raw`Zustand $x_k$,\newline{}Kosten /\newline{}Belohnung $r_k$`);

  assert.deepEqual(normalized.lines, ["Zustand $x_k$,", "Kosten /", "Belohnung $r_k$"]);
  assert.equal(normalized.text, String.raw`Zustand $x_k$,\\Kosten /\\Belohnung $r_k$`);
});

test("activates ordinary node line breaks only through TikZ text layout keys", () => {
  assert.equal(nodeLineBreaksEnabled({}), false);
  assert.equal(nodeLineBreaksEnabled({ align: "none", "text width": "3cm" }), false);
  assert.equal(nodeLineBreaksEnabled({ align: "center" }), true);
  assert.equal(nodeLineBreaksEnabled({ "text width": "3cm" }), true);
  assert.equal(nodeLineBreaksEnabled({ "node halign header": "header" }), true);

  assert.equal(applyNodeLineBreakSemantics(String.raw`1\\2\\[2pt]3`, {}), "123");
  assert.equal(applyNodeLineBreakSemantics(String.raw`1\\2\\3`, { align: "center" }), String.raw`1\\2\\3`);
  assert.equal(
    applyNodeLineBreakSemantics(String.raw`$\begin{matrix}1\\2\end{matrix}$`, {}),
    String.raw`$\begin{matrix}1\\2\end{matrix}$`
  );
  assert.equal(
    applyNodeLineBreakSemantics(String.raw`\begin{tabular}{c}1\\2\end{tabular}`, {}),
    String.raw`\begin{tabular}{c}1\\2\end{tabular}`
  );
});

test("keeps unaligned node text in one hbox while aligned and fixed-width nodes stay multiline", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node[draw] at (0,0) {1\\2\\3};
  \node[draw,align=center] at (2,0) {1\\2\\3};
  \node[draw,text width=1cm] at (4,0) {1\\2\\3};
\end{tikzpicture}`, { mathRenderer: "svg-text" });
  const textNodes = result.ir.items.filter((item) => item.type === "textNode");

  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(textNodes.map((item) => item.text), ["123", String.raw`1\\2\\3`, String.raw`1\\2\\3`]);
  assert.ok(textNodes[0].nodeLayoutHeight < textNodes[1].nodeLayoutHeight);
  assert.ok(textNodes[0].nodeLayoutHeight < textNodes[2].nodeLayoutHeight);
});

test("left-aligns wrapped text width nodes unless align=center is explicit", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node[text width=6cm] at (0,0) {When we assume that $\color{red}AB$ and $\color{blue}CD$ are
  parallel, i.\,e., $\color{red}AB \parallel \color{blue}CD$.};
\end{tikzpicture}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /text-anchor="start"/);
  assert.doesNotMatch(result.svg, /are<\/tspan><tspan[^>]*>parallel/);
});

test("keeps punctuation attached to wrapped inline math labels", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \draw (0,0) -- node[auto, align=left, text width=1.8cm] {Zustand $x_k$,\newline{}Kosten /\newline{}Belohnung $r_k$} (0,2);
\end{tikzpicture}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  const { glyphs } = assertNativePlainText(result.svg, "Zustand xk, Kosten / Belohnung rk");
  const [x, k, comma] = glyphs.slice(7, 10);
  assert.equal(k.size, 7);
  assert.ok(Math.abs(k.y - x.y - 1.5) < 0.001);
  assert.equal(comma.y, x.y);
  // Only the script's normal .5pt scriptspace may precede the comma.
  assert.ok(Math.abs(comma.x - x.x - layoutNativeMath("x_k").width) < 0.001);
});

test("wraps mixed text and inline math using TeX glyph widths", () => {
  const lines = wrapSvgTextLineWithSource(
    String.raw`total $32$ paths`,
    "total 32 paths",
    1.5,
    100,
    lineWidthFromPt(10)
  );

  assert.deepEqual(lines, [
    { line: "total 32", contentLine: String.raw`total $32$` },
    { line: "paths", contentLine: "paths" }
  ]);
});

test("normalizes TeX right-left harpoons in math fallback labels", () => {
  assert.equal(mathFallbackText(String.raw`\theta_s \rightleftharpoons S`), "θ_s ⇌ S");
});

test("normalizes standard uppercase Greek math commands", () => {
  assert.equal(mathFallbackText(String.raw`\Theta_B \Xi \Upsilon`), "Θ_B Ξ Υ");
});

test("normalizes matrix environments in SVG text math fallback labels", () => {
  const text = mathFallbackText(String.raw`A=\begin{pmatrix}2&1\\0&3\end{pmatrix}`);

  assert.equal(text, "A = (2 1; 0 3)");
  assert.doesNotMatch(text, /begin|pmatrix|end/);
});

test("renders nested fractions inside SVG text fraction parts without raw command leaks", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 0,
          y: 0,
          text: String.raw`$\theta_r+\displaystyle\frac{\theta_s-\theta_r}{\left(1+\exp\left\{\displaystyle\frac{-S(x-I)(1+1/m)^{m+1}}{\theta_s-\theta_r}\right\}/m\right)^m}$`,
          style: { fill: "black" }
        }
      ]
    },
    { mathRenderer: "svg-text" }
  );

  assert.doesNotMatch(svg, /displaystyle|frac-S|\\frac/);
  const group = nativeMathGroups(svg)[0];
  assert.ok(group);
  assert.ok(group.glyphs.some(g => g.text === "θ" && g.size === 10));
  assert.ok(group.glyphs.filter(g => ["s", "r"].includes(g.text)).every(g => g.size <= 7));
  assert.ok(group.rules >= 2);
});

test("normalizes TeX sim relation in SVG text math fallback", () => {
  assert.equal(mathFallbackText(String.raw`[Y|x]\sim Beta(\mu,\phi)`), "[Y|x] ∼ Beta(μ,ϕ)");
});

test("renders TeX spacing around inline math without leaking commands", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node at (0,0) {\;\strut$qq\nu\nu$\;};
\end{tikzpicture}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /qqνν/);
  assert.doesNotMatch(result.svg, /\\;/);
  assert.doesNotMatch(result.svg, /\\strut/);
});

test("renders escaped dollar math labels in TeX order", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node at (0,0) {$\$ 1$};
\end{tikzpicture}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  const group = assertNativeText(result.svg, "$1");
  assert.equal(group.text, "$1");
  assert.ok(group.glyphs.every(glyph => glyph.family === "TikZKitCMR10" && glyph.style === "normal"));
  assert.ok(group.glyphs[0].x < group.glyphs[1].x);
  assert.equal(group.glyphs[0].y, group.glyphs[1].y);
});

test("renders DeclareMathOperator names and scripts with native math glyphs", () => {
  const result = tikzToSvg(String.raw`
\documentclass{standalone}
\usepackage{mathtools}
\DeclareMathOperator{\Re}{Re}
\begin{document}
\begin{tikzpicture}
  \node at (0,0) {$\Re(p_0)$};
\end{tikzpicture}
\end{document}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  const group = assertNativeText(result.svg, "Re(p0)");
  assert.equal(group.text, "Re(p0)");
  assert.ok(group.glyphs.slice(0, 2).every(g => g.family === "TikZKitCMR10" && g.style === "normal"));
  const sub = group.glyphs.find(g => g.text === "0");
  assert.equal(sub.family, "TikZKitCMR7");
  assert.equal(sub.size, 7);
  assert.ok(Math.abs(sub.y - 1.49998) < .001, "native TeX subscript baseline");
  assert.doesNotMatch(result.svg, /operatorname/);
});

test("renders stable svg for paths, text nodes, circles, and markers", () => {
  const svg = renderSvg({
    items: [
      {
        type: "path",
        style: { stroke: "black", fill: "none", lineWidth: 1 },
        commands: [
          { type: "moveTo", x: 0, y: 0 },
          { type: "lineTo", x: 1, y: 1 }
        ]
      },
      {
        type: "path",
        shape: "circle",
        style: { stroke: "none", fill: "blue", lineWidth: 1 },
        cx: 1,
        cy: 0,
        r: 0.25,
        commands: []
      },
      { type: "textNode", x: 0.5, y: 0.5, text: "Hi", style: { fill: "black" } },
      { type: "marker", kind: "arrow", x: 0.5, y: 0.5, angle: 45, style: { stroke: "black", fill: "black" } }
    ],
    coordinates: {}
  });

  assert.match(svg, /viewBox="-10\.5 -110\.5 145\.5 145\.5"/);
  assert.match(svg, /<path d="M 0 0 L 100 -100"/);
  assert.match(svg, /<circle cx="100" cy="0" r="25"/);
  const label = assertNativePlainText(svg, "Hi");
  // MacTeX CMR10 hbox{Hi}: width=10.2778pt, height=6.8333pt, depth=0pt.
  assert.ok(Math.abs(label.x + 10.2778 * label.scale / 2 - 50) < .001);
  assert.ok(Math.abs(label.y - 6.8333 * label.scale / 2 + 50) < .001);
  assert.ok(label.glyphs.every(g => g.family === "TikZKitCMR10"));
  assert.match(svg, /M -6 -5 L 6 0 L -6 5 z/);
  assert.match(svg, /transform="translate\(50 -50\) rotate\(-45\)"/);
});

test("embeds the selected MacTeX CMR design font for literal SVG text", () => {
  const svg = renderSvg(
    { items: [{ type: "textNode", x: 0, y: 0, text: "A", style: { fill: "black" } }], coordinates: {} },
    { margin: 0, fontUrlPrefix: "../fonts/" }
  );

  assert.match(svg, /class="tikzkit-default-font-style"/);
  assert.match(svg, /font-family:TikZKitCMR10/);
  assert.doesNotMatch(svg, /font-family:TikZKitCMUSans/);
  assert.match(svg, /url\('\.\.\/fonts\/TikZKitCMR10-Regular\.woff'\)/);
  assertNativePlainText(svg, "A");
  assert.doesNotMatch(svg, /font-family="KaTeX_Main/);
});

test("includes shaped path command bounds when computing the SVG viewBox", () => {
  const svg = renderSvg({
    items: [
      {
        type: "path",
        shape: "ellipse",
        style: { stroke: "black", fill: "none", lineWidth: 1 },
        commands: [
          { type: "moveTo", x: -1, y: 0 },
          { type: "curveTo", x1: -1, y1: 1, x2: 3, y2: 1, x: 3, y: 0 }
        ]
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /viewBox="-110\.5 -110\.5 421 121"/);
});

test("uses the requested render unit when estimating text bounds", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "path",
          shape: "circle",
          cx: 0,
          cy: 0,
          r: 1,
          style: { stroke: "black", fill: "none", lineWidth: 1 },
          commands: []
        },
        { type: "textNode", x: 0, y: 1.3, text: String.raw`$\alpha$`, style: { fill: "black" } }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text", unit: 28.4527559, margin: 0 }
  );

  // compact-math-renderer-metrics.tex: alpha has height 4.30554pt and no depth.
  // Its centered box at 1.3cm determines the top; the circle owns the other edges.
  const unit = 28.4527559;
  const view = svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
  const expected = [-unit, -1.3 * unit - 4.30554 / 2, 2 * unit, 2.3 * unit + 4.30554 / 2];
  view.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) < 0.0001));
  const group = assertNativeText(svg, "\u03b1");
  assert.equal(group.scale, 1);
  assert.equal(group.glyphs[0].size, 10);
  assert.ok(Math.abs(group.x + 6.43404 / 2) < 0.0001);
  assert.ok(Math.abs(group.y - (-1.3 * unit + 4.30554 / 2)) < 0.0001);
});

test("renders TikZ green as xcolor pure green instead of CSS named green", () => {
  const svg = renderSvg({
    items: [
      {
        type: "path",
        style: { stroke: "green", fill: "green", lineWidth: 1 },
        commands: [
          { type: "moveTo", x: 0, y: 0 },
          { type: "lineTo", x: 1, y: 0 }
        ]
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /stroke="rgb\(0 255 0\)"/);
  assert.match(svg, /fill="rgb\(0 255 0\)"/);
});

test("renders TikZ purple as the xcolor basic purple instead of CSS purple", () => {
  const svg = renderSvg({
    items: [
      {
        type: "path",
        style: { stroke: "purple", fill: "purple", lineWidth: 1 },
        commands: [
          { type: "moveTo", x: 0, y: 0 },
          { type: "lineTo", x: 1, y: 0 }
        ]
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /stroke="rgb\(191 0 64\)"/);
  assert.match(svg, /fill="rgb\(191 0 64\)"/);
});

test("renders TikZ even odd fill rule for compound paths", () => {
  const { svg, diagnostics } = tikzToSvg(String.raw`
\begin{tikzpicture}
  \fill[even odd rule,red!30] circle (2) circle (1);
\end{tikzpicture}`);

  assert.deepEqual(diagnostics, []);
  assert.match(svg, /fill-rule="evenodd"/);
});

test("renders path ball shading as SVG radial gradients", () => {
  const svg = renderSvg({
    items: [
      {
        type: "path",
        shape: "circle",
        cx: 0,
        cy: 0,
        r: 1,
        style: { stroke: "black", fill: "yellow", lineWidth: 1, shading: "ball", ballColor: "yellow" },
        commands: []
      },
      {
        type: "path",
        shape: "ellipse",
        cx: 2,
        cy: 0,
        rx: 0.2,
        ry: 0.4,
        style: { stroke: "black", fill: "black", lineWidth: 1, shading: "ball", ballColor: "black" },
        commands: []
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /<radialGradient[^>]+id="tikzkit-[\da-f]{16}-tikz-ball-/);
  assert.match(svg, /<radialGradient[^>]+id="tikzkit-[\da-f]{16}-tikz-ball-[^"]+"[^>]+cx="50%"[^>]+cy="50%"[^>]+r="100%"[^>]+fx="30%"[^>]+fy="30%"/);
  assert.match(svg, /offset="0%" stop-color="rgb\(255 255 217\)"/);
  assert.match(svg, /offset="18%" stop-color="rgb\(255 255 64\)"/);
  assert.match(svg, /offset="36%" stop-color="rgb\(179 179 0\)"/);
  assert.match(svg, /offset="50%" stop-color="rgb\(128 128 0\)"/);
  assert.match(svg, /offset="100%" stop-color="black"/);
  assert.match(svg, /<circle[^>]+fill="url\(#tikzkit-[\da-f]{16}-tikz-ball-/);
  assert.match(svg, /<ellipse[^>]+fill="url\(#tikzkit-[\da-f]{16}-tikz-ball-/);
});

test("renders top and bottom color path shading as SVG linear gradients", () => {
  const direct = renderSvg({
    items: [
      {
        type: "path",
        style: { stroke: "black", fill: "blue", lineWidth: 1, shading: "axis", topColor: "white", bottomColor: "blue" },
        commands: [
          { type: "moveTo", x: 0, y: 0 },
          { type: "lineTo", x: 1, y: 0 },
          { type: "lineTo", x: 1, y: -1 },
          { type: "lineTo", x: 0, y: -1 },
          { type: "closePath" }
        ]
      }
    ],
    coordinates: {}
  });

  assert.match(direct, /<linearGradient[^>]+id="tikzkit-[\da-f]{16}-tikz-axis-/);
  assert.match(direct, /stop-color="white"/);
  assert.match(direct, /stop-color="blue"/);
  assert.match(direct, /fill="url\(#tikzkit-[\da-f]{16}-tikz-axis-/);

  const interpreted = tikzToSvg(String.raw`\begin{tikzpicture}
    \draw[draw=black,top color=white,bottom color=blue] (0,0) rectangle (1,1);
  \end{tikzpicture}`);
  assert.equal(interpreted.diagnostics.length, 0);
  assert.match(interpreted.svg, /<linearGradient[^>]+id="tikzkit-[\da-f]{16}-tikz-axis-/);
  assert.match(interpreted.svg, /fill="url\(#tikzkit-[\da-f]{16}-tikz-axis-/);
});

test("renders declared radial shading stops as SVG gradients", () => {
  const svg = renderSvg({
    items: [
      {
        type: "nodeBox",
        shape: "circle",
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        text: "",
        style: {
          stroke: "none",
          fill: "black",
          lineWidth: 1,
          shading: "radial",
          shadingName: "atomshade",
          radialStops: [
            { offset: 0, color: "black", opacity: 0 },
            { offset: 0.5, color: "black", opacity: 0.4 },
            { offset: 1, color: "black", opacity: 1 }
          ]
        }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /<radialGradient[^>]+id="tikzkit-[\da-f]{16}-tikz-radial-atomshade"/);
  assert.match(svg, /stop-opacity="0"/);
  assert.match(svg, /stop-opacity="0.4"/);
  assert.match(svg, /<ellipse[^>]+fill="url\(#tikzkit-[\da-f]{16}-tikz-radial-atomshade/);
});

test("renders axial path fading masks for filled paths", () => {
  const svg = renderSvg({
    items: [
      {
        type: "path",
        style: { stroke: "none", fill: "blue", lineWidth: 1, pathFading: "west" },
        commands: [
          { type: "moveTo", x: 0, y: 0 },
          { type: "lineTo", x: 2, y: 0 },
          { type: "lineTo", x: 2, y: -0.2 },
          { type: "lineTo", x: 0, y: -0.2 },
          { type: "closePath" }
        ]
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /<mask[^>]+id="tikzkit-[\da-f]{16}-tikz-fading-west-/);
  assert.match(svg, /<linearGradient[^>]+id="tikzkit-[\da-f]{16}-tikz-fading-gradient-west-/);
  assert.match(svg, /<stop offset="0%" stop-color="black"/);
  assert.match(svg, /<stop offset="75%" stop-color="white"/);
  assert.match(svg, /<path[^>]+mask="url\(#tikzkit-[\da-f]{16}-tikz-fading-west-/);
});

test("renders standalone decoration markers around their own origin after translation", () => {
  const svg = renderSvg({
    items: [
      {
        type: "marker",
        x: 1,
        y: 1,
        angle: 45,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /transform="translate\(100 -100\) rotate\(-45\)"/);
  assert.doesNotMatch(svg, /rotate\(-45 100 -100\)/);
});

test("renders default TikZ to arrow tip close to native PGF size", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \draw[->] (0,0) -- (1,0);
\end{tikzpicture}`);
  const arrowPath = result.svg.match(/class="tikz-arrow-tip tikz-arrow-to" d="M (-?[0-9.]+) (-?[0-9.]+)/);

  assert.ok(arrowPath, "expected inline to arrow path");
  const back = Math.abs(Number(arrowPath[1]));
  const halfWidth = Math.abs(Number(arrowPath[2]));
  // No arrows.meta: core to uses d=.28pt+.3*.4pt, not CM Rightarrow.
  assert.ok(Math.abs(back - lineWidthFromPt(1.2)) < 1e-5);
  assert.ok(Math.abs(halfWidth - lineWidthFromPt(1.6)) < 1e-5);
});

test("renders TikZ north east line patterns as SVG pattern fills", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node[circle,draw=red,pattern=north east lines,pattern color=red] at (0,0) {};
\end{tikzpicture}`);
  const box = result.ir.items.find((item) => item.type === "nodeBox");

  assert.equal(box.style.pattern, "north east lines");
  assert.equal(box.style.patternColor, "red");
  assert.match(result.svg, /<pattern[^>]+id="tikzkit-[\da-f]{16}-tikz-pattern-/);
  assert.match(result.svg, /viewBox="0 0 3 3" patternTransform="matrix\(/);
  assert.match(result.svg, /M 0 0 L 3\.1 3\.1[^"]*" fill="none" stroke="red" stroke-width="0\.4"/);
  assert.match(result.svg, /fill="url\(#tikzkit-[\da-f]{16}-tikz-pattern-/);
});

test("renders shapes.arrows nodes as SVG arrow polygons", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node[single arrow, draw, fill=blue!20, minimum height=1cm] at (0,0) {};
  \node[double arrow, draw, fill=gray!60, minimum height=2cm] at (3,0) {Go};
\end{tikzpicture}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /tikz-node-singleArrow/);
  assert.match(result.svg, /tikz-node-doubleArrow/);
  assert.doesNotMatch(result.svg, /<rect[^>]+tikz-node-singleArrow/);
});

test("normalizes nested rotated TikZ node snippets as boxed image content", () => {
  const graphic = normalizeTikzText(String.raw`
\begin{tikzpicture}
  \node[rectangle, draw, rotate=90, minimum height=0.5cm, minimum width=1.5cm] (out) {softmax};
\end{tikzpicture}`);

  assert.equal(graphic.kind, "image");
  assert.equal(graphic.plot, "boxed-text");
  assert.equal(graphic.label, "softmax");
  assert.equal(graphic.width, 0.5);
  assert.equal(graphic.height, 1.5);
  assert.equal(graphic.rotate, 90);
});

test("renders nested rotated TikZ node snippets as vertical boxed labels", () => {
  const svg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`\begin{tikzpicture}\node[rectangle, draw, rotate=90, minimum height=0.5cm, minimum width=1.5cm] (out) {softmax};\end{tikzpicture}`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /tikz-boxed-text/);
  assert.match(svg, /rotate\(-90 0 0\)/);
  assert.match(svg, />softmax</);
});

test("uses tight cubic Bezier extrema when bbox library mode is enabled", () => {
  const loose = renderSvg({
    items: [
      {
        type: "path",
        style: { stroke: "black", fill: "none", lineWidth: 1 },
        commands: [
          { type: "moveTo", x: 0, y: 0 },
          { type: "curveTo", x1: -1, y1: 1, x2: 1, y2: 2, x: 2, y: 0 }
        ]
      }
    ]
  });
  const tight = renderSvg({
    items: [
      {
        type: "path",
        tightBezierBounds: true,
        style: { stroke: "black", fill: "none", lineWidth: 1 },
        commands: [
          { type: "moveTo", x: 0, y: 0 },
          { type: "curveTo", x1: -1, y1: 1, x2: 1, y2: 2, x: 2, y: 0 }
        ]
      }
    ]
  });

  const looseViewBox = loose.match(/viewBox="([^"]+)"/)?.[1].split(/\s+/).map(Number);
  const tightViewBox = tight.match(/viewBox="([^"]+)"/)?.[1].split(/\s+/).map(Number);

  assert.ok(looseViewBox[3] > 200, `expected loose bounds to include control points, got ${looseViewBox}`);
  assert.ok(tightViewBox[3] < 150, `expected tight bounds to use curve extrema, got ${tightViewBox}`);
  assert.ok(tightViewBox[2] < looseViewBox[2], `expected tight width to shrink, got ${tightViewBox} vs ${looseViewBox}`);
});

test("supports PGF bbox library bezier bounding box option from TikZ source", () => {
  const source = String.raw`
\usepgflibrary{bbox}
\begin{tikzpicture}[bezier bounding box]
  \draw (0,0) .. controls (-1,1) and (1,2) .. (2,0);
\end{tikzpicture}`;

  const result = tikzToSvg(source);
  const path = result.ir.items.find((item) => item.type === "path");
  const viewBox = result.svg.match(/viewBox="([^"]+)"/)?.[1].split(/\s+/).map(Number);

  assert.deepEqual(result.diagnostics, []);
  assert.equal(path.tightBezierBounds, true);
  assert.ok(viewBox[3] < 150, `expected bbox library mode to tighten Bezier viewBox, got ${viewBox}`);
});

test("resolves current bounding box anchors after tight Bezier paths", () => {
  const source = String.raw`
\usepgflibrary{bbox}
\begin{tikzpicture}[bezier bounding box]
  \draw (0,0) .. controls (-1,1) and (1,2) .. (2,0);
  \draw (current bounding box.south west) rectangle (current bounding box.north east);
\end{tikzpicture}`;

  const result = tikzToSvg(source);
  const rectangle = result.ir.items.filter((item) => item.type === "path").at(-1);
  const ys = rectangle.commands.filter((command) => "y" in command).map((command) => command.y);

  assert.deepEqual(result.diagnostics, []);
  assert.ok(Math.max(...ys) < 1.3, `expected current bounding box to use tight Bezier max y, got ${ys}`);
  assert.ok(Math.min(...ys) === 0, `expected current bounding box lower edge at curve endpoint y, got ${ys}`);
});

test("resolves current bounding box anchors after rotated nodes", () => {
  const source = String.raw`
\begin{tikzpicture}
  \node[draw,minimum width=4cm,minimum height=1cm,inner sep=0pt,rotate=90] {};
  \draw (current bounding box.south west) rectangle (current bounding box.north east);
\end{tikzpicture}`;
  const result = tikzToSvg(source);
  const rectangle = result.ir.items.filter((item) => item.type === "path").at(-1);
  const xs = rectangle.commands.filter((command) => "x" in command).map((command) => command.x);
  const ys = rectangle.commands.filter((command) => "y" in command).map((command) => command.y);

  assert.deepEqual(result.diagnostics, []);
  assert.ok(Math.max(...xs) - Math.min(...xs) < 1.1, `expected rotated bbox width near 1cm, got ${xs}`);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 3.9, `expected rotated bbox height near 4cm, got ${ys}`);
});

test("renders TikZ arrow tips as inline paths and shortens stroked path endpoints", () => {
  const svg = renderSvg({
    items: [
      {
        type: "path",
        style: { stroke: "black", fill: "none", lineWidth: 1.4, markerEnd: { kind: "to" } },
        commands: [
          { type: "moveTo", x: 0, y: 0 },
          { type: "lineTo", x: 1, y: 0 }
        ]
      },
      {
        type: "path",
        style: { stroke: "blue", fill: "none", lineWidth: 2.8, markerStart: { kind: "stealth" } },
        commands: [
          { type: "moveTo", x: 0, y: 1 },
          { type: "lineTo", x: 1, y: 1 }
        ]
      },
      {
        type: "path",
        style: {
          stroke: "red",
          fill: "none",
          lineWidth: 4.2,
          markerEnd: { kind: "stealth", stroke: "orange", fill: "red", width: 28, length: 35 }
        },
        commands: [
          { type: "moveTo", x: 0, y: 2 },
          { type: "lineTo", x: 1, y: 2 }
        ]
      },
      {
        type: "path",
        style: { stroke: "black", fill: "none", lineWidth: 1.4, markerEnd: { kind: "latex", legacy: false } },
        commands: [
          { type: "moveTo", x: 0, y: 3 },
          { type: "lineTo", x: 1, y: 3 }
        ]
      }
    ],
    coordinates: {}
  });

  assert.doesNotMatch(svg, /<marker\b/);
  assert.doesNotMatch(svg, /marker-end=/);
  assert.match(svg, /class="tikz-arrowed-path"/);
  const coreEnd = 100 - lineWidthFromPt(.21) - .625 * 1.4;
  const stemEnd = Number(svg.match(/<path d="M 0 0 L ([\d.]+) 0"/)?.[1]);
  const tipEnd = Number(svg.match(/<path class="tikz-arrow-tip tikz-arrow-to"[^>]+transform="translate\(([\d.]+) 0\)/)?.[1]);
  assert.ok(Math.abs(stemEnd - coreEnd) < 1e-5);
  assert.ok(Math.abs(tipEnd - coreEnd) < 1e-5);
  assert.match(
    svg,
    new RegExp(`<path d="M ${formatted(stealthArrowShortenFromLength(stealthArrowLengthFromLineWidth(2.8))).replace(".", "\\.")} -100 L 100 -100"`)
  );
  assert.match(svg, /<path class="tikz-arrow-tip tikz-arrow-stealth"[^>]+transform="translate\(0 -100\) rotate\(180\)"/);
  assert.match(svg, /<path class="tikz-arrow-tip tikz-arrow-latex"/);
  assert.match(svg, /<path class="tikz-arrow-tip tikz-arrow-latex"[^>]+stroke="black"/);
  const latexStrokeWidth = Number(svg.match(/<path class="tikz-arrow-tip tikz-arrow-latex"[^>]+stroke-width="([\d.]+)"/)?.[1]);
  assert.ok(Math.abs(latexStrokeWidth - 1.4) < 0.001, `expected Latex arrow outline to inherit its stem width, got ${latexStrokeWidth}`);
  assert.match(svg, /stroke="orange"/);
  assert.match(svg, /fill="red"/);
});

test("uses the legacy no-hull rule for a core to arrow picture", () => {
  const svg = renderSvg({
    items: [
      {
        type: "path",
        style: { stroke: "black", fill: "none", lineWidth: lineWidthFromPt(0.8), markerEnd: createArrowTip("to") },
        commands: [
          { type: "moveTo", x: 0, y: 0 },
          { type: "lineTo", x: 2, y: 0 }
        ]
      }
    ],
    coordinates: {}
  }, { margin: 0 });
  const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1].split(/\s+/).map(Number);

  assert.ok(viewBox);
  // Native pgfcorearrows caches qstroke with picture tracking disabled.
  assert.ok(Math.abs(viewBox[3] - lineWidthFromPt(.8)) < 1e-5);
});

test("uses the arrows.meta Latex geometry for thick paths", () => {
  const lineWidth = lineWidthFromPt(0.8);
  const geometry = latexArrowGeometryFromLineWidth(lineWidth);

  assert.ok(Math.abs(geometry.length / lineWidthFromPt(1) - 4.55076) < 0.002, `expected a 4.55 TeX-pt visible Latex tip, got ${geometry.length / lineWidthFromPt(1)}pt`);
  assert.ok(Math.abs(geometry.halfWidth / lineWidthFromPt(1) - 1.77859) < 0.002, `expected a 1.78 TeX-pt Latex half-width, got ${geometry.halfWidth / lineWidthFromPt(1)}pt`);
  assert.equal(geometry.shorten, geometry.length);

  const svg = tikzToSvg(String.raw`\draw[thick,-Latex] (0,0) -- (2,0);`).svg;
  const tip = svg.match(/<path class="tikz-arrow-tip tikz-arrow-latex"[^>]+/u)?.[0] || "";
  assert.match(tip, /stroke-width="2\.811678"/);
  assertNativeLatexControls(tip);
});

test("applies Latex tip scale after deriving its PGF line-width geometry", () => {
  const svg = tikzToSvg(String.raw`\draw[thick,arrows={{Latex[scale=0.5]}-}] (0,0) -- (2,0);`).svg;
  const tip = svg.match(/<path class="tikz-arrow-tip tikz-arrow-latex"[^>]+/u)?.[0] || "";

  // MacTeX emits a 0.6575pt outline here: it is capped by one fifth of the
  // scaled 3.3pt arrow length, rather than blindly halving the 0.8pt path.
  assert.match(tip, /stroke-width="2\.319[0-9]+"/);
  assert.match(tip, /stroke-linecap="butt" stroke-linejoin="miter"/);
  assertNativeLatexControls(tip);
});

function assertNativeLatexControls(tip) {
  const values = tip.match(/\bd="M 0 0 C ([^"]+?) L /)?.[1].split(/\s+/).map(Number);
  assert.equal(values?.length, 6);
  const [x1, y1, x2, y2, x3, y3] = values;
  // pgflibraryarrows.meta.code.tex: Latex's exact Bezier control ratios.
  for (const [actual, expected] of [[x1 / x3, 1 - .877192], [y1 / y3, .077922],
    [x2 / x3, 1 - .337381], [y2 / y3, .519480]]) {
    assert.ok(Math.abs(actual - expected) < 1e-6);
  }
  assert.match(tip, /stroke-miterlimit="10"/);
}

test("places scaled arrows.meta Latex tips at their PGF-specific line ends", () => {
  const svg = tikzToSvg(String.raw`
    \draw[thick,arrows={{Latex[scale=.5]}-}] (0,0) -- (4,0);
    \draw[thick,-{Latex[scale=.5]}] (0,-.8) -- (4,-.8);`).svg;

  // PGF's Latex setup uses separate assembly points: its line ends at
  // arrow length - half outline width, while the visible arrow point lies one
  // inner-tip length nearer the raw path terminal. Both directions use them.
  assert.match(svg, /<path d="M 10\.438[0-9]+ 0 L 400 0"/);
  assert.match(svg, /transform="translate\(4\.782[0-9]+ 0\) rotate\(180\)"/);
  assert.match(svg, /<path d="M 0 80 L 389\.561[0-9]+ 80"/);
  assert.match(svg, /transform="translate\(395\.217[0-9]+ 80\) rotate\(0\)"/);
});

test("places an arrows.meta sequence using each tip separation", () => {
  const svg = tikzToSvg(String.raw`
\usetikzlibrary{arrows.meta}
\draw[line width=1pt,-{>[sep=1pt]>[sep=2pt]>}] (0,0) -- (3,0);`).svg;
  const tipXs = [...svg.matchAll(/class="tikz-arrow-tip tikz-arrow-to"[^>]+transform="translate\(([\d.]+) 0\)/gu)]
    .map((match) => Number(match[1]));

  assert.equal(tipXs.length, 3);
  assert.ok(Math.abs((tipXs[1] - tipXs[0]) - lineWidthFromPt(4.8)) < 0.01, `expected 3.8pt + 1pt, got ${tipXs}`);
  assert.ok(Math.abs((tipXs[2] - tipXs[1]) - lineWidthFromPt(5.8)) < 0.01, `expected 3.8pt + 2pt, got ${tipXs}`);
});

test("inverts an arrows.meta start sequence before applying separation", () => {
  const svg = tikzToSvg(String.raw`
\usetikzlibrary{arrows.meta}
\draw[line width=1pt,{>[sep=1pt]>[sep=2pt]}-] (0,0) -- (3,0);`).svg;
  const tipXs = [...svg.matchAll(/class="tikz-arrow-tip tikz-arrow-to"[^>]+transform="translate\(([\d.]+) 0\) rotate\(180\)"/gu)]
    .map((match) => Number(match[1]));

  assert.equal(tipXs.length, 2);
  // A literal > at the start points inward, unlike the <- shorthand.
  assert.ok(Math.abs(tipXs[1] - lineWidthFromPt(4.3)) < 0.01, `expected reversed native backend plus source-first sep, got ${tipXs}`);
  assert.ok(Math.abs((tipXs[0] - tipXs[1]) - lineWidthFromPt(5.8)) < 0.01, `expected reversed 3.8pt + 2pt spacing, got ${tipXs}`);
});

test("applies a final arrows.meta sep to the tip group and path shortening", () => {
  const svg = tikzToSvg(String.raw`
\usetikzlibrary{arrows.meta}
\draw[line width=1pt,-{>>[sep=2pt]}] (0,0) -- (3,0);`).svg;
  const pathEnd = Number(svg.match(/<path d="M 0 0 L ([\d.]+) 0"/u)?.[1]);
  const tipXs = [...svg.matchAll(/class="tikz-arrow-tip tikz-arrow-to"[^>]+transform="translate\(([\d.]+) 0\)/gu)]
    .map((match) => Number(match[1]));

  assert.equal(tipXs.length, 2);
  assert.ok(Math.abs(tipXs[1] - (300 - lineWidthFromPt(2.5))) < 0.01, `expected the visible front tip 2.5pt inside the terminal, got ${tipXs}`);
  assert.ok(Math.abs((tipXs[1] - tipXs[0]) - lineWidthFromPt(3.8)) < 0.01, `expected touching tips, got ${tipXs}`);
  assert.ok(Math.abs(pathEnd - (300 - lineWidthFromPt(3))) < 0.01, `expected sep plus PGF line-end shortening, got ${pathEnd}`);
});

test("applies arrows.meta length and width scaling independently", () => {
  const lineWidth = lineWidthFromPt(0.8);
  const normal = latexArrowGeometryFromLineWidth(lineWidth);
  const longer = latexArrowGeometryFromLineWidth(lineWidth, { lengthScale: 1.8 });
  const wider = latexArrowGeometryFromLineWidth(lineWidth, { widthScale: 1.8 });

  assert.ok(longer.length > normal.length * 1.75, `expected a longer arrow, got ${longer.length} from ${normal.length}`);
  // PGF keeps the logical width unchanged for scale length, but the stroked
  // outline's miter changes its visible bounds slightly. The inverse happens
  // for scale width, so check the dimensional intent rather than an invalid
  // pixel-identical outline assertion.
  assert.ok(longer.halfWidth < normal.halfWidth * 1.1, "scale length must not proportionally widen the default Latex tip");
  assert.ok(wider.length < normal.length * 1.2, "scale width must not proportionally lengthen the default Latex tip");
  assert.ok(wider.halfWidth > normal.halfWidth * 1.75, `expected a wider arrow, got ${wider.halfWidth} from ${normal.halfWidth}`);

  const svg = tikzToSvg(String.raw`\draw[thick,-{Latex[scale length=1.8]}] (0,0) -- (2,0);
\draw[thick,-{Latex[scale width=1.8]}] (0,-1) -- (2,-1);`).svg;
  const tips = [...svg.matchAll(/<path class="tikz-arrow-tip tikz-arrow-latex"[^>]*d="([^"]+)"/gu)].map((match) => match[1]);

  assert.equal(tips.length, 2);
  assert.notEqual(tips[0], tips[1], "independent scale keys must produce distinct visible tip geometry");
});

test("uses PGF Stealth miter geometry and outlines for independent scale keys", () => {
  const lineWidth = lineWidthFromPt(1.2);
  const normal = stealthMetaArrowGeometryFromLineWidth(lineWidth);
  const scaled = stealthMetaArrowGeometryFromLineWidth(lineWidth, { scale: 1.5 });
  const longNarrow = stealthMetaArrowGeometryFromLineWidth(lineWidth, { lengthScale: 1.8, widthScale: 0.65 });

  // The 1.2pt outline eats into a long, narrow apex. These are PGF's
  // inner length/half-width registers, replayed in circuitikz-supply-arrow.test.js.
  for (const [tip, lengthPt, halfWidthPt] of [
    [normal, 4.75354, 1.80228], [scaled, 8.95370, 3.37737], [longNarrow, 6.22186, .84758]
  ]) {
    assert.ok(Math.abs(tip.length / lineWidthFromPt(1) - lengthPt) < .001);
    assert.ok(Math.abs(tip.halfWidth / lineWidthFromPt(1) - halfWidthPt) < .001);
  }

  const svg = tikzToSvg(String.raw`\draw[very thick,-{Stealth[scale=1.5]}] (0,0) -- (4,0);`).svg;
  const tip = svg.match(/<path class="tikz-arrow-tip tikz-arrow-stealth"[^>]+/u)?.[0] || "";
  assert.match(tip, /stroke="black"/);
  assert.match(tip, /stroke-width="4\.217/);
  assert.match(tip, /stroke-linecap="butt" stroke-linejoin="miter"/);
  assert.match(tip, /L -[\d.]+ -[\d.]+ L -[\d.]+ 0/);
});

test("renders arrows.meta Stealth open, harpoon, swap, and reversed variants", () => {
  const svg = tikzToSvg(String.raw`\begin{tikzpicture}[ultra thick]
    \draw[blue,-{Stealth[open]}] (0,0) -- (2,0);
    \draw[red,-{Stealth[harpoon]}] (0,-1) -- (2,-1);
    \draw[green,-{Stealth[harpoon,swap]}] (0,-2) -- (2,-2);
    \draw[purple,-{Stealth[reversed]}] (0,-3) -- (2,-3);
  \end{tikzpicture}`).svg;
  const tips = [...svg.matchAll(/<path class="tikz-arrow-tip tikz-arrow-stealth"[^>]+/gu)].map((match) => match[0]);

  assert.equal(tips.length, 4);
  assert.match(tips[0], /fill="none" stroke="blue"/);
  assert.match(tips[1], /d="M 0 0 L -[\d.]+ -[\d.]+ L -[\d.]+ 0 Z"/);
  assert.match(tips[2], /d="M 0 0 L -[\d.]+ [\d.]+ L -[\d.]+ 0 Z"/);
  assert.match(tips[3], /d="M 0 0 L [\d.]+ -[\d.]+ L [\d.]+ 0 L [\d.]+ [\d.]+ Z"/);
});

test("keeps classic latex distinct from arrows.meta Latex", () => {
  const classic = tikzToSvg(String.raw`\draw[very thick,-{latex[scale=3]}] (0,0) -- (2,0);`).svg;
  const meta = tikzToSvg(String.raw`\draw[very thick,-{Latex[scale=3]}] (0,0) -- (2,0);`).svg;
  const classicTip = classic.match(/<path class="tikz-arrow-tip tikz-arrow-latex"[^>]+/u)?.[0] || "";
  const metaTip = meta.match(/<path class="tikz-arrow-tip tikz-arrow-latex"[^>]+/u)?.[0] || "";

  // The core arrow is defined by d=.28pt+.3*linewidth and does not honor the
  // arrows.meta scale key. The meta spelling remains scaled and outlined.
  assert.match(classicTip, /d="M 0 0 C -5\.998[0-9]+ -1\.124[0-9]+ -15\.745[0-9]+ -4\.498[0-9]+ -22\.493[0-9]+ -8\.435[0-9]+/);
  assert.match(classicTip, /stroke="none"/);
  assert.match(metaTip, /stroke-width="4\.217[0-9]+"/);
  assert.doesNotMatch(metaTip, /stroke="none"/);
});

test("scales default to arrow tips from IR with the current line width", () => {
  const lineWidth = lineWidthFromPt(1.2);
  const svg = renderSvg({
    items: [
      {
        type: "path",
        style: { stroke: "black", fill: "none", lineWidth, markerEnd: createArrowTip("to") },
        commands: [
          { type: "moveTo", x: 0, y: 0 },
          { type: "lineTo", x: 3, y: 0 }
        ]
      }
    ],
    coordinates: {}
  });
  const tipPath = svg.match(/<path class="tikz-arrow-tip tikz-arrow-to"[^>]+d="([^"]+)"/)?.[1];
  assert.ok(tipPath, "expected inline to arrow path");
  const start = tipPath.match(/^M (-?[\d.]+) (-?[\d.]+)/);
  assert.ok(start, `expected movable to arrow path, got ${tipPath}`);

  assert.ok(Math.abs(Number(start[1]) + lineWidthFromPt(1.92)) < 1e-5);
  assert.ok(Math.abs(Number(start[2]) + lineWidthFromPt(2.56)) < 1e-5);
});

test("uses TikZ butt caps on dashed arrow stems while keeping arrow tips rounded", () => {
  const svg = renderSvg({
    items: [
      {
        type: "path",
        style: {
          stroke: "black",
          fill: "none",
          lineWidth: lineWidthFromPt(1.2),
          dashArray: [lineWidthFromPt(1.2), lineWidthFromPt(2)],
          markerEnd: createArrowTip("to")
        },
        commands: [
          { type: "moveTo", x: 0, y: 0 },
          { type: "lineTo", x: 3, y: 0 }
        ]
      }
    ],
    coordinates: {}
  });
  const stemPath = svg.match(/<g class="tikz-arrowed-path">(<path[^>]+>)/)?.[1];
  const tipPath = svg.match(/(<path class="tikz-arrow-tip tikz-arrow-to"[^>]+>)/)?.[1];

  assert.ok(stemPath, "expected arrow stem path");
  assert.ok(tipPath, "expected arrow tip path");
  assert.match(stemPath, /stroke-linecap="butt"/);
  assert.match(stemPath, /stroke-linejoin="miter"/);
  assert.match(tipPath, /stroke-linecap="round"/);
  assert.match(tipPath, /stroke-linejoin="round"/);
});

test("renders arrows.meta named tip families without falling back to legacy tips", () => {
  const result = tikzToSvg(String.raw`
\usetikzlibrary{arrows.meta}
\begin{tikzpicture}
  \draw[-{Straight Barb}] (0,0) -- (1,0);
  \draw[-{Arc Barb}] (0,-0.3) -- (1,-0.3);
  \draw[-{Tee Barb}] (0,-0.6) -- (1,-0.6);
  \draw[-{Kite}] (0,-0.9) -- (1,-0.9);
  \draw[-{Square}] (0,-1.2) -- (1,-1.2);
  \draw[-{Rays}] (0,-1.5) -- (1,-1.5);
\end{tikzpicture}`);

  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /class="tikz-arrow-tip tikz-arrow-straight-barb"/);
  assert.match(result.svg, /class="tikz-arrow-tip tikz-arrow-arc-barb"/);
  assert.match(result.svg, /class="tikz-arrow-tip tikz-arrow-tee-barb"/);
  assert.match(result.svg, /class="tikz-arrow-tip tikz-arrow-kite"/);
  assert.match(result.svg, /class="tikz-arrow-tip tikz-arrow-square"/);
  assert.match(result.svg, /class="tikz-arrow-tip tikz-arrow-rays"/);
  assert.doesNotMatch(result.svg, /tikz-arrow-tip tikz-arrow-bar"[^>]+translate\(100 0\)/);
  assert.match(result.svg, /tikz-arrow-straight-barb"[^>]+fill="none"[^>]+stroke="black"/);
  assert.match(result.svg, /tikz-arrow-rays"[^>]+fill="none"[^>]+stroke="black"/);
  assert.match(result.svg, /tikz-arrow-kite"[^>]+fill="black"[^>]+stroke="none"/);
  assert.match(result.svg, /tikz-arrow-square"[^>]+fill="black"[^>]+stroke="none"/);
});

test("uses PGF butt caps for dashed, dotted, and double dashed paths", () => {
  const dashed = tikzToSvg(String.raw`
\begin{tikzpicture}
  \draw[double, dashed, ultra thick, gray] (0,0) -- (2,0);
\end{tikzpicture}`);
  const dotted = tikzToSvg(String.raw`
\begin{tikzpicture}
  \draw[dotted, thick] (0,0) -- (2,0);
\end{tikzpicture}`);

  assert.match(dashed.svg, /class="tikz-compact-dashed-double"[^>]+stroke-linecap="butt"/);
  assert.match(dashed.svg, /stroke-width="5\.623356/);
  assert.doesNotMatch(dashed.svg, /class="tikz-double-outer"/);
  assert.match(dotted.svg, /stroke-linecap="butt"/);
});

test("renders inline sum limits with stacked upper and lower labels", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node at (0,0) {$\sigma\left(w_0 + \sum\limits_{i=1}^{n}{w_ix_i}\right)$};
\end{tikzpicture}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /class="tikz-sum-limits-inline"/);
  assert.match(result.svg, />∑</);
  assert.match(result.svg, />n</);
  assert.match(result.svg, />i=1</);
  assert.doesNotMatch(result.svg, />i = 1</);
});

test("renders sum limits inside mixed inline SVG text without compressed scripts", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node at (0,0) {$\sum_{i=1}^{10} x_i$, where $x_i \sim U(-1,1)$};
\end{tikzpicture}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /class="tikz-sum-sidescripts-content"/);
  assert.match(result.svg, />∑</);
  assert.match(result.svg, />10</);
  assert.match(result.svg, />i=1</);
  assert.doesNotMatch(result.svg, />i = 1</);
  assert.doesNotMatch(result.svg, /<tspan>∑<\/tspan><tspan[^>]+baseline-shift="super">10/);
  assert.match(result.svg, /<tspan font-style="italic"><tspan class="tikz-sum-sidescripts-content"/);
  assert.match(result.svg, /font-style="normal">∼<\/tspan><tspan dx="/);
  const upperDx = result.svg.match(/class="tikz-sum-sidescripts-content"[^>]*>∑<\/tspan><tspan[^>]*dx="([^"]+)"/);
  assert.ok(upperDx, "expected inline sum upper side-script tspan");
  assert.ok(Number(upperDx[1]) > 0, `expected upper script to sit to the right of the sum glyph, got dx=${upperDx[1]}`);
  const lowerDy = result.svg.match(/>10<\/tspan><\/tspan><tspan[^>]*dy="([^"]+)"><tspan>i=1/);
  assert.ok(lowerDy, "expected inline sum lower side-script tspan");
  assert.ok(Number(lowerDy[1]) > 20, `expected lower script to sit below the upper script without overlap, got dy=${lowerDy[1]}`);
  const limitFont = result.svg.match(/>∑<\/tspan><tspan font-size="([^"]+)"/);
  assert.ok(limitFont, "expected explicit sum-limit font size");
  assert.ok(Number(limitFont[1]) > 19, `expected sum-limit scripts to remain readable in legend text, got ${limitFont[1]}`);
});

test("uses PGF butt caps and miter joins for solid paths unless line cap is explicit", () => {
  const defaultPath = tikzToSvg(String.raw`
\begin{tikzpicture}
  \draw (0,0) -- (1,0);
\end{tikzpicture}`);
  const roundPath = tikzToSvg(String.raw`
\begin{tikzpicture}
  \draw[line cap=round,line join=round] (0,0) -- (1,0);
\end{tikzpicture}`);

  assert.match(defaultPath.svg, /stroke-linecap="butt"/);
  assert.match(defaultPath.svg, /stroke-linejoin="miter"/);
  assert.match(roundPath.svg, /stroke-linecap="round"/);
  assert.match(roundPath.svg, /stroke-linejoin="round"/);
});

test("shortens curved arrow stems along the terminal tangent", () => {
  const svg = renderSvg({
    items: [
      {
        type: "path",
        style: { stroke: "black", fill: "none", lineWidth: lineWidthFromPt(0.4), markerEnd: createArrowTip("latex") },
        commands: [
          { type: "moveTo", x: 0, y: 0 },
          { type: "curveTo", x1: 0.783, y1: 0, x2: 1.217, y2: 0, x: 2, y: 0 }
        ]
      }
    ],
    coordinates: {}
  });
  const stem = svg.match(/<g class="tikz-arrowed-path">(<path[^>]+>)/)?.[1] || "";
  const endX = Number(stem.match(/ C [^"]+ ([\d.]+) 0"/)?.[1]);

  assert.ok(Number.isFinite(endX), `expected shortened cubic stem, got ${stem}`);
  assert.ok(endX < 200, `expected curved stem to stop behind arrow tip, got ${endX}`);
  assert.ok(endX > 180, `expected curved stem to remain near target, got ${endX}`);
  assert.match(svg, /transform="translate\(200 0\) rotate\(0\)"/);
});

test("leaves the page background transparent by default like TikZ and tikztosvg", () => {
  const ir = {
    items: [
      {
        type: "path",
        style: { stroke: "black", fill: "none", lineWidth: 1 },
        commands: [
          { type: "moveTo", x: 0, y: 0 },
          { type: "lineTo", x: 1, y: 0 }
        ]
      }
    ],
    coordinates: {}
  };

  assert.doesNotMatch(renderSvg(ir), /class="tikz-background"/);
  assert.match(renderSvg(ir, { background: "white" }), /class="tikz-background"[^>]+fill="white"/);
  assert.doesNotMatch(renderSvg(ir, { background: "none" }), /class="tikz-background"/);
});

test("namespaces the root TikZ SVG for web CSS isolation", () => {
  const svg = renderSvg({
    items: [
      {
        type: "path",
        style: { stroke: "black", fill: "none", lineWidth: 1 },
        commands: [
          { type: "moveTo", x: 0, y: 0 },
          { type: "lineTo", x: 1, y: 0 }
        ]
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /^<svg\b[^>]*class="tikz-render-svg"/);
});

test("retains KaTeX foreignObject for math outside the native CM subset", () => {
  assert.equal(layoutNativeMath(String.raw`\sqrt{\widehat{x}^2 + y^2}`), null);
  const svg = renderSvg({
    items: [{ type: "textNode", x: 0, y: 0, text: "$\\sqrt{\\widehat{x}^2 + y^2}$", style: { fill: "blue" } }],
    coordinates: {}
  });

  assert.match(svg, /<foreignObject /);
  assert.match(svg, /class="tikz-math/);
  assert.match(svg, /class="tikzkit-math-scope/);
  assert.match(svg, /\.tikzkit-math-scope \.tikzkit-math-root/);
  assert.match(svg, /tikzkit-math-msupsub/);
  assert.match(svg, /font-family:TikZKitMath_Main/);
  assert.match(svg, /data:font\/woff;base64,/);
  assert.doesNotMatch(svg, /\/node_modules\/katex\/dist\/fonts\//);
  assert.doesNotMatch(svg, /tikzkit-math-katex-version|katexEqnNo/);
  assert.doesNotMatch(svg, /class="[^"]*\bkatex\b/);
  assert.doesNotMatch(svg, /\.katex\b/);
  assert.match(svg, /<foreignObject [^>]*requiredExtensions="http:\/\/www\.w3\.org\/1999\/xhtml"/);
  assert.doesNotMatch(svg, /<text[^>]*>\$x\^2 \+ y\^2\$<\/text>/);
});

test("keeps the default CMU font style first in defs when math scope styles are emitted", () => {
  const svg = renderSvg({
    items: [{ type: "textNode", x: 0, y: 0, text: "$\\sqrt{\\widehat{x}^2 + y^2}$", style: { fill: "blue" } }],
    coordinates: {}
  });

  const defaultFontStyleIndex = svg.indexOf('class="tikzkit-default-font-style"');
  const scopedMathStyleIndex = svg.indexOf('class="tikzkit-math-style"');

  assert.notEqual(defaultFontStyleIndex, -1);
  assert.notEqual(scopedMathStyleIndex, -1);
  assert.ok(
    defaultFontStyleIndex < scopedMathStyleIndex,
    `expected default CMU font style to precede scoped math style, got ${defaultFontStyleIndex} >= ${scopedMathStyleIndex}`
  );
});

test("keeps KaTeX switch fallback visible for non-HTML SVG converters", () => {
  const svg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`$\widehat{A}=\begin{pmatrix}2&1\\0&3\end{pmatrix}$`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });
  const foreignObject = svg.match(/<foreignObject[^>]+>/)?.[0] || "";
  const switchFallback = svg.match(/<\/foreignObject>([\s\S]*?)<\/switch>/)?.[1] || "";
  const fallbackFontSize = switchFallback.match(/font-size="([^"]+)"/);

  assert.match(foreignObject, /requiredExtensions="http:\/\/www\.w3\.org\/1999\/xhtml"/);
  assert.match(switchFallback, /class="tikz-math-matrix-inline"/);
  assert.ok(fallbackFontSize, "expected a structured SVG fallback after the KaTeX foreignObject");
  assert.ok(Number(fallbackFontSize[1]) > 30 && Number(fallbackFontSize[1]) < 40, `expected native-sized matrix fallback font, got ${fallbackFontSize[1]}`);
  assert.match(svg, /class="tikz-math-matrix-inline"/);
  assert.doesNotMatch(svg, />A = \(2 1; 0 3\)<\/text>/);
});

test("sizes scoped KaTeX foreignObject boxes without clipping scriptsize formulas", () => {
  assert.equal(layoutNativeMath(String.raw`2\widehat{x}+3y\le10`, { fontSizePt: 7 }), null);
  const svg = renderSvg({
    items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$2\widehat{x}+3y\le10$`, style: { fill: "black", fontScale: 0.7 } }],
    coordinates: {}
  });
  const box = svg.match(/<foreignObject [^>]*width="([^"]+)" height="([^"]+)"[\s\S]*?style="([^"]+)"/);

  assert.ok(box);
  const width = Number(box[1]);
  const height = Number(box[2]);
  const style = box[3];
  const hostFontSize = Number(style.match(/font-size:([^;]+)px/)?.[1]);
  assert.ok(width >= 140, `expected foreignObject width to leave nowrap room for scoped KaTeX, got ${width}`);
  assert.ok(height >= hostFontSize * 1.21 * 1.28, `expected foreignObject height to cover scoped KaTeX line box, got ${height}`);
  assert.ok(hostFontSize < 22, `expected host font-size to compensate KaTeX 1.21em root, got ${hostFontSize}`);
  assert.match(style, /white-space:nowrap/);
});

test("sizes supported scriptsize formulas from native CM glyph boxes without clipping", () => {
  const svg = renderSvg({
    items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$2x+3y\le10$`, style: { fill: "black", fontScale: 0.7 } }],
    coordinates: {}
  }, { margin: 0 });
  const group = assertNativeText(svg, "2x+3y\u226410");
  assert.equal(group.text, "2x+3y\u226410");
  assert.ok(group.glyphs.every(glyph => glyph.size === 7));
  assert.deepEqual(group.glyphs.map(glyph => glyph.family), [
    "TikZKitCMR7", "TikZKitCMMI7", "TikZKitCMR7", "TikZKitCMR7",
    "TikZKitCMMI7", "TikZKitCMSY7", "TikZKitCMR7", "TikZKitCMR7"
  ]);
  // Independent scriptsize box in compact-math-renderer-metrics.tex, in TeX pt.
  const [left, top, width, height] = svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
  assert.ok(Math.abs(width / group.scale - 45.36935) < 0.001);
  assert.ok(Math.abs(height / group.scale - (4.79828 + 1.36110)) < 0.001);
  assert.ok(Math.abs(group.x - left) < 0.001);
  assert.ok(Math.abs((group.y - top) / group.scale - 4.79828) < 0.001);
  assert.doesNotMatch(svg, /<foreignObject\b/);
});

test("includes KaTeX rich text foreignObject in SVG bounds", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 0,
          y: 0,
          text: String.raw`$\sum_{i=1}^{10} x_i$, where $x_i \sim U(-1,1)$`,
          style: { fill: "black" }
        }
      ],
      coordinates: {}
    },
    { margin: 0 }
  );
  const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1].split(/\s+/).map(Number);
  const foreignObject = svg.match(/<foreignObject[^>]+>/)?.[0] || "";
  const foreignX = Number(foreignObject.match(/\bx="([^"]+)"/)?.[1]);
  const foreignWidth = Number(foreignObject.match(/\bwidth="([^"]+)"/)?.[1]);

  assert.ok(viewBox, "expected SVG viewBox");
  assert.ok(Number.isFinite(foreignX) && Number.isFinite(foreignWidth), "expected rich-text foreignObject dimensions");
  assert.ok(
    viewBox[0] + viewBox[2] >= foreignX + foreignWidth,
    `expected viewBox right edge ${viewBox[0] + viewBox[2]} to include foreignObject right edge ${foreignX + foreignWidth}`
  );
});

test("renders contour-wrapped math labels as plain math content", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node at (0,0) {\contour{white}{$a+\sqrt{b/A}$}};
\end{tikzpicture}`);

  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /data-math-layout="cm-tex-box"/);
  assert.doesNotMatch(result.svg, /class="[^"]*\bkatex\b/);
  assert.doesNotMatch(result.svg, /contour/);
});

test("keeps contour outlines on SVG text math fallbacks", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 0,
          y: 0,
          text: String.raw`\contour{white}{$a+\sqrt{b/A}$}`,
          style: { fill: "rgb(166 0 0)" }
        }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.match(svg, /stroke="white"/);
  const contourWidth = Number(svg.match(/<text[^>]*stroke-width="([^"]+)"/)?.[1]);
  assert.ok(Math.abs(contourWidth * nativeMathGroups(svg)[0].scale - 1.4) < 0.00001);
  assert.match(svg, /paint-order="stroke fill"/);
  const group = assertNativeText(svg, "b/A");
  assert.ok(group.glyphs.some(g => g.family === "TikZKitCMEX10" && g.text === "\ue070"));
  assert.doesNotMatch(svg, /contour/);
});

test("keeps square root symbols readable in SVG math text fallback", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$a-\sqrt{b/A}$`, style: { fill: "red" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "b/A");
  assert.ok(group.glyphs.some(g => g.family === "TikZKitCMEX10" && g.text === "\ue070"));
  assert.equal(group.rules, 1);
  assert.doesNotMatch(svg, /sqrtb\/A/);
});

test("keeps vector exponents inside native radicals and their SVG fallback", () => {
  const render = font => renderSvg(
    {
      items: [{ type: "textNode", font, x: 0, y: 0, text: String.raw`$-\sqrt{\vec{p}^2}$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const radical = assertNativeText(render(), "\ue07ep2");
  assert.equal(radical.rules, 1);
  assert.ok(radical.glyphs.some(g => g.text === "2" && g.size === 7 && g.y < 0));

  // An unsupported optical size keeps the original serif text fallback.
  const svg = render({ sizePt: 11 });
  assert.match(svg, /√\(p⃗\^2\)/);
  assert.doesNotMatch(svg, /sqrt|\\vec/);
});

test("normalizes common TeX text macros before SVG text rendering", () => {
  const svg = renderSvg({
    items: [
      { type: "textNode", x: 0, y: 0, text: String.raw`\scalebox{.5}{$\times 1$}`, style: { fill: "blue" } },
      { type: "textNode", x: 1, y: 0, text: String.raw`\textcolor{red}{A}\\\emph{B}`, style: { fill: "black" } },
      { type: "textNode", x: 2, y: 0, text: String.raw`\includegraphics[width=2cm]{router.pdf}`, style: { fill: "black" } }
    ],
    coordinates: {}
  });

  const group = assertNativeText(svg, "\u00d71");
  assert.equal(group.text, "\u00d71");
  assert.ok(group.glyphs.every(glyph => glyph.style === "normal" && glyph.fill === "blue"));
  assert.doesNotMatch(svg, /class="[^"]*\bkatex\b/);
  assert.match(svg, /tikz-image-placeholder/);
  assert.match(svg, />router</);
  assert.doesNotMatch(svg, /\\scalebox|\\textcolor|\\includegraphics/);
});

test("renders Packt network device includegraphics with native-like inline icons", () => {
  const router = normalizeTikzText(String.raw`\includegraphics[width=2cm]{router.pdf}`);
  const switchGraphic = normalizeTikzText(String.raw`\includegraphics[width=2cm]{switch.pdf}`);
  const svg = renderSvg({
    items: [
      { type: "textNode", x: 0, y: 0, text: String.raw`\includegraphics[width=2cm]{router.pdf}`, style: { fill: "black" } },
      { type: "textNode", x: 3, y: 0, text: String.raw`\includegraphics[width=2cm]{switch.pdf}`, style: { fill: "black" } }
    ],
    coordinates: {}
  });

  assert.equal(router.kind, "image");
  assert.equal(router.plot, "network-device");
  assert.equal(router.device, "router");
  assert.equal(switchGraphic.kind, "image");
  assert.equal(switchGraphic.plot, "network-device");
  assert.equal(switchGraphic.device, "switch");
  assert.match(svg, /tikz-network-device-router/);
  assert.match(svg, /tikz-network-device-switch/);
  assert.match(svg, /stroke="rgb\(0 0 179\)"/);
  assert.match(svg, /stroke="rgb\(0 128 0\)"/);
  assert.doesNotMatch(svg, /tikz-image-placeholder"><rect/);
});

test("renders text-mode dots as compact TeX ellipsis glyphs", () => {
  const svg = renderSvg({
    items: [{ type: "textNode", x: 0, y: 0, text: String.raw`\tt \dots`, style: { fill: "black" } }],
    coordinates: {}
  });

  assert.match(svg, />…</);
  assert.doesNotMatch(svg, />\.\.\.</);
  assert.doesNotMatch(svg, /\\dots/);
});

test("normalizes TeX parbox text nodes into their inner multiline content", () => {
  const normalized = normalizeTikzText(String.raw`\parbox{2cm}{\centering Bias \\ $b$}`);
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 0,
          y: 0,
          text: String.raw`{\parbox{2cm}{\centering Activate \\ function}}`,
          style: { fill: "black" }
        }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.deepEqual(normalized.lines, ["Bias", "$b$"]);
  assert.match(svg, />Activate</);
  assert.match(svg, />function</);
  assert.doesNotMatch(svg, /parbox|centering/);
});

test("strips displaystyle macros from SVG text math fallback labels", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 0,
          y: 0,
          text: String.raw`$\displaystyle\Sigma$`,
          style: { fill: "black" }
        }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.match(svg, />Σ</);
  assert.doesNotMatch(svg, /displaystyle/);
});

test("keeps TeX phantom text invisible while preserving node box metrics", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node[rectangle,draw,inner sep=0pt] (ghost) {\phantom{\sffamily\Large node n}};
  \node[rectangle,draw,inner sep=0pt] (visible) at (4,0) {\sffamily\Large node n};
\end{tikzpicture}`);

  assert.deepEqual(result.diagnostics, []);
  const boxes = Object.fromEntries(result.ir.items.filter((item) => item.type === "nodeBox").map((item) => [item.id, item]));
  assert.ok(Math.abs(boxes.ghost.width - boxes.visible.width) < 0.05, `expected phantom width to match content, got ${boxes.ghost.width} vs ${boxes.visible.width}`);
  assert.doesNotMatch(result.svg, /phantom|sffamily|Large/);
  const groups = nativeTextGroups(result.svg);
  assert.equal(groups.length, 1, "the phantom has dimensions but paints no glyphs");
  assert.equal(groups[0].text, "noden");
  assert.ok(groups[0].glyphs.every(g => g.family === "TikZKitCMSS12" && g.size === 14.4));
});

test("preserves TeX hspace as visible SVG text spacing", () => {
  const svg = renderSvg({
    items: [{ type: "textNode", x: 0, y: 0, text: String.raw`\Huge diamond\hspace{2.6cm}node`, style: { fill: "black" } }],
    coordinates: {}
  });

  assert.match(svg, /xml:space="preserve"/);
  assert.match(svg, /diamond<tspan dx="260">node<\/tspan>/);
  assert.doesNotMatch(svg, /diamond(?: |\u00a0){6,}node/);
});

test("renders inline TikZ draw snippets as image placeholders instead of source text", () => {
  const svg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`\tikz \draw[x=1.5ex, y=1ex, thick] (0, 0) sin (0.5, 0.5) cos (1, 0);\\ $\cos(2\pi f t)$`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /tikz-image-placeholder|tikz-axis-placeholder/);
  assert.doesNotMatch(svg, /\\tikz|\\draw|sin \(0\.5/);
});

test("sizes inline TikZ draw snippets from TeX x/y units", () => {
  const graphic = normalizeTikzText(String.raw`\tikz \draw[x=3.5ex, y=1ex, thick] (0, 0) sin (0.5, 0.5) cos (1, 0) sin (1.5, -0.5) cos (2, 0) (0.6, -0.5) -- (1.4, 0.5);\\ \tikz \draw[x=3.5ex, y=1ex, thick] (0, 0) sin (0.5, 0.5) cos (1, 0) sin (1.5, -0.5) cos (2, 0);`);

  assert.equal(graphic.kind, "image");
  assert.equal(graphic.plot, "polyline");
  assert.ok(graphic.polylines.length >= 3, `expected wave and cutoff polylines, got ${graphic.polylines.length}`);
  assert.ok(graphic.width > 1.0 && graphic.width < 1.2, `expected width from 7ex, got ${graphic.width}`);
  assert.ok(graphic.height > 0.35 && graphic.height < 0.5, `expected stacked inline height, got ${graphic.height}`);
});

test("renders nested pgfplots sine snippets as FM wave placeholders", () => {
  const svg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`\begin{tikzpicture}\begin{axis}\addplot expression {2*sin(2*pi*3*x - 8*cos(2*pi*0.25*x))};\end{axis}\end{tikzpicture}\\ $FM(t)$`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /tikz-fm-wave/);
  assert.match(svg, />FM\(t\)</);
  assert.doesNotMatch(svg, /<rect[^>]+tikz-axis-placeholder/);
});

test("sizes nested pgfplots FM placeholders to the native visible plot box", () => {
  const graphic = normalizeTikzText(String.raw`\begin{tikzpicture}[samples=1000, domain=0:5]
    \begin{axis}[
      hide axis,
      width=4cm, height=2cm,
      xmin=0, xmax=5,
      ymin=-2.1, ymax=2.1,
      trig format = rad
    ]
      \addplot expression [no markers, smooth, thick, black] {2*sin(2*pi*3*x - 8*cos(2*pi*0.25*x))};
    \end{axis}
  \end{tikzpicture}\\ $FM(t)$`);

  assert.equal(graphic.kind, "image");
  assert.equal(graphic.plot, "fm-wave");
  assert.ok(graphic.width > 2.55 && graphic.width < 2.7, `expected native-like cropped FM width, got ${graphic.width}`);
  assert.ok(graphic.height > 1.05 && graphic.height < 1.15, `expected native-like cropped FM height plus label, got ${graphic.height}`);
  assert.ok(graphic.labelHeight > 0.45 && graphic.labelHeight < 0.55, `expected TeX-like label line box, got ${graphic.labelHeight}`);
});

test("normalizes Case 065 nested PGFPlots activation axes as compact polylines", () => {
  const graphic = normalizeTikzText(String.raw`\begin{tikzpicture}\begin{axis}[
    samples=1000, domain=-2.6:2.6,
    hide axis,
    xtick=\empty,
    ytick=\empty,
    xlabel=\empty,
    ylabel=\empty,
    xmin=-2.1, xmax=2.1,
    ymin=-0.1, ymax=1.1,
    x=0.5em, y=0.5em,
    trig format = rad
  ]
    \addplot expression [no markers, smooth, thick, black] {max(0, min(1, x*0.6 + 0.5))};
  \end{axis}\end{tikzpicture}`);

  assert.equal(graphic.kind, "image");
  assert.equal(graphic.plot, "polyline");
  assert.ok(graphic.width > 0.8 && graphic.width < 0.9, `expected compact axis width, got ${graphic.width}`);
  assert.ok(graphic.height > 0.3 && graphic.height < 0.38, `expected compact axis height, got ${graphic.height}`);
  assert.ok(graphic.polylines[0].length >= 24, `expected sampled activation curve, got ${graphic.polylines[0].length}`);
  const ys = graphic.polylines[0].map((point) => point.y);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 0.45, "expected activation curve to vary vertically");
});

test("renders nested pgfplots gaussian placeholders with injected comparison grids", () => {
  const svg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`\begin{tikzpicture}
          \begin{axis}[axis lines=none, ticks=none,xmax=3, xmin=-3,ymax=1.1]
            \addplot[ultra thick,black, no markers,samples=200] {exp(-x^2)};
          \end{axis}
          \begin{scope}[on background layer]
            \draw[black!45,line width=0.18pt,dash pattern=on 1pt off 1.2pt,step=1cm] ($(current bounding box.south west)+(-1,-1)$) grid ($(current bounding box.north east)+(1,1)$);
          \end{scope}
        \end{tikzpicture}`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /tikz-axis-grid/);
  assert.match(svg, /class="tikz-axis-placeholder tikz-gaussian"/);
  assert.match(svg, /class="tikz-gaussian-axis"/);
  assert.match(svg, /class="tikz-gaussian-fill"/);
  assert.doesNotMatch(svg, /<rect[^>]+stroke="#111"/);
  assert.match(svg, /stroke-dasharray=/);
  assert.doesNotMatch(svg, /\\begin\{tikzpicture\}|addplot/);
});

test("scales nested TikZ image placeholders by node fontScale", () => {
  const svg = renderSvg({
    items: [
      {
        type: "nodeBox",
        x: 0,
        y: 0,
        width: 1.4,
        height: 1.4,
        shape: "rectangle",
        style: { stroke: "black", fill: "rgb(255 204 204)" }
      },
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`\begin{tikzpicture}\draw (0,0) -- (6,0) -- (6,3);\end{tikzpicture}`,
        style: { fill: "black", fontScale: 0.2 }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /viewBox="-80 -80 160 160"/);
  assert.match(svg, /tikz-inline-polyline/);
  assert.match(svg, /M -60 30 L 60 30 L 60 -30/);
  assert.doesNotMatch(svg, /M -300 75/);
});

test("renders preprocessed PGFPlots axis plots inside scaled node boxes", () => {
  const svg = renderSvg({
    items: [
      {
        type: "nodeBox",
        x: 0,
        y: 0,
        width: 1.4,
        height: 1.4,
        shape: "rectangle",
        style: { stroke: "black", fill: "rgb(255 204 204)" }
      },
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`\begin{tikzpicture}
          \draw[axis frame, draw=none, fill=none] (-0.3,-0.32) -- (6.55,-0.32) -- (6.55,3.32) -- (-0.3,3.32) -- cycle;
          \draw[axis plot, black] (0,0) -- (3,3) -- (6,0);
        \end{tikzpicture}`,
        style: { fill: "black", fontScale: 0.2 }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /tikz-inline-polyline/);
  assert.match(svg, /M -62\.5 30 L -2\.5 -30 L 57\.5 30/);
  assert.doesNotMatch(svg, /tikz-gaussian/);
});

test("normalizes nested lattice TikZ pictures as mini graphics", () => {
  const graphic = normalizeTikzText(String.raw`\begin{tikzpicture}
    \draw[black, thick] (0,0) rectangle (1,1);
    \foreach \x in {0,1,2}
      \foreach \y in {0,1,2} {
        \node[atom=blue] at (\x,\y) {};
        \node[atom=red] at ($(\x,\y)+(0.5,0.5)$) {};
      }
  \end{tikzpicture}`);

  assert.equal(graphic.kind, "image");
  assert.equal(graphic.plot, "mini-tikz");
  assert.equal(graphic.circles.length, 18);
  assert.equal(graphic.rectangles.length, 1);
  assert.ok(graphic.width > 2.8 && graphic.width < 3, `expected lattice width to include 0.4cm atom bounds, got ${graphic.width}`);
  assert.ok(graphic.height > 2.8 && graphic.height < 3, `expected lattice height to include 0.4cm atom bounds, got ${graphic.height}`);
});

test("renders nested lattice mini graphics instead of gaussian placeholders", () => {
  const svg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`\begin{tikzpicture}
          \draw[black, thick] (0,0) rectangle (1,1);
          \foreach \x in {0,1,2}
            \foreach \y in {0,1,2} {
              \node[atom=blue] at (\x,\y) {};
              \node[atom=red] at ($(\x,\y)+(0.5,0.5)$) {};
            }
        \end{tikzpicture}`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /tikz-mini-graphic/);
  assert.match(svg, /tikz-mini-unit-cell/);
  assert.match(svg, /tikz-mini-circle/);
  assert.doesNotMatch(svg, /tikz-gaussian/);
  assert.doesNotMatch(svg, /\\begin\{tikzpicture\}/);
});

test("normalizes nested TikZ node stacks as mini boxed graphics", () => {
  const graphic = normalizeTikzText(String.raw`Memory \begin{tikzpicture}
    \node [block2, color=#0099cc, fill=white] (rom) {ROM};
    \node [block2, node distance=1.3em, below of=rom, color=#0099cc, fill=white] (ram) {RAM};
  \end{tikzpicture}`);

  assert.equal(graphic.kind, "image");
  assert.equal(graphic.plot, "mini-node-stack");
  assert.equal(graphic.label, "Memory");
  assert.deepEqual(graphic.boxes.map((box) => box.label), ["ROM", "RAM"]);
});

test("nested TikZ node stacks apply repeated legacy directions and the diagonal radius", () => {
  const graphic = normalizeTikzText(String.raw`Memory \begin{tikzpicture}[node distance=2cm and 4cm]
    \node (rom) at (1,2) {ROM};
    \node [right of=rom,below of=rom,right of=rom] (ram) {RAM};
    \node [above left of=ram] (cache) {Cache};
    \node [right of=rom,below of=ram] (io) at (0,0) {IO};
  \end{tikzpicture}`);
  const [, ram, cache, io] = graphic.boxes;
  assert.deepEqual([ram.x, ram.y], [5, 0]);
  assert.ok(Math.hypot(cache.x - (5 - Math.SQRT2), cache.y - Math.SQRT2) < 1e-6);
  assert.deepEqual([io.x, io.y], [2, -2]);
});

test("renders nested TikZ node stacks as mini boxed graphics", () => {
  const svg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`Memory \begin{tikzpicture}
          \node [block2, color=#0099cc, fill=white] (rom) {ROM};
          \node [block2, node distance=1.3em, below of=rom, color=#0099cc, fill=white] (ram) {RAM};
        \end{tikzpicture}`,
        style: { fill: "#0099cc" }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /tikz-mini-node-stack/);
  assert.match(svg, /tikz-mini-node-box/g);
  assert.match(svg, />ROM</);
  assert.match(svg, />RAM</);
  assert.doesNotMatch(svg, /\\begin\{tikzpicture\}/);
});

test("normalizes nested 3D unit-cell TikZ pictures as mini graphics", () => {
  const source = String.raw`\scalebox{0.5}{
    \begin{tikzpicture}[scale=1.5]
      \draw[thick] (0,0,0) -- (1,0,0) -- (1,1,0) -- (0,1,0) -- cycle;
      \draw[thick] (0,0,1) -- (1,0,1) -- (1,1,1) -- (0,1,1) -- cycle;
      \node[atom, anchor=center,ball color=red] at (0,0.5,0.5) {};
      \node[atom, anchor=center,ball color=cyan] at (1,1,1) {};
      \node[atom, anchor=center,ball color=gray, minimum size=0.25cm] at (0.5,0.3,0.5) {};
    \end{tikzpicture}
  }`;
  const graphic = normalizeTikzText(source);

  assert.equal(graphic.kind, "image");
  assert.equal(graphic.plot, "mini-tikz");
  assert.equal(graphic.scale, 0.5);
  assert.equal(graphic.circles.length, 3);
  assert.deepEqual(graphic.circles.map((circle) => circle.fill), ["red", "cyan", "gray"]);
  assert.ok(graphic.polylines.length >= 2, "expected projected 3D faces/edges to contribute bounds");
});

test("renders nested 3D unit-cell mini graphics instead of gaussian placeholders", () => {
  const svg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`\scalebox{0.5}{
          \begin{tikzpicture}[scale=1.5]
            \draw[thick] (0,0,0) -- (1,0,0) -- (1,1,0) -- (0,1,0) -- cycle;
            \draw[thick] (0,0,1) -- (1,0,1) -- (1,1,1) -- (0,1,1) -- cycle;
            \node[atom, anchor=center,ball color=red] at (0,0.5,0.5) {};
            \node[atom, anchor=center,ball color=cyan] at (1,1,1) {};
          \end{tikzpicture}
        }`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /tikz-mini-graphic/);
  assert.match(svg, /tikz-mini-circle/);
  assert.doesNotMatch(svg, /tikz-gaussian/);
});

test("renders preprocessed axis plot FM labels as FM wave placeholders", () => {
  const svg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`\begin{tikzpicture}\draw[axis plot, black, thick] (0,0) -- (1,1);\end{tikzpicture}\\ $FM(t)$`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /tikz-fm-wave/);
  assert.doesNotMatch(svg, /tikz-axis-placeholder"><rect/);
});

test("uses textcolor macros as SVG text fill colors", () => {
  const svg = renderSvg({
    items: [{ type: "textNode", x: 0, y: 0, text: String.raw`\textcolor{blue}{carrier wave}`, style: { fill: "black" } }],
    coordinates: {}
  });

  assert.ok(assertNativePlainText(svg, "carrier wave").glyphs.every(g => g.fill === "blue"));
});

test("normalizes TeX accent macros in plain SVG text labels", () => {
  const svg = renderSvg({
    items: [{ type: "textNode", x: 0, y: 0, text: String.raw`Trajet\'oria acad\^emica\\Gradua\c c\~ao`, style: { fill: "black" } }],
    coordinates: {}
  });

  assert.match(svg, /Trajetória acadêmica/);
  assert.match(svg, /Graduação/);
  assert.doesNotMatch(svg, /\\'|\\\^|\\~|\\c/);
});

test("can render math as plain SVG text for raster comparison tools", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\alpha \times x$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.match(svg, /<text /);
  const group = assertNativeText(svg, "\u03b1\u00d7x");
  assert.equal(group.text, "\u03b1\u00d7x");
  assert.deepEqual(group.glyphs.map(glyph => glyph.family), ["TikZKitCMMI10", "TikZKitCMSY10", "TikZKitCMMI10"]);
  assert.deepEqual(group.glyphs.map(glyph => glyph.style), ["italic", "normal", "italic"]);
  assert.ok(group.glyphs.every(glyph => glyph.size === 10 && glyph.y === 0));
  assert.ok(group.glyphs[0].x < group.glyphs[1].x && group.glyphs[1].x < group.glyphs[2].x);
  assert.doesNotMatch(svg, /<foreignObject /);
});

test("textcolor scopes include the accent and scripts in native math and the SVG fallback", () => {
  const text = String.raw`$\textcolor{blue}{y_{1} < \bar{y}_1}\, \& \, \textcolor{orange}{y_{2} > \bar{y}_2}$`;
  const render = font => renderSvg({
    items: [{ type: "textNode", x: 0, y: 0, text, style: { fill: "black" }, font }],
    coordinates: {}
  }, { mathRenderer: "svg-text" });
  const native = assertNativeText(render(), "y1<\u00afy1&y2>\u00afy2");
  assert.deepEqual(native.glyphs.map(g => g.fill), [
    ...Array(6).fill("blue"), "black", ...Array(6).fill("rgb(255 128 0)")
  ]);
  for (const i of [3, 10]) {
    assert.equal(native.glyphs[i].family, "TikZKitCMR10");
    assert.equal(native.glyphs[i + 2].size, 7);
    assert.ok(native.glyphs[i + 2].y > native.glyphs[i + 1].y);
  }

  // Sans math still takes the SVG fallback rather than the OT1 accent path.
  const svg = render({ mathVersion: "sans" });
  assert.doesNotMatch(svg, /textcolor/);
  assert.match(svg, /<tspan fill="blue"><tspan>y/);
  assert.match(svg, /<tspan fill="rgb\(255 128 0\)"><tspan>y/);
  assert.match(svg, /text-decoration="overline">y/);
  assert.doesNotMatch(svg, /ȳ/);
  assert.doesNotMatch(svg, /bary/);
  assert.match(svg, /&amp;/);
});

test("renders stateful color commands inside inline SVG math fallback", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 0,
          y: 0,
          text: String.raw`When $\color{red}AB \parallel \color{blue}CD$ holds`,
          style: { fill: "black" },
          wrapWidth: 6
        }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.doesNotMatch(svg, /\\color/);
  const group = assertNativePlainText(svg, "When AB‖CD holds");
  assert.deepEqual(group.glyphs.slice(4, 7).map(g => g.fill), ["red", "red", "red"]);
  assert.deepEqual(group.glyphs.slice(7, 9).map(g => g.fill), ["blue", "blue"]);
  assert.equal(group.glyphs[6].family, "TikZKitCMSY10");
});

test("renders single-token math font commands without leaking command names", () => {
  const text = mathFallbackText(String.raw`\mathbf I`);
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\mathbf I$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );
  const textOpen = svg.match(/<text[^>]+>/)?.[0] || "";

  assert.equal(text, "I");
  assert.match(textOpen, /font-weight="700"/);
  assert.doesNotMatch(textOpen, /font-style="italic"/);
  assert.match(svg, />I<\/text>/);
  assert.doesNotMatch(svg, /mathbf/);
});

test("applies node option bold sans-serif font to plain text labels", () => {
  const { svg } = tikzToSvg(String.raw`\begin{tikzpicture}
\node[font=\Large\bfseries\sffamily] at (0,0) {2048};
\end{tikzpicture}`, { mathRenderer: "svg-text" });
  const glyphs = assertNativePlainText(svg, "2048").glyphs;
  assert.ok(glyphs.every(g => g.weight === 700 && g.family === "TikZKitCMSSBX10" && g.size === 14.4));
});

test("renders text commands inside math fallback without leaking command names", () => {
  const text = mathFallbackText(String.raw`n_\text{B}(p_0)`);
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$n_\text{B}(p_0)$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.equal(text, "n_B(p₀)");
  assert.doesNotMatch(svg, /textB|\\text/);
  assert.match(svg, /B/);
});

test("renders common relation commands in SVG math fallback", () => {
  const text = mathFallbackText(String.raw`x_1 \leq 0,\ x_2 \geq 1,\ a \neq b,\ y \approx z`);
  const setText = mathFallbackText(String.raw`a\in\lbrace m,s\rbrace`);
  const normSetText = mathFallbackText(String.raw`\Omega_{\varepsilon}=\{x:\lVert Ax-b\rVert\leq\varepsilon\}`);
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$x_1 \leq 0$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.equal(text, "x₁ ≤ 0, x₂ ≥ 1, a ≠ b, y ≈ z");
  assert.equal(setText, "a ∈ {m,s}");
  assert.equal(normSetText, "Ωϵ = {x:∥Ax-b∥ ≤ ϵ}");
  const normBox = estimateFormulaBox(
    String.raw`\Omega_{\varepsilon}=\{x:\lVert Ax-b\rVert\leq\varepsilon\}`,
    { scale: 0.9, texTextMetrics: true, widthPadding: 0, minWidth: 0 }
  );
  assert.ok(
    Math.abs(normBox.width * 28.45274 - 98.56082) < 0.35,
    `expected local MacTeX formula width near 98.56082pt, got ${normBox.width * 28.45274}pt`
  );
  assertNativeText(svg, "x1≤0");
  assert.doesNotMatch(svg.replace(/data:font\/woff;base64,[A-Za-z0-9+/=]+/g, ""), /leq|geq|neq|approx|lbrace|rbrace/);
});

test("adds TeX-like spacing around relations and named operators in SVG math fallback", () => {
  const text = mathFallbackText(String.raw`x=r\cos\theta`);
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$P=(x,y)$`, style: { fill: "red" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.equal(text, "x = r cos θ");
  const group = assertNativeText(svg, "P=(x,y)");
  assert.equal(group.text, "P=(x,y)");
  const [nucleus, relation, open] = group.glyphs;
  // Native probes: P's advance including italic correction is 7.80904pt;
  // '=' is 7.77780pt. TeX inserts 5mu (10 * 5 / 18 pt) on both sides.
  const relationSpace = 10 * 5 / 18;
  assert.ok(Math.abs(relation.x - nucleus.x - 7.80904 - relationSpace) < 0.001);
  assert.ok(Math.abs(open.x - relation.x - 7.77780 - relationSpace) < 0.001);
  assert.ok(Math.abs(layoutNativeMath("P=(x,y)").width - 44.34134) < 0.001);
  assert.ok(group.glyphs.every(glyph => glyph.y === 0 && glyph.fill === "red"));
  assert.doesNotMatch(svg, /textLength=|lengthAdjust=/);
});

test("keeps named math operators upright in plain SVG math fallback labels", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\sin x$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "sinx");
  assert.equal(group.text, "sinx");
  assert.ok(group.glyphs.slice(0, 3).every(glyph => glyph.family === "TikZKitCMR10" && glyph.style === "normal"));
  const variable = group.glyphs[3];
  assert.equal(variable.family, "TikZKitCMMI10");
  assert.equal(variable.style, "italic");
  assert.ok(group.glyphs.every(glyph => glyph.size === 10 && glyph.y === 0));
  // Native sin-word width is 12.27780pt; an ordinary atom follows after 3mu.
  assert.ok(Math.abs(variable.x - 12.27780 - 10 * 3 / 18) < 0.001);
  assert.doesNotMatch(svg, />sin x<\/text>/);
});

test("renders sum limits and scalable delimiters compactly in SVG math fallback", () => {
  const formula = String.raw`\sigma\left(w_0 + \sum\limits_{i=1}^{n}{w_ix_i}\right)`;
  const text = mathFallbackText(formula);
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: `$${formula}$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.equal(text, "σ(w₀ + ∑ⁿᵢ₌₁w_ix_i)");
  assert.doesNotMatch(text, /left|right|limits|sum/);
  assert.match(svg, /class="tikz-sum-limits-inline"/);
  assert.match(svg, />∑</);
  assert.match(svg, />n</);
  assert.match(svg, />i=1</);
  assert.doesNotMatch(svg, />i = 1</);
  assert.doesNotMatch(svg, /\\(?:left|right|limits|sum)/);
});

test("renders inline pmatrix using native CM glyphs and rows", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$A=\begin{pmatrix}2&1\\0&3\end{pmatrix}$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = nativeMathGroups(svg)[0];
  assert.ok(group);
  assert.equal(group.glyphs.filter(g => g.family === "TikZKitCMEX10").length, 2);
  assert.doesNotMatch(svg, />\(<\/text>|>\)<\/text>/);
  assertNativeText(svg, "A=");
  assert.match(svg, />2<\/text>/);
  assert.match(svg, />1<\/text>/);
  assert.match(svg, />0<\/text>/);
  assert.match(svg, />3<\/text>/);
  assert.doesNotMatch(svg, /\\begin|pmatrix|\\end/);
  assert.doesNotMatch(svg, />A = \(2 1; 0 3\)<\/text>/);
});

test("renders amsmath arrays as aligned SVG rows with zero @{} column spacing", () => {
  const result = tikzToSvg(
    String.raw`\begin{tikzpicture}
      \node at (0,0) {$f(x)=\left\lbrace\begin{array}{@{}l@{}l@{}l@{}}??&1&\text{ if }x\in\mathbb Q\\??&0&\text{ if }x\in\mathbb R\setminus\mathbb Q\end{array}\right.$};
    \end{tikzpicture}`,
    { mathRenderer: "svg-text" }
  );

  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /class="tikz-math-matrix-inline"/);
  assert.match(result.svg, /tikz-matrix-delimiter-left/);
  assert.doesNotMatch(result.svg, /beginarray|@\{\}|lbrace/);
  assert.match(result.svg, />\?\?<\/text>/);
  assert.match(result.svg, />1<\/text>/);
  assert.match(result.svg, />if x ∈ ℚ<\/text>/);
  assert.match(result.svg, />if x ∈ ℝ\s*∖\s*ℚ<\/text>/);
  assert.doesNotMatch(result.svg, /\\setminus/);
  assert.match(result.svg, /text-anchor="start"[^>]*>\?\?<\/text>/);
});

test("keeps the real Dirichlet function array structured in SVG-text output", () => {
  const source = readFileSync(new URL("fixtures/examples/latex-examples/dirichlet-function.tex", import.meta.url), "utf8");
  const result = tikzToSvg(source, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /class="tikz-math-matrix-inline"/);
  assert.match(result.svg, /tikz-matrix-delimiter-left/);
  assert.equal((result.svg.match(/class="tikz-pgfplots-plot-reference-sample"/g) || []).length, 2);
  assert.match(result.svg, /tikz-pgfplots-plot-reference-sample[^>]*stroke="blue"[^>]*stroke-width="5\.623/);
  assert.match(result.svg, /tikz-pgfplots-plot-reference-sample[^>]*stroke="red"[^>]*stroke-width="5\.623/);
  assert.doesNotMatch(result.svg, />\?\?<\/text>/);
  assert.match(result.svg, />if x ∈ ℝ\s*∖\s*ℚ<\/text>/);
  assert.doesNotMatch(result.svg, />\{\?\? 1 if x ∈ ℚ; \?\? 0 if x ∈ ℝ(?: setminus |∖)ℚ\.<\/text>/);
});

test("keeps array layout when async SVG text measurement is enabled", async () => {
  const source = readFileSync(new URL("fixtures/examples/latex-examples/dirichlet-function.tex", import.meta.url), "utf8");
  const result = await tikzToSvgAsync(source, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /class="tikz-math-matrix-inline"/);
  assert.match(result.svg, /tikz-matrix-delimiter-left/);
  assert.match(result.svg, />if x ∈ ℝ\s*∖\s*ℚ<\/text>/);
  assert.doesNotMatch(result.svg, />\{\?\? 1 if x ∈ ℚ; \?\? 0 if x ∈ ℝ(?: setminus |∖)ℚ\.<\/text>/);
});

test("renders tiny axis-legend pmatrix with exact physical font size", () => {
  const result = tikzToSvg(
    String.raw`\begin{tikzpicture}
  \node[axis legend,anchor=west,font=\tiny] at (0,0) {$\begin{pmatrix}0\\-42\end{pmatrix}+U$};
\end{tikzpicture}`,
    { mathRenderer: "svg-text" }
  );
  const node = result.ir.items.find((item) => item.type === "textNode");

  assert.deepEqual(result.diagnostics, []);
  assert.equal(node.font.sizePt, 5);
  assert.equal(node.style.exactMathFontScale, true);
  const group = nativeMathGroups(result.svg)[0];
  assert.ok(group.glyphs.filter(g => g.family !== "TikZKitCMEX10").every(g => g.size === 5));
  assert.ok(group.x >= 0 && group.x < 25, `expected the west-anchored matrix to begin at its node anchor, got ${group.x}`);
});

test("uses structured inline matrix metrics for anchored math nodes", () => {
  const result = tikzToSvg(
    String.raw`\begin{tikzpicture}
  \node[anchor=west,font=\scriptsize] at (-2.9,2.67) {$A=\begin{pmatrix}2&1\\0&3\end{pmatrix}$};
\end{tikzpicture}`,
    { mathRenderer: "svg-text" }
  );
  const node = result.ir.items.find((item) => item.type === "textNode");

  assert.deepEqual(result.diagnostics, []);
  // Local tikztosvg reference for this exact node reports width="52.999pt",
  // which is 1.8627cm. A west anchor at -2.9cm therefore centers near -1.97cm.
  assert.ok(node.x > -2.02 && node.x < -1.92, `expected west-anchored matrix center near tikztosvg width, got ${node.x}`);
  assert.match(result.svg, /data-math-layout="cm-tex-box"/);
});

test("keeps alphabetic math subscripts portable in SVG text fallback", () => {
  const text = mathFallbackText(String.raw`\alpha_{t-1}(s_1)`);
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\beta_{t+2}(s_4)$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.equal(text, "α_t-1(s₁)");
  assert.doesNotMatch(svg, /�|ₜ|ᵦ|ₑ|ₕ|ᵢ|ⱼ|ₖ|ₗ|ₘ|ₙ|ₒ|ₚ|ᵣ|ₛ|ᵤ|ᵥ|ₓ/);
  const group = assertNativeText(svg, "βt+2(s4)");
  assert.ok(group.glyphs.filter(g => ["t", "2", "4"].includes(g.text)).every(g => g.size === 7 && g.y > 0));
  assert.doesNotMatch(svg, /beta|_\{t\+2\}|s_4/);
});

test("uses italic math style for multiline SVG text fallback math lines", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 0,
          y: 0,
          text: String.raw`$s_1$\\{\scriptsize$\alpha_{t-1}(s_1)$}`,
          style: { fill: "black" }
        }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "s1αt−1(s1)");
  assert.ok(group.glyphs.filter(g => ["s", "α", "t"].includes(g.text)).every(g => g.style === "italic"));
  assert.ok(group.glyphs.filter(g => g.text === "1").every(g => g.style === "normal"));
  assert.deepEqual(group.glyphs.filter(g => g.text === "1").map(g => g.size), [7, 5, 5]);
  assert.equal(group.glyphs[0].y, -12);
  assert.equal(group.glyphs.find(g => g.text === "α").y, 0);
});

test("renders numeric math subscripts in the native seven-point optical font", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$I_{16}$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "I16");
  assert.equal(group.glyphs[0].family, "TikZKitCMMI10");
  assert.ok(group.glyphs.slice(1).every(g => g.family === "TikZKitCMR7" && g.size === 7));
  assert.ok(group.glyphs.slice(1).every(g => Math.abs(g.y - 1.5) < 0.001));
  assert.doesNotMatch(svg, /I₁₆/);
});

test("renders simple fraction math labels as stacked SVG text fallback", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\frac{1}{f_s}$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.doesNotMatch(svg, /frac1fs/);
  const group = assertNativeText(svg, "1fs");
  assert.equal(group.rules, 1);
  assert.equal(group.glyphs[2].size, 5);
  assert.ok(group.glyphs[0].y < 0 && group.glyphs[1].y > 0);
});

test("preserves west anchors for structured SVG math fallback labels", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 3,
          y: 0,
          svgTextAnchor: "start",
          svgTextX: 1.25,
          text: String.raw`$\varphi_2(x)=\tanh(x)$`,
          style: { fill: "black" }
        }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "φ2(x)=tanh(x)");
  assert.equal(group.x, 125);
  assert.ok(group.glyphs.filter(g => "tanh".includes(g.text)).every(g => g.family === "TikZKitCMR10"));
});

test("positions native formulas from west and east math anchors", () => {
  const westSvg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 3,
        y: 0,
        svgTextAnchor: "start",
        svgTextX: 1.25,
        text: String.raw`$\varphi_1(x)=\frac{1}{1+e^{-x}}$`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });
  const eastSvg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 3,
        y: 0,
        svgTextAnchor: "end",
        svgTextX: 4.5,
        text: String.raw`$x^2$`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });
  const westBox = nativeMathGroups(westSvg)[0];
  const eastBox = nativeMathGroups(eastSvg)[0];
  assert.equal(westBox.x, 125);
  assert.ok(Math.abs(eastBox.x + layoutNativeMath("x^2").width * eastBox.scale - 450) < 1e-5);
});

test("positions mixed KaTeX text from its explicit west anchor", () => {
  const svg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 4,
        y: 0,
        svgTextAnchor: "start",
        svgTextX: 1.25,
        text: String.raw`$\sum_{i=1}^{10} x_i$, where $x_i \sim U(-1,1)$`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });
  const foreignObject = svg.match(/<foreignObject[^>]+>/)?.[0] || "";

  assert.match(foreignObject, /\bx="125"/);
  assert.match(svg, /class="tikz-rich-text"[^>]+align-items:flex-start[^>]+text-align:left/);
});

test("aligns inline fraction legend formulas to the same west anchor as ordinary formulas", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 3,
          y: 0,
          svgTextAnchor: "start",
          svgTextX: 1.25,
          text: String.raw`$\varphi_1(x)=\frac{1}{1+e^{-x}}$`,
          style: { fill: "black" }
        },
        {
          type: "textNode",
          x: 3,
          y: -1,
          svgTextAnchor: "start",
          svgTextX: 1.25,
          text: String.raw`$\varphi_2(x)=\tanh(x)$`,
          style: { fill: "black" }
        }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );
  const groups = nativeMathGroups(svg);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map(g => g.x), [125, 125]);
  assert.equal(groups[0].rules, 1);
  assert.ok(groups[1].y > groups[0].y);
});

test("renders alphabetic math subscripts in their native script font", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\mu_a$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "μa");
  assert.equal(group.glyphs[1].family, "TikZKitCMMI7");
  assert.ok(group.glyphs[1].y > 0);
  assert.doesNotMatch(svg, /μ_a/);
});

test("renders command-valued math subscripts as separate SVG tspans", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\pi_\theta(s_0)$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "πθ(s0)");
  assert.ok(group.glyphs.filter(g => ["θ", "0"].includes(g.text)).every(g => g.size === 7 && g.y > 0));
  assert.doesNotMatch(svg, /π_θ|s₀/);
});

test("renders hat accents and subscripts with native CM glyph placement", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\hat x_1$`, style: { fill: "white" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "\u02c6x1");
  const [accent, nucleus, script] = group.glyphs;
  assert.equal(accent.family, "TikZKitCMR10");
  assert.equal(nucleus.family, "TikZKitCMMI10");
  assert.equal(script.family, "TikZKitCMR7");
  assert.equal(script.size, 7);
  // For x (one x-height), TeX leaves the hat glyph on the same baseline;
  // the CMR accent's ink, rather than a fabricated upward shift, sits above.
  assert.equal(accent.y, nucleus.y);
  assert.ok(Math.abs(script.y - nucleus.y - 1.49998) < 0.001);
  assert.ok(Math.abs(accent.x - nucleus.x - 0.63542) < 0.001);
  assert.doesNotMatch(svg, />hat\s*</);
});

test("renders degree superscripts as a degree symbol in SVG math fallback", () => {
  const text = mathFallbackText(String.raw`-90^\circ`);
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$-90^\circ$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.equal(text, "-90°");
  const degree = assertNativeText(svg, "−90◦");
  assert.equal(degree.glyphs.at(-1).family, "TikZKitCMSY7");
  assert.equal(degree.glyphs.at(-1).size, 7);
  assert.ok(degree.glyphs.at(-1).y < 0);
  assert.doesNotMatch(svg, /baseline-shift="super"[^>]+\bdy="/);
  assert.doesNotMatch(svg.replace(/data:font\/woff;base64,[A-Za-z0-9+/=]+/g, ""), /\^deg|deg/);
});

test("renders common TikZ math symbol macros in SVG text fallback", () => {
  const text = mathFallbackText(String.raw`\boldsymbol\pounds\boldsymbol\pounds + \star`);
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\boldsymbol\pounds\boldsymbol\pounds + \star$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.equal(text, "££ + ⋆");
  const painted = svg.match(/<text\b[\s\S]*?<\/text>/)?.[0].replace(/<[^>]*>/g, "");
  assert.equal(painted, "££ + ⋆");
  assert.doesNotMatch(svg, /pounds|star|boldsymbol/);
});

test("renders logical negation macros in SVG text fallback", () => {
  const text = mathFallbackText(String.raw`p(\neg E|\lnot H)`);
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$p(\neg E|\lnot H)$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.equal(text, "p(¬ E|¬ H)");
  const group = assertNativeText(svg, "p(\u00acE|\u00acH)");
  assert.equal(group.text, "p(\u00acE|\u00acH)");
  const negations = group.glyphs.filter(glyph => glyph.text === "\u00ac");
  assert.equal(negations.length, 2);
  assert.ok(negations.every(glyph => glyph.family === "TikZKitCMSY10" && glyph.style === "normal"));
  assert.ok(group.glyphs.filter(glyph => ["p", "E", "H"].includes(glyph.text))
    .every(glyph => glyph.family === "TikZKitCMMI10" && glyph.style === "italic"));
  assert.doesNotMatch(svg.replace(/data:font\/woff;base64,[A-Za-z0-9+/=]+/g, ""), /\\?neg|\\?lnot/);
});

test("renders triangle label macros and textit labels without leaking TeX command names", () => {
  const text = mathFallbackText(String.raw`\blacktriangleright`);
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\blacktriangleright$ \textit{labest}`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.equal(text, "▶");
  assert.match(svg, /▶/);
  assert.match(svg, /labest/);
  assert.doesNotMatch(svg, /blacktriangleright|textit/);
});

test("renders playing-card suit macros in SVG text fallback", () => {
  const text = mathFallbackText(String.raw`\clubsuit \diamondsuit \heartsuit \spadesuit`);
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\clubsuit \diamondsuit \heartsuit \spadesuit$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.equal(text, "♣ ♦ ♥ ♠");
  assert.match(svg, /♣ ♦ ♥ ♠/);
  assert.doesNotMatch(svg, /clubsuit|diamondsuit|heartsuit|spadesuit/);
});

test("wraps plain node text to TikZ text width before shrinking", () => {
  const result = tikzToSvg(
    String.raw`
\begin{tikzpicture}
  \node[rectangle,draw,text width=13.5em,align=center] {\texttt{"How many outlined objects are above the spade?"}};
\end{tikzpicture}`,
    { mathRenderer: "svg-text" }
  );

  assert.equal(result.diagnostics.length, 0);
  assert.match(result.svg, /<tspan[^>]*>"How many outlined objects<\/tspan>/);
  assert.match(result.svg, /<tspan[^>]*>are above the spade\?"<\/tspan>/);
});

test("uses rendered TeX text metrics for plain SVG text viewBox bounds", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: "measurements", style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text", margin: 0 }
  );
  const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1].split(/\s+/).map(Number);

  assert.ok(viewBox, "expected SVG viewBox");
  // Independent native-node-text-metrics.tex: hbox{measurements}, CMR10.
  const width = 61.52788 * 100 / 28.4527559;
  const height = 6.15079 * 100 / 28.4527559;
  assert.ok(Math.abs(viewBox[2] - width) < .001);
  assert.ok(Math.abs(viewBox[3] - height) < .001);
  const group = assertNativePlainText(svg, "measurements");
  assert.ok(Math.abs(group.x - viewBox[0]) < .001);
  assert.ok(Math.abs(group.y - (viewBox[1] + viewBox[3])) < .001);
});

test("inherits tikzpicture nodes text width and alignment", () => {
  const result = tikzToSvg(
    String.raw`
\begin{tikzpicture}[nodes={text width=2.2cm,align=left}]
  \node[below=0.2ex] at (0,0) {Gerente elige una verificable accion muy larga.};
\end{tikzpicture}`,
    { mathRenderer: "svg-text" }
  );
  const textNode = result.ir.items.find((item) => item.type === "textNode");

  assert.equal(result.diagnostics.length, 0);
  assert.equal(textNode?.textAlign, "left");
  assert.ok(Math.abs((textNode?.wrapWidth ?? 0) - 2.2) < 1e-6, `expected inherited wrap width, got ${textNode?.wrapWidth}`);
  const paragraph = assertNativePlainText(result.svg, "Gerente elige una verifi-cable accion muy larga.");
  const baselines = [...new Set(paragraph.glyphs.map(g => g.y))];
  assert.deepEqual(baselines, [0, 12, 24, 36]);
  assert.deepEqual(baselines.map(y => paragraph.glyphs.filter(g => g.y === y).map(g => g.text).join("")),
    ["Gerenteelige", "unaveriﬁ-", "cableaccion", "muylarga."]);
});

test("expands lipsum itemize nodes into wrapped bullet prose", () => {
  const normalized = normalizeTikzText(String.raw`
\begin{itemize}
\item \lipsum[1]
\item \lipsum[2]
\end{itemize}
`);

  assert.match(normalized.lines[0], /^• Lorem ipsum dolor sit amet/);
  assert.match(normalized.lines[1], /^• Nam dui ligula/);
  assert.doesNotMatch(normalized.text, /\\(?:begin|end|item|lipsum)/);

  const result = tikzToSvg(
    String.raw`
\begin{tikzpicture}
  \node[anchor=north,align=left,text width=9cm] at (0,0) {
    \begin{itemize}
    \item \lipsum[1]
    \item \lipsum[2]
    \end{itemize}
  };
\end{tikzpicture}`,
    { mathRenderer: "svg-text" }
  );

  assert.equal(result.diagnostics.length, 0);
  assert.match(result.svg, /Lorem ipsum dolor sit amet/);
  assert.match(result.svg, /Nam dui ligula/);
  assert.doesNotMatch(result.svg, /\\lipsum|begin\{itemize\}/);

  const viewBox = result.svg.match(/viewBox="([^"]+)"/)?.[1].split(/\s+/).map(Number);
  assert.ok(viewBox[2] < 1000, `expected wrapped text bounds to use text width, got ${viewBox?.join(" ")}`);
  assert.ok(viewBox[3] > 400, `expected wrapped text bounds to include multiline height, got ${viewBox?.join(" ")}`);
  assert.match(result.svg, /<text[^>]+text-anchor="start"/);
  assert.match(result.svg, /<tspan x="-450"/);
});

test("renders mixed math identifiers with alphabetic subscripts as SVG tspans", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$(I_n, Q_n)$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "(In,Qn)");
  assert.ok(group.glyphs.filter(g => g.text === "n").every(g => g.size === 7 && g.y > 0));
  assert.doesNotMatch(svg, /I_n|Q_n/);
});

test("renders grouped alphabetic subscripts next to vectors in native and fallback math", () => {
  const render = font => renderSvg(
    {
      items: [
        { type: "textNode", font, x: 0, y: 0, text: String.raw`$G_{AB}(\vec{a})$`, style: { fill: "black" } },
        { type: "textNode", font, x: 2, y: 0, text: String.raw`$G_{BA}(\vec{b})$`, style: { fill: "black" } },
        { type: "textNode", font, x: 4, y: 0, text: String.raw`$r_t, s_{t+1}$`, style: { fill: "black" } }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const native = render();
  for (const text of ["GAB(\ue07ea)", "GBA(\ue07eb)"]) {
    const { glyphs } = assertNativeText(native, text);
    assert.ok(glyphs.slice(1, 3).every(g => g.size === 7 && g.y > 0));
  }
  assertNativeText(native, "rt,st+1");

  const svg = render({ mathVersion: "sans" });
  assert.match(svg, /<tspan>G<\/tspan><tspan[^>]+baseline-shift="sub">AB<\/tspan>\(a⃗\)/);
  assert.match(svg, /<tspan>G<\/tspan><tspan[^>]+baseline-shift="sub">BA<\/tspan>\(b⃗\)/);
  assert.doesNotMatch(svg, /G_AB|G_BA|s_t\+1/);
});

test("does not promote scoped math bold commands to whole-label bold", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$({\bf 0}, G_3)$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const textOpen = svg.match(/<text[^>]+>/)?.[0] || "";
  assert.doesNotMatch(textOpen, /font-weight="700"/);
  assert.doesNotMatch(svg, /\( 0/);
  const group = assertNativeText(svg, "(0,G3)");
  assert.equal(group.glyphs.find(g => g.text === "0").family, "TikZKitCMBX10");
  assert.ok(group.glyphs.filter(g => g.text !== "0").every(g => !g.family.includes("CMBX")));
  assert.equal(group.glyphs.find(g => g.text === "G").family, "TikZKitCMMI10");
  assert.equal(group.glyphs.find(g => g.text === "3").size, 7);
  assert.doesNotMatch(svg, /G_3/);
});

test("renders nested native scripts and scoped bold primed nuclei", () => {
  const svg = renderSvg(
    {
      items: [
        { type: "textNode", x: 0, y: 0, text: String.raw`$\mu_{id_0}^1$`, style: { fill: "black" } },
        { type: "textNode", x: 1, y: 0, text: "${\\bf O'}_{0,id_0}^1$", style: { fill: "black" } },
        { type: "textNode", x: 2, y: 0, text: String.raw`$\sigma_{id_n}^1$`, style: { fill: "black" } }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  for (const text of ["μ1id0", "σ1idn"]) {
    const group = assertNativeText(svg, text);
    assert.deepEqual(group.glyphs.map(g => g.size), [10, 7, 7, 7, 5]);
    assert.ok(group.glyphs[1].y < 0 && group.glyphs[2].y > 0);
    assert.ok(group.glyphs[4].y > group.glyphs[2].y);
  }
  const bold = assertNativeText(svg, "O\u203210,id0");
  assert.equal(bold.glyphs[0].family, "TikZKitCMBX10");
  assert.equal(bold.glyphs[1].family, "TikZKitCMSY7");
  assert.deepEqual(bold.glyphs.map(g => g.size), [10, 7, 7, 7, 7, 7, 7, 5]);
  assert.ok(bold.glyphs[1].y < 0 && bold.glyphs[2].y < 0);
  assert.ok(bold.glyphs[3].y > 0 && bold.glyphs[7].y > bold.glyphs[6].y);
  assert.doesNotMatch(svg, /\^1|μ_id|O'₀/);
});

test("renders nested superscripts inside SVG math fallback script groups", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$e^{-x^2}$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "e−x2");
  assert.deepEqual(group.glyphs.map(g => g.size), [10, 7, 7, 5]);
  assert.ok(group.glyphs[3].y < group.glyphs[2].y && group.glyphs[2].y < 0);
  assert.doesNotMatch(svg, /-x\^2/);
});

test("keeps named math operators upright after SVG fallback scripts", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$e^{-x/2}\sin x$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "e−x/2sinx");
  assert.ok(group.glyphs.slice(5, 8).every(g => g.style === "normal" && g.y === 0));
  assert.doesNotMatch(svg, /baseline-shift="super">-x\/2<\/tspan>sin x/);
});

test("places superscripts explicitly and restores the operator baseline for rsvg", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$e^{-x/2}\sin x$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "e−x/2sinx");
  assert.ok(group.glyphs.slice(1, 5).every(g => g.y < 0 && g.size === 7));
  assert.ok(group.glyphs.slice(5).every(g => g.y === 0));
});

test("uses native TeX advances instead of stretching scripted math with textLength", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$e^{-x/2}\sin x$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );
  const group = assertNativeText(svg, "e−x/2sinx");
  // Measured with \setbox0=\hbox{...} in math-native-contracts.tex, 10pt CM.
  const box = layoutNativeMath(String.raw`e^{-x/2}\sin x`);
  assert.ok(Math.abs(box.width - 45.3507) < 0.001);
  assert.ok(Math.abs(group.glyphs.at(-1).x - 39.63557) < 0.001);
  assert.doesNotMatch(svg, /textLength=|lengthAdjust=/);
});

test("adds TeX-like spacing between a scripted atom and following named operator", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$e^{-x/2}\sin x$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "e−x/2sinx");
  const endScript = layoutNativeMath("e^{-x/2}").width;
  assert.ok(Math.abs(group.glyphs[5].x - endScript - 10 / 6) < 0.001);
});

test("adds TeX-like operator spacing in scripted SVG math fallback labels", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$y=A(x-a)^2+b$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "y=A(x−a)2+b");
  assert.ok(group.glyphs[1].x > group.glyphs[0].x + 5);
  const beforePlus = layoutNativeMath("y=A(x-a)^2").width;
  assert.ok(Math.abs(group.glyphs[9].x - beforePlus - 20 / 9) < 0.001);
  assert.doesNotMatch(svg, />y=A\(x-a\)<\/tspan>/);
});

test("renders mixed text and TeX arrow subscripts with native glyph sizes", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`LSTM$_\leftarrow$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativePlainText(svg, "LSTM←");
  assert.ok(group.glyphs.slice(0, 4).every(g => g.size === 10 && g.y === 0));
  assert.equal(group.glyphs[4].size, 7);
  assert.ok(group.glyphs[4].y > 0);
  assert.doesNotMatch(svg, /LSTM_/);
  assert.doesNotMatch(svg, /leftarrow|rightarrow/);
});

test("renders leading inline math scripts below the native text baseline", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`LSTM$_\rightarrow$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativePlainText(svg, "LSTM→");
  assert.ok(group.glyphs.slice(0, 4).every(g => g.size === 10 && g.y === 0));
  assert.equal(group.glyphs[4].size, 7);
  assert.ok(group.glyphs[4].y > 0);
  assert.doesNotMatch(svg, />LSTM→</);
});

test("preserves vector accents in native and fallback SVG math", () => {
  const render = font => renderSvg(
    {
      items: [{ type: "textNode", font, x: 0, y: 0, text: String.raw`$G(\vec{z}) + \vec{x}_{fake}$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const { glyphs } = assertNativeText(render(), "G(\ue07ez)+\ue07exfake");
  assert.ok(glyphs.slice(-4).every(g => g.family === "TikZKitCMMI7" && g.y > 0));

  const svg = render({ mathVersion: "sans" });
  assert.match(svg, />G\(z⃗\) /);
  assert.match(svg, />\+<\/tspan>/);
  assert.match(svg, /<tspan>x⃗<\/tspan><tspan[^>]+baseline-shift="sub">fake<\/tspan>/);
  assert.doesNotMatch(svg, /\\vec/);
});

test("binds an unbraced vector accent to the following math atom before its subscript", () => {
  const render = font => renderSvg(
    {
      items: [{ type: "textNode", font, x: 0, y: 0, text: String.raw`$\vec e_1$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const [arrow, e, sub] = assertNativeText(render(), "\ue07ee1").glyphs;
  assert.ok(arrow.x < e.x && sub.x > e.x && sub.y > e.y);
  assert.equal(sub.family, "TikZKitCMR7");

  const svg = render({ mathVersion: "sans" });
  assert.match(svg, /<tspan>e⃗<\/tspan><tspan[^>]+baseline-shift="sub">1<\/tspan>/);
  assert.doesNotMatch(svg, />vec\s|\\vec/);
});

test("uses the OT1 tilde in native math and preserves the accent in the SVG fallback", () => {
  const text = mathFallbackText(String.raw`\tilde q`);
  assert.equal(text, "q̃");

  const render = font => renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\tilde q$`, style: { fill: "black" }, font }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const [tilde, q] = assertNativeText(render(), "\u02dcq").glyphs;
  assert.equal(tilde.family, "TikZKitCMR10");
  assert.ok(Math.abs(tilde.x - q.x - 0.74481) < 0.001);
  assert.equal(tilde.y, q.y);
  const svg = render({ mathVersion: "sans" });
  assert.match(svg, />q̃</);
  assert.doesNotMatch(svg, /tilde q|\\tilde/);
});

test("preserves nested wide-tilde vector accents in SVG math text fallback", () => {
  const text = mathFallbackText(String.raw`\vec{\widetilde{x}}_j`);
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\vec{\widetilde{x}}_j$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.equal(text, "x̃⃗_j");
  assert.match(svg, /<tspan>x̃⃗<\/tspan><tspan[^>]+baseline-shift="sub">j<\/tspan>/);
  assert.doesNotMatch(svg, /vecwidetilde|widetilde|\\vec|\\widetilde/);
});

test("renders vector atoms with command-valued subscripts in native and fallback math", () => {
  const render = font => renderSvg(
    {
      items: [{ type: "textNode", font, x: 0, y: 0, text: String.raw`$\vec{o}_\clubsuit$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const [, o, club] = assertNativeText(render(), "\ue07eo\u2663").glyphs;
  assert.equal(club.family, "TikZKitCMSY7");
  assert.ok(club.x > o.x && club.y > o.y);

  const svg = render({ mathVersion: "sans" });
  assert.match(svg, /<tspan>o⃗<\/tspan><tspan[^>]+baseline-shift="sub">♣<\/tspan>/);
  assert.doesNotMatch(svg, /o⃗_♣|clubsuit|\\vec/);
});

test("uses compact SVG bounds for TeX math fallback labels", () => {
  const svg = renderSvg(
    {
      type: "drawing",
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\vec{h}_{3\rightarrow 4}^\ell$`, style: { fill: "black" } }]
    },
    { mathRenderer: "svg-text" }
  );
  const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1].split(/\s+/).map(Number);

  assert.ok(viewBox[2] < 150, `expected compact math fallback bounds, got ${viewBox?.join(" ")}`);
});

test("does not promote partial textcolor macros to whole-node fill", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`\textcolor{red}{AACG}AC`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const glyphs = assertNativePlainText(svg, "AACGAC").glyphs;
  assert.deepEqual(glyphs.map(g => g.fill), ["red", "red", "red", "red", "black", "black"]);
});

test("uses TikZ-like text scale for SVG text fallbacks", () => {
  const plain = renderSvg({
    items: [{ type: "textNode", x: 0, y: 0, text: "Agent", style: { fill: "black" } }],
    coordinates: {}
  });
  const math = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$I_{12}$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const prose = assertNativePlainText(plain, "Agent");
  assert.ok(prose.glyphs.every(g => Math.abs(g.size * prose.scale - lineWidthFromPt(10)) < 1e-5));
  const group = assertNativeText(math, "I12");
  assert.ok(Math.abs(group.glyphs[0].size * group.scale - lineWidthFromPt(10)) < 1e-5);
});

test("applies leading TeX font size macros to SVG text scale", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`\large $t$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "t");
  assert.equal(group.glyphs.length, 1);
  assert.equal(group.glyphs[0].size, 12);
  assert.equal(group.glyphs[0].family, "TikZKitCMMI12");
  assert.ok(Math.abs(group.glyphs[0].size * group.scale - lineWidthFromPt(12)) < 0.00001);
  assert.doesNotMatch(svg, /\\large/);
});

test("treats explicit TeX font size commands as overriding inherited node fonts", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}[font={\scriptsize\ttfamily}]
  \node[rectangle,draw,inner sep=0pt] (small) {node n};
  \node[rectangle,draw,inner sep=0pt] (large) at (4,0) {\sffamily\Large node n};
\end{tikzpicture}`);
  const boxes = Object.fromEntries(result.ir.items.filter((item) => item.type === "nodeBox").map((item) => [item.id, item]));
  const textNodes = result.ir.items.filter((item) => item.type === "textNode");

  assert.deepEqual(result.diagnostics, []);
  // Independent hboxes from fixtures/cmss-native-metrics.tex, not a fitted ratio.
  assert.ok(Math.abs(boxes.large.width * 72.27 / 2.54 - 40.10777) < .001);
  assert.ok(Math.abs(boxes.small.width * 72.27 / 2.54 - 22.31277) < .001);
  assert.match(textNodes[0].style.fontFamily, /TikZKitCMUMono/);
  assert.match(textNodes[1].style.fontFamily, /(?:TikZKitCMUSans|SansSerif)/);
  const small = assertNativePlainText(result.svg, "node n");
  assert.ok(small.glyphs.every(g => g.size === 7 && g.family === "TikZKitCMTT8"));
  const large = nativeTextGroups(result.svg).find(group => group.glyphs[0]?.size === 14.4);
  assert.ok(large.glyphs.every(g => g.size === 14.4 && g.family === "TikZKitCMSS12"));
});

test("inherits picture font family when local node font only changes weight or size", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}[font=\sffamily]
  \node[text=black,font=\bfseries\large,anchor=west] at (-2.9,2.96) {Two eigen-directions};
\end{tikzpicture}`);
  const node = result.ir.items.find((item) => item.type === "textNode");

  assert.deepEqual(result.diagnostics, []);
  assert.match(node.style.fontFamily, /(?:TikZKitCMUSans|SansSerif)/);
});

test("wraps text width lines using their local TeX font size", () => {
  const svg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`{\huge \bf IF}\\{\scriptsize Instruction fetch}`,
        wrapWidth: 2.284488723287434,
        style: { fill: "red" }
      }
    ],
    coordinates: {}
  });

  const group = assertNativeText(svg, "IFInstructionfetch");
  const caption = group.glyphs.slice(2);
  assert.ok(caption.every(g => g.size === 7 && g.family === "TikZKitCMR7"));
  assert.deepEqual([...new Set(caption.map(g => g.y))], [12]);
  assert.ok(group.glyphs.slice(0, 2).every(g => g.size === 20.74 && g.y === 0));
  // The fixed TikZ paragraph spaceskip is 3.333pt, even inside scriptsize.
  assert.ok(Math.abs(caption[11].x - caption[10].x - 7.7497) < .001);
});

test("uses namespaced TeX main and math italic fonts for SVG math fallback", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$x_1$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "x1");
  assert.deepEqual(group.glyphs.map(g => g.family), ["TikZKitCMMI10", "TikZKitCMR7"]);
  assert.ok(svg.includes("font-family:TikZKitCMR7"));
});

test("renders mathcal atoms with native CMSY metrics and scoped roman punctuation", () => {
  const svg = renderSvg(
    {
      items: [{ type: "textNode", x: 0, y: 0, text: String.raw`$\mathcal{N}(40, 40)$`, style: { fill: "black" } }],
      coordinates: {}
    },
    { mathRenderer: "svg-text", fontUrlPrefix: "../fonts/" }
  );

  const group = assertNativeText(svg, "N(40,40)");
  assert.equal(group.glyphs[0].family, "TikZKitCMSY10");
  assert.equal(group.glyphs[1].family, "TikZKitCMR10");
  assert.equal(group.glyphs[2].family, "TikZKitCMR10");
  assert.match(svg, /TikZKitCMSY10-Regular\.woff/);
  assert.ok(Math.abs(group.glyphs[1].x - 9.678507) < .001);
  assert.doesNotMatch(svg, />𝒩/);
});

test("renders mixed multiline text and inline math on native baselines by default", () => {
  const svg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`Agent 1\\$(\theta_1', \psi_1')$`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });

  const group = assertNativeText(svg, "Agent1(θ\u20321,ψ\u20321)");
  assert.equal(group.glyphs[0].family, "TikZKitCMR10");
  assert.equal(group.glyphs[7].family, "TikZKitCMMI10");
  assert.equal(group.glyphs[8].family, "TikZKitCMSY7");
  assert.equal(group.glyphs[7].y - group.glyphs[0].y, 12);
  assert.ok(group.glyphs[8].y < group.glyphs[7].y);
  assert.ok(group.glyphs[9].y > group.glyphs[7].y);
  assert.doesNotMatch(svg, /<foreignObject/);
  assert.doesNotMatch(svg, /class="[^"]*\bkatex\b/);
});

test("keeps adjacent display-math blocks on separate rich-text lines", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node[draw] {$$\mathbf{x}_0$$  $$P_0$$};
\end{tikzpicture}`);

  assert.deepEqual(result.diagnostics, []);
  assert.equal((result.svg.match(/class="tikz-rich-line"/g) || []).length, 2);
  assert.match(result.svg, /tikz-rich-line[^>]*>[\s\S]*?x[\s\S]*?tikz-rich-line[^>]*>[\s\S]*?P/);
});

test("uses a display formula node's text width as the minimum KaTeX viewport width", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node[draw,text width=6cm] {\begin{align*} K_k &= P_k H^\top \\ P_k &= A P_k A^\top \end{align*}};
\end{tikzpicture}`);
  const foreignObject = result.svg.match(/<foreignObject[^>]+>/)?.[0] || "";
  const width = Number(foreignObject.match(/\bwidth="([^"]+)"/)?.[1]);

  assert.deepEqual(result.diagnostics, []);
  assert.ok(width >= 600, `expected the display formula viewport to honor text width, got ${width}`);
});

test("renders scripts on grouped math nuclei in SVG text fallback", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node[draw] {$P_k^{(P)} H^\top {\left(H P_k^{(P)} H^\top + C_k^{(r_m)}\right)}^{-1}$};
\end{tikzpicture}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /class="tikz-math-script-group"/);
  assert.match(result.svg, /baseline-shift="super"[^>]*>−1<\/tspan>/);
  assert.doesNotMatch(result.svg, /\)\^-1/);
  assert.doesNotMatch(result.svg, /\\left|\\right/);
});

test("keeps a bold math nucleus when it carries a script", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node {$\mathbf{x}_k^{(P)}$};
\end{tikzpicture}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  const group = assertNativeText(result.svg, "x(P)k");
  assert.equal(group.glyphs[0].family, "TikZKitCMBX10");
  assert.ok(group.glyphs.slice(1, 4).every(g => g.y < 0 && g.size === 7));
  assert.ok(group.glyphs[4].y > 0 && group.glyphs[4].size === 7);
  assert.equal(group.glyphs[4].family, "TikZKitCMMI7");
  assert.equal(group.glyphs[4].x, group.glyphs[1].x);
  assert.doesNotMatch(result.svg, /mathbfx/);
});

test("native bold paired scripts preserve the next atom baseline", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node {$\mathbf{x}_{k+1}^{(P)} H$};
\end{tikzpicture}`, { mathRenderer: "svg-text" });
  assert.deepEqual(result.diagnostics, []);
  const group = assertNativeText(result.svg, "x(P)k+1H");
  const sub = group.glyphs.find(g => g.text === "k");
  const sup = group.glyphs.find(g => g.text === "(");
  assert.equal(sub.x, sup.x);
  assert.ok(sub.y > 0 && sup.y < 0);
  assert.equal(sub.size, 7);
  assert.equal(sup.size, 7);
  assert.equal(group.glyphs.find(g => g.text === "H").y, 0);
});

test("uses script-cluster widths when aligning SVG text equations", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node[draw,text width=6cm] at (0,0) {\begin{align*}
    K_k &= P_k^{(P)} H^\top {\left(H P_k^{(P)} H^\top + C_k^{(r_m)}\right)}^{-1}\\
    P_k &= (I-K_kH)P_k^{(P)}
  \end{align*}};
\end{tikzpicture}`, { mathRenderer: "svg-text" });
  const leftColumnX = [...result.svg.matchAll(/<text x="([^"]+)" y="[^"]+" text-anchor="end"[^>]*><tspan>K<\/tspan>/g)]
    .map((match) => Number(match[1]));

  assert.deepEqual(result.diagnostics, []);
  assert.equal(leftColumnX.length, 1);
  // The legacy character-count estimate put this column beyond -500 SVG units.
  assert.ok(leftColumnX[0] > -360, `expected script-aware alignment, got K column at ${leftColumnX[0]}`);
  assert.match(result.svg, /tikz-math-aligned-fallback[^]*?scale\(1\.[0-9]+ 1\)/);
});

test("uses amsmath's opened-up baseline skip for aligned display rows", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node[draw] {\begin{align*}
    x &= x^2\\
    y &= y^2\\
    z &= z^2
  \end{align*}};
\end{tikzpicture}`, { mathRenderer: "svg-text" });
  const group = assertNativeText(result.svg, "x=x2y=y2z=z2");
  const baselines = ["x", "y", "z"].map(variable => group.glyphs.find(g => g.text === variable).y);

  assert.deepEqual(result.diagnostics, []);
  assert.ok(baselines.every(Number.isFinite));
  // Display superscripts exceed the strut: TeX switches from 15pt baseline
  // spacing to 4pt lineskip. The native alignment probes cover this branch.
  assert.ok(Math.abs((baselines[1] - baselines[0]) - 16.24004) < 0.001);
  assert.ok(Math.abs((baselines[2] - baselines[1]) - 16.24004) < 0.001);
});

test("constrains mixed rich text to TikZ text width with paragraph alignment", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node[text width=6cm,fill=red!20] at (0,0) {
    When we assume that $\color{red}AB$ and $\color{blue}CD$ are\\
    parallel, i.\,e., $\color{red}AB \mathbin{\|} \color{blue}CD$,\\
    then $\alpha = \gamma$ and $\beta = \delta$.
  };
\end{tikzpicture}`);

  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /class="tikz-rich-text"/);
  const foreignObject = result.svg.match(/<foreignObject[^>]+requiredExtensions="http:\/\/www\.w3\.org\/1999\/xhtml"[^>]+>/)?.[0] || "";
  assert.match(foreignObject, /width="600"/);
  const richHeight = Number(foreignObject.match(/height="([^"]+)"/)?.[1]);
  assert.ok(richHeight > 150, `expected rich paragraph height to fit KaTeX line boxes, got ${richHeight}`);
  assert.match(result.svg, /align-items:flex-start/);
  assert.match(result.svg, /text-align:left/);
  assert.match(result.svg, /<text x="-300"[^>]+text-anchor="start"/);
  assert.match(result.svg, /∥/);
  assert.doesNotMatch(result.svg, /colorred|colorblue|mathbin/);
});

test("collapses ordinary TeX source newlines in rich paragraph text", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node[text width=20cm,fill=red!20] at (0,0) {
    When $AB$ and $CD$ are
    parallel, i.\,e., $AB \mathbin{\|} CD$,
    then $\alpha = \gamma$.
  };
\end{tikzpicture}`);

  assert.deepEqual(result.diagnostics, []);
  const group = assertNativePlainText(result.svg, "When AB and CD are parallel, i.e., AB‖CD, then α=γ.");
  assert.equal(new Set(group.glyphs.map(g => g.y)).size, 1);
  const e = group.glyphs.findIndex((g, i) => g.text === "e" && group.glyphs[i - 1]?.text === ".");
  // CMR10 period advance + the explicit 1/6-em thin space.
  assert.ok(Math.abs(group.glyphs[e].x - group.glyphs[e - 1].x - 4.444457) < .001);
  assert.doesNotMatch(result.svg, /[\uE100\uE101]/, "internal spacing tokens must never become visible glyphs in the browser");
  assert.match(result.svg, /‖/);
  assert.doesNotMatch(result.svg, /\\,|mathbin/);
});

test("wraps rich TikZ text width paragraphs with TeX-like word metrics", () => {
  const result = tikzToSvg(String.raw`
\begin{tikzpicture}
  \node[text width=6cm,fill=red!20] at (0,0) {
      When we assume that $\color{red}AB$ and $\color{blue}CD$ are
      parallel, i.\,e., $\color{red}AB \mathbin{\|} \color{blue}CD$,
      then $\alpha = \gamma$ and $\beta = \delta$.
    };
\end{tikzpicture}`);

  assert.deepEqual(result.diagnostics, []);
  const group = assertNativePlainText(result.svg, "When we assume that AB and CD are parallel, i.e., AB‖CD, then α=γ and β=δ.");
  const baselines = [...new Set(group.glyphs.map(g => g.y))];
  assert.deepEqual(baselines, [0, 12, 24]);
  assert.deepEqual(baselines.map(y => group.glyphs.filter(g => g.y === y).map(g => g.text).join("")), [
    "WhenweassumethatABandCD", "areparallel,i.e.,AB‖CD,thenα=γ", "andβ=δ."
  ]);
});

test("keeps compact inline math on the TeX-sized svg-text paragraph line", () => {
  const source = [
    String.raw`When we assume that $\color{red}AB$ and $\color{blue}CD$ are`,
    String.raw`parallel, i.e., $` + String.raw`{\color{red}AB} \mathbin{\|} \color{blue}CD$,`,
    String.raw`then $\alpha = \gamma$ and $\beta = \delta$.`
  ].join("\n");
  const lines = wrapSvgTextLineWithSource(source, mathFallbackText(source), 6, 100, 100 / 28.4527559 * 10)
    .map((entry) => entry.line);

  assert.deepEqual(lines, [
    "When we assume that AB and CD",
    "are parallel, i.e., AB ∥ CD, then α = γ",
    "and β = δ."
  ]);
});

test("reflows a minipage inline-math paragraph with a conservative TeX-style hyphen", () => {
  const source = String.raw`When $\alpha = \gamma$, keep the relation with its explanatory sentence so the block wraps naturally.`;
  const lines = wrapSvgTextTokensByWidth(
    svgTextWrapTokens(source),
    (345 / 28.45274) * 0.35,
    1,
    { lineBreakMode: "flush" }
  ).map((line) => line.map((token) => token.formatted).join(" "));

  assert.deepEqual(lines, [
    "When α = γ, keep the re-",
    "lation with its explanatory",
    "sentence so the block wraps",
    "naturally."
  ]);

  const unhyphenated = wrapSvgTextTokensByWidth(
    svgTextWrapTokens(source),
    (345 / 28.45274) * 0.35,
    1,
    { lineBreakMode: "flush", hyphenate: false }
  ).map((line) => line.map((token) => token.formatted).join(" "));
  assert.equal(unhyphenated[0], "When α = γ, keep the");
});

test("preserves grouped vector macros in mixed native and KaTeX rich text", () => {
  const render = font => renderSvg({
    items: [
      {
        type: "textNode", font,
        x: 0,
        y: 0,
        text: String.raw`Training data, $\vec{s}$`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });

  const group = assertNativePlainText(render(), "Training data, \ue07es");
  assert.equal(group.glyphs.at(-2).family, "TikZKitCMMI10");

  const svg = render({ mathVersion: "sans" });
  assert.match(svg, /class="tikzkit-math-root"/);
  assert.doesNotMatch(svg, /class="[^"]*\bkatex\b/);
  assert.doesNotMatch(svg, /katex-error|\\vecs|\\vec\{/);
});

test("applies per-line TeX font size macros in KaTeX rich text", () => {
  const svg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`$s_1$\\{\scriptsize$\alpha_{t-1}(s_1)$}`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });

  // Native halign packs both rows on the outer 12pt baseline grid; each row
  // retains its own NFSS text/script sizes. HTML line boxes are not the oracle.
  const group = assertNativeText(svg, "s1αt−1(s1)");
  assert.equal(group.glyphs[0].size, 10);
  assert.equal(group.glyphs.find(g => g.text === "α").size, 7);
  assert.equal(group.glyphs.find(g => g.text === "t").size, 5);
  assert.ok(Math.abs(group.scale * 10 - lineWidthFromPt(10)) < 0.0001);
  assert.ok(Math.abs(group.scale * 7 - lineWidthFromPt(7)) < 0.0001);
  assert.doesNotMatch(svg, /<foreignObject\b/);
});

test("normalizes legacy mathcal shorthand before native rendering", () => {
  const svg = renderSvg({
    items: [
      {
        type: "textNode",
        x: 0,
        y: 0,
        text: String.raw`$\mathcalN(y;\mu,\sigma)$`,
        style: { fill: "black" }
      }
    ],
    coordinates: {}
  });

  const group = assertNativeText(svg, "N(y;μ,σ)");
  assert.equal(group.glyphs[0].family, "TikZKitCMSY10");
  assert.equal(group.glyphs[2].family, "TikZKitCMMI10");
  assert.doesNotMatch(svg, /class="[^"]*\bkatex\b/);
  assert.doesNotMatch(svg, /katex-error|mathcalN/);
});

test("renders mixed text and math lines without raw TeX delimiters", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 0,
          y: 0,
          text: String.raw`Agent 1\\$(\theta_1', \psi_1')$`,
          style: { fill: "black" }
        }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "Agent1(θ\u20321,ψ\u20321)");
  assert.equal(group.glyphs[7].y - group.glyphs[0].y, 12);
  assert.ok(group.glyphs.filter(g => g.text === "\u2032").every(g => g.size === 7 && g.family === "TikZKitCMSY7"));
  assert.doesNotMatch(svg, /\$|\\theta|\\psi/);
});

test("renders overmat tensor matrix blocks in SVG text fallback", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 0,
          y: 0,
          text: String.raw`\[
            {\mathbf M} = {\left[
            \begin{matrix}
              \left[\overmat{Layer 1}{\begin{matrix}1 & 0 & 0\\1 & 0 & 1\\1 & 0 & 0\end{matrix}}{red}\right] &
              \left[\overmat{1 $\rightarrow$ 2}{\begin{matrix}1 & 0 & 0\\0 & 1 & 0\\0 & 0 & 0\end{matrix}}{gray}\right]\\
              \left[\undermat{2 $\rightarrow$ 1}{\begin{matrix}0 & 0 & 0\\1 & 0 & 0\\0 & 0 & 0\end{matrix}}{gray}\right] &
              \left[\undermat{Layer 2}{\begin{matrix}0 & 1 & 1\\1 & 0 & 0\\1 & 0 & 0\end{matrix}}{echodrk}\right]
            \end{matrix}\right]}\]`,
          style: { fill: "black" }
        }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.match(svg, /tikz-tensor-matrix/);
  assert.match(svg, />Layer 1</);
  assert.match(svg, />Layer 2</);
  assert.doesNotMatch(svg, /\\overmat|\\begin\{matrix\}/);
});

test("renders tensor matrix labels with nested textcolor macros", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 0,
          y: 0,
          text: String.raw`\[
            {\mathbf M} = {\left[
            \begin{matrix}
              \left[\overmat{\textcolor{red}Layer 1}{\begin{matrix}1 & 0 & 0\\1 & 0 & 1\\1 & 0 & 0\end{matrix}}{red}\right] &
              \left[\overmat{1 $\rightarrow$ 2}{\begin{matrix}1 & 0 & 0\\0 & 1 & 0\\0 & 0 & 0\end{matrix}}{gray}\right]\\
              \left[\undermat{2 $\rightarrow$ 1}{\begin{matrix}0 & 0 & 0\\1 & 0 & 0\\0 & 0 & 0\end{matrix}}{gray}\right] &
              \left[\undermat{\textcolor{echodrk}Layer 2}{\begin{matrix}0 & 1 & 1\\1 & 0 & 0\\1 & 0 & 0\end{matrix}}{echodrk}\right]
            \end{matrix}\right]}\]`,
          style: { fill: "black" }
        }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.match(svg, /tikz-tensor-matrix/);
  assert.match(svg, />Layer 1</);
  assert.match(svg, />Layer 2</);
  assert.doesNotMatch(svg, /\\overmat|\\undermat|beginmatrix/);
});

test("normalizes bare textcolor phrase arguments in tensor labels", () => {
  const normalized = normalizeTikzText(String.raw`\[\overmat{\textcolor{red}Layer 1}{\begin{matrix}1 & 0\\0 & 1\end{matrix}}{red}\]`);

  assert.match(normalized.text, /\\textcolor\{red\}\{Layer 1\}/);
  assert.doesNotMatch(normalized.text, /\\textcolor\{red\}\{L\}ayer/);
});

test("renders tensor matrix fallback at display math scale", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 0,
          y: 0,
          text: String.raw`\[
            {\mathbf M} = {\left[
            \begin{matrix}
              \left[\overmat{Layer 1}{\begin{matrix}1 & 0 & 0\\1 & 0 & 1\\1 & 0 & 0\end{matrix}}{red}\right] &
              \left[\overmat{1 $\rightarrow$ 2}{\begin{matrix}1 & 0 & 0\\0 & 1 & 0\\0 & 0 & 0\end{matrix}}{gray}\right]\\
              \left[\undermat{2 $\rightarrow$ 1}{\begin{matrix}0 & 0 & 0\\1 & 0 & 0\\0 & 0 & 0\end{matrix}}{gray}\right] &
              \left[\undermat{Layer 2}{\begin{matrix}0 & 1 & 1\\1 & 0 & 0\\1 & 0 & 0\end{matrix}}{echodrk}\right]
            \end{matrix}\right]}\]`,
          style: { fill: "black" }
        }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const fontSizes = [...svg.matchAll(/font-size="([^"]+)"/g)].map((match) => Number(match[1]));
  assert.ok(Math.max(...fontSizes) > 39, `expected display tensor fallback to use full display math size, got ${fontSizes}`);
});

test("renders tensor matrix fallback with bracketed matrices and colored braces", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 0,
          y: 0,
          text: String.raw`\[
            {\mathbf M} = {\left[
            \begin{matrix}
              \left[\overmat{Layer 1}{\begin{matrix}1 & 0 & 0\\1 & 0 & 1\\1 & 0 & 0\end{matrix}}{red}\right] &
              \left[\overmat{1 $\rightarrow$ 2}{\begin{matrix}1 & 0 & 0\\0 & 1 & 0\\0 & 0 & 0\end{matrix}}{gray}\right]\\
              \left[\undermat{2 $\rightarrow$ 1}{\begin{matrix}0 & 0 & 0\\1 & 0 & 0\\0 & 0 & 0\end{matrix}}{gray}\right] &
              \left[\undermat{Layer 2}{\begin{matrix}0 & 1 & 1\\1 & 0 & 0\\1 & 0 & 0\end{matrix}}{echodrk}\right]
            \end{matrix}\right]}\]`,
          style: { fill: "black" }
        }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.match(svg, /tikz-tensor-inner-bracket/);
  assert.match(svg, /tikz-tensor-brace/);
  assert.doesNotMatch(svg, /<rect[^>]+tikz-tensor/);
});

test("keeps complex Case 035 observation labels legible in SVG text fallback", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 0,
          y: 0,
          text:
            "$" +
            String.raw`{\bf O'}_{3,id_{t+1}}` +
            "$" +
            String.raw`\\$\mathcal{N}(y_{t+1};\mu_{id_{t+1}},\sigma_{id_{t+1}})$`,
          style: { fill: "black" }
        }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  const group = assertNativeText(svg, "O\u20323,idt+1N(yt+1;μidt+1,σidt+1)");
  assert.equal(group.glyphs[0].family, "TikZKitCMBX10");
  assert.equal(group.glyphs[1].family, "TikZKitCMSY7");
  assert.equal(group.glyphs[9].family, "TikZKitCMSY10");
  assert.equal(group.glyphs[9].y - group.glyphs[0].y, 12);
  assert.deepEqual(group.glyphs.slice(0, 9).map(g => g.size), [10, 7, 7, 7, 7, 7, 5, 5, 5]);
  assert.ok(group.glyphs[1].y < group.glyphs[0].y);
  assert.ok(group.glyphs[6].y > group.glyphs[5].y);
  assert.match(svg, />μ</);
  assert.match(svg, />σ</);
  assert.doesNotMatch(svg, /O'_3,id_t\+1|μ_id_t\+1|σ_id_t\+1|\\mathcal/);
});

test("renders brace-stripped mathcal shorthand without raw macro text", () => {
  const svg = renderSvg(
    {
      items: [
        {
          type: "textNode",
          x: 0,
          y: 0,
          text: String.raw`Env. 1\\$(\mathcalT, \mathcalR)$`,
          style: { fill: "black" }
        }
      ],
      coordinates: {}
    },
    { mathRenderer: "svg-text" }
  );

  assert.match(svg, />Env. 1</);
  assert.match(svg, /𝒯/);
  assert.match(svg, /ℛ/);
  assert.doesNotMatch(svg, /mathcal|\\/);
});

test("approximates TikZ ball shaded circle nodes as filled SVG ellipses", () => {
  const svg = renderSvg({
    items: [
      {
        type: "nodeBox",
        shape: "circle",
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        style: { stroke: "none", fill: "color-mix(in srgb, blue 60%, white)", lineWidth: 1 }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /<ellipse /);
  assert.match(svg, /fill="color-mix\(in srgb, blue 60%, white\)"/);
});

test("renders ball shaded circle node boxes as SVG radial gradients", () => {
  const svg = renderSvg({
    items: [
      {
        type: "nodeBox",
        shape: "circle",
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        style: { stroke: "none", fill: "rgb(102 102 255)", lineWidth: 1, shading: "ball", ballColor: "rgb(102 102 255)" }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /<radialGradient[^>]+id="tikzkit-[\da-f]{16}-tikz-ball-rgb-102-102-255"/);
  assert.match(svg, /<radialGradient[^>]+id="tikzkit-[\da-f]{16}-tikz-ball-rgb-102-102-255"[^>]+cx="50%"[^>]+cy="50%"[^>]+r="100%"[^>]+fx="30%"[^>]+fy="30%"/);
  assert.match(svg, /offset="0%" stop-color="rgb\(232 232 255\)"/);
  assert.match(svg, /offset="18%" stop-color="rgb\(140 140 255\)"/);
  assert.match(svg, /offset="36%" stop-color="rgb\(71 71 179\)"/);
  assert.match(svg, /offset="50%" stop-color="rgb\(51 51 128\)"/);
  assert.match(svg, /offset="100%" stop-color="black"/);
  assert.match(svg, /<ellipse[^>]+fill="url\(#tikzkit-[\da-f]{16}-tikz-ball-rgb-102-102-255\)"/);
});

test("includes circular node boxes in the SVG viewBox bounds", () => {
  const svg = renderSvg({
    items: [
      {
        type: "nodeBox",
        shape: "circle",
        x: 0,
        y: 2,
        width: 0.5,
        height: 0.5,
        style: { stroke: "black", fill: "white", lineWidth: 1 }
      }
    ],
    coordinates: {}
  });

  assert.match(svg, /viewBox="-35\.5 -235\.5 71 71"/);
  assert.doesNotMatch(svg, /viewBox="-10 -110 120 120"/);
});
