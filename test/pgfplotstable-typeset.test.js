import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { parseTikz, tikzToSvg } from "../src/index.js";
import { preprocessTikzSource } from "../src/frontend/latex-shell.js";
import { assertNativeText, nativeMathGroups } from "./helpers/native-math-svg.js";

const SOURCE = readFileSync(
  new URL("./fixtures/examples/pgfplots/pgfplotstable-inline-typeset.tex", import.meta.url),
  "utf8"
);
const NUMBER_FORMAT_SOURCE = readFileSync(
  new URL("./fixtures/examples/pgfplots/pgfplotstable-number-formats.tex", import.meta.url),
  "utf8"
);
const DECIMAL_ALIGNMENT_SOURCE = readFileSync(
  new URL("./fixtures/examples/pgfplots/pgfplotstable-dec-sep-align.tex", import.meta.url),
  "utf8"
);
const SCIENTIFIC_ALIGNMENT_SOURCE = readFileSync(
  new URL("./fixtures/examples/pgfplots/pgfplotstable-sci-sep-align.tex", import.meta.url),
  "utf8"
);
const SCIENTIFIC_SUBSCRIPT_SOURCE = readFileSync(
  new URL("./fixtures/examples/pgfplots/pgfplotstable-sci-subscript.tex", import.meta.url),
  "utf8"
);
const SCIENTIFIC_SUPERSCRIPT_SOURCE = readFileSync(
  new URL("./fixtures/examples/pgfplots/pgfplotstable-sci-superscript.tex", import.meta.url),
  "utf8"
);
const SCIENTIFIC_GENERIC_SOURCE = readFileSync(
  new URL("./fixtures/examples/pgfplots/pgfplotstable-sci-generic.tex", import.meta.url),
  "utf8"
);

test("lowers pgfplotstable typeset into a measured text table", () => {
  const parsed = parseTikz(SOURCE);
  const result = tikzToSvg(SOURCE, { mathRenderer: "svg-text" });
  const text = result.ir.items.filter((item) => item.subtype === "tabular-text");

  assert.deepEqual(parsed.diagnostics, []);
  assert.equal(parsed.ast.tabularLayouts.length, 1);
  assert.deepEqual(parsed.ast.tabularLayouts[0].columns.map((column) => column.align), ["c", "c"]);
  assert.deepEqual(parsed.ast.tabularLayouts[0].rows.map((row) => row.cells.map((cell) => cell.text)), [
    ["Year", "Vehicles"],
    ["2,021", "642"],
    ["2,022", "904"],
    ["2,023", "1,402"]
  ]);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(text.map((item) => item.text), ["Year", "Vehicles", "2,021", "642", "2,022", "904", "2,023", "1,402"]);
  // The table's 82.34pt by 47.81pt TeX layout box plus the source's 2pt
  // standalone border on every edge keeps the SVG crop at 86.34pt by 51.81pt.
  const dimensions = result.svg.match(/width="([\d.]+)pt" height="([\d.]+)pt"/).slice(1);
  assert.deepEqual(dimensions.map(value => Number(Number(value).toFixed(2))), [86.34, 51.81]);
  assert.ok(!result.svg.includes("pgfplotstabletypeset"));
});

test("supports inline comma-separated pgfplotstable data with selected columns", () => {
  const result = tikzToSvg(String.raw`\documentclass{standalone}
\usepackage{pgfplotstable}
\begin{document}
\pgfplotstabletypeset[col sep=comma,columns={name,value}]{
name,value,discard
A,12,first
B,24,second
}
\end{document}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(
    result.ir.items.filter((item) => item.subtype === "tabular-text").map((item) => item.text),
    ["name", "value", "A", "12", "B", "24"]
  );
});

test("formats per-column fixed and scientific pgfplotstable values", () => {
  const result = tikzToSvg(NUMBER_FORMAT_SOURCE, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(
    result.ir.items.filter((item) => item.subtype === "tabular-text").map((item) => item.text),
    [
      "DoF", "Fixed", "Scientific",
      "4", "0.250", String.raw`$2.50\cdot 10^{-1}$`,
      "1,024", "0.063", String.raw`$1.56\cdot 10^{-2}$`,
      "1,048,576", "0.001", String.raw`$9.54\cdot 10^{-7}$`
    ]
  );
  for (const text of ["2.50\u00b710\u22121", "1.56\u00b710\u22122", "9.54\u00b710\u22127"]) {
    const group = assertNativeText(result.svg, text);
    const dot = group.glyphs.find(glyph => glyph.text === "\u00b7");
    assert.equal(dot.family, "TikZKitCMSY10");
    const exponent = group.glyphs.slice(-2);
    assert.ok(exponent.every(glyph => glyph.size === 7 && glyph.y < dot.y));
  }
});

test("uses comma decimal and period thousands separators for fixed tables", () => {
  const result = tikzToSvg(String.raw`\documentclass{standalone}
\usepackage{pgfplotstable}
\begin{document}
\pgfplotstabletypeset[
  columns={value},
  columns/value/.style={fixed,fixed zerofill,precision=2,use comma}
]{
value
1234.5
}
\end{document}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(
    result.ir.items.filter((item) => item.subtype === "tabular-text").map((item) => item.text),
    ["value", "1.234,50"]
  );
});

test("aligns supported fixed pgfplotstable values on one decimal anchor", () => {
  const result = tikzToSvg(DECIMAL_ALIGNMENT_SOURCE, { mathRenderer: "svg-text" });
  const leading = result.ir.items.filter((item) => item.subtype === "tabular-decimal-leading");
  const trailing = result.ir.items.filter((item) => item.subtype === "tabular-decimal-trailing");

  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(leading.map((item) => item.text), ["$1$", "$12$", "$123$"]);
  assert.deepEqual(trailing.map((item) => item.text), ["$.20$", "$.34$", "$.40$"]);
  assert.ok(leading.every((item) => item.x === leading[0].x));
  assert.ok(trailing.every((item) => item.x === trailing[0].x));
  assert.ok(leading.every((item, index) => item.x === trailing[index].x));
  const groups = nativeMathGroups(result.svg);
  assert.deepEqual(groups.map(group => group.text), ["1", ".20", "12", ".34", "123", ".40"]);
  leading.forEach((item, index) => {
    const left = groups[2 * index], right = groups[2 * index + 1];
    for (const glyph of [...left.glyphs, ...right.glyphs]) {
      assert.equal(glyph.family, glyph.text === "." ? "TikZKitCMMI10" : "TikZKitCMR10");
    }
    // CMR10 digits each advance 5.00002pt. Native paint must end/start
    // at the shared decimal anchor, regardless of SVG serialization.
    assert.ok(Math.abs(left.x + left.text.length * 5.00002 * left.scale - item.x * 100) < .001);
    assert.ok(Math.abs(right.x - item.x * 100) < .001);
    assert.ok(Math.abs(left.y - right.y) < .001);
  });
});

test("aligns supported pgfplotstable scientific exponents on one shared anchor", () => {
  const result = tikzToSvg(SCIENTIFIC_ALIGNMENT_SOURCE, { mathRenderer: "svg-text" });
  const leading = result.ir.items.filter((item) => item.subtype === "tabular-scientific-leading");
  const trailing = result.ir.items.filter((item) => item.subtype === "tabular-scientific-trailing");

  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(leading.map((item) => item.text), ["$1$", "$9.8$", "$1.23$", "$1$"]);
  assert.deepEqual(trailing.map((item) => item.text), ["$\\cdot 10^{-3}$", "$\\cdot 10^{-2}$", "$\\cdot 10^{2}$", "$\\cdot 10^{0}$"]);
  assert.ok(leading.every((item) => item.x === leading[0].x));
  assert.ok(trailing.every((item) => item.x === trailing[0].x));
  assert.ok(trailing.every((item) => item.x === leading[0].x));
  const groups = nativeMathGroups(result.svg);
  assert.deepEqual(groups.map(group => group.text), ["1", "\u00b710\u22123", "9.8", "\u00b710\u22122", "1.23", "\u00b7102", "1", "\u00b7100"]);
  // Native mantissa advances from compact-math-renderer-metrics.tex, in TeX pt.
  const widths = [5.00002, 12.77782, 17.77783, 5.00002];
  leading.forEach((item, index) => {
    const mantissa = groups[2 * index];
    const exponent = groups[2 * index + 1];
    const anchor = item.x * 100;
    const rightEdge = mantissa.x + widths[index] * mantissa.scale;
    assert.ok(Math.abs(rightEdge - anchor) < 0.001, "native mantissa ends at the shared anchor");
    assert.ok(Math.abs(exponent.x - anchor) < 0.001, "native exponent fragment starts at the shared anchor");
    assert.equal(mantissa.scale, exponent.scale);
    for (const glyph of mantissa.glyphs) {
      // fontmath.ltx declares the decimal point in letters, slot 3A.
      assert.equal(glyph.family, glyph.text === "." ? "TikZKitCMMI10" : "TikZKitCMR10");
      assert.equal(glyph.size, 10);
    }
    assert.equal(exponent.glyphs[0].family, "TikZKitCMSY10");
    assert.ok(exponent.glyphs.slice(3).every(glyph => glyph.size === 7 && glyph.y < 0));
  });
});

for (const [label, operator, source] of [
  ["Subscript", "_", SCIENTIFIC_SUBSCRIPT_SOURCE],
  ["Superscript", "^", SCIENTIFIC_SUPERSCRIPT_SOURCE]
]) {
  test(`splits the aligned pgfplotstable ${label.toLowerCase()} but keeps its plain column intact`, () => {
    const { ir, diagnostics } = tikzToSvg(source, { mathRenderer: "svg-text" });
    const texts = subtype => ir.items.filter(item => item.subtype === subtype).map(item => item.text);
    const mantissas = ["1.00", "9.80", "1.23", "1.00", "0.00"];
    const scripts = [-3, -2, 2, 0, 0].map(exp => `${operator}{${exp}}`);
    assert.deepEqual(diagnostics, []);
    assert.deepEqual(texts("tabular-text"), ["Sample", label, label + " align",
      ...mantissas.flatMap((m, i) => ["ABCDE"[i], `$${m}${scripts[i]}$`])]);
    assert.deepEqual(texts("tabular-scientific-leading"), mantissas.map(m => `$${m}$`));
    assert.deepEqual(texts("tabular-scientific-trailing"), scripts.map(s => `$${s}$`));
  });
}

test("keeps the empty exponent printed by native sci generic column styles", () => {
  const { ir, diagnostics } = tikzToSvg(SCIENTIFIC_GENERIC_SOURCE, { mathRenderer: "svg-text" });
  const texts = subtype => ir.items.filter(item => item.subtype === subtype).map(item => item.text);
  const suffix = String.raw`\,\times\,10^{}`;
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(texts("tabular-text"), [
    "Sample", "Generic", "Unit mantissa false", "Generic align",
    "A", `$1.00${suffix}$`, "$10^{}$",
    "B", `$1.23${suffix}$`, `$1.23${suffix}$`,
    "C", `$1.00${suffix}$`, "$10^{}$",
    "D", `$0.00${suffix}$`, `$0.00${suffix}$`,
    "E", `$-1.00${suffix}$`, "$-10^{}$"
  ]);
  assert.deepEqual(texts("tabular-scientific-leading"), ["$1.00$", "$1.23$", "$1.00$", "$0.00$", "$-1.00$"]);
  assert.deepEqual(texts("tabular-scientific-trailing"), Array(5).fill(`$${suffix}$`));
});

function loweredTable(source) {
  const lowered = preprocessTikzSource(source);
  assert.deepEqual(lowered.diagnostics, []);
  return lowered.source.match(/\\begin\{tabular\}[\s\S]*?\\end\{tabular\}/)[0];
}

test("sci generic binds direct #1 and nested ##1 to the exponent, not a column argument", () => {
  // Fully qualified keys exercise PGF directly, without pgfkeys' search-also fallback.
  const table = loweredTable(String.raw`\pgfplotstabletypeset[
    sci,sci sep align=r,/pgf/number format/sci generic={mantissa sep={\times},exponent={10^{#1}}},
    columns/doubled/.style={/pgf/number format/sci generic={mantissa sep={\times},exponent={10^{##1}}}},
    columns/single/.style={/pgf/number format/sci generic={mantissa sep={\times},exponent={10^{#1}}}}
  ]{
direct doubled single
0.001 0.001 0.001
123 123 123
}`);
  assert.equal(table, String.raw`\begin{tabular}{\tikzkitpair{r}\tikzkitpair{r}\tikzkitpair{r}}
direct & doubled & single\\
\tikzkitscifrag{1}{\times10^{-3}} & \tikzkitscifrag{1}{\times10^{-3}} & \tikzkitscifrag{1}{\times10^{}}\\
\tikzkitscifrag{1.23}{\times10^{2}} & \tikzkitscifrag{1.23}{\times10^{2}} & \tikzkitscifrag{1.23}{\times10^{}}
\end{tabular}`);
});

test("paired numeric columns protect math commas and preserve empty right fragments", () => {
  const source = String.raw`\pgfplotstabletypeset[
    columns/a/.style={fixed,dec sep align=r},
    columns/b/.style={fixed,use comma,dec sep align=l},
    columns/c/.style={sci,use comma,sci sep align},
    columns/d/.style={fixed,sci sep align},
    columns/e/.style={sci,sci E,sci sep align}
  ]{
a b c d e
1234.5 1234.5 1234.5 1234.5 .0025
12345 12345 12345 12345 12345
}`;
  assert.equal(loweredTable(source), String.raw`\begin{tabular}{\tikzkitpair{r}\tikzkitpair{l}\tikzkitpair{c}\tikzkitpair{c}\tikzkitpair{c}}
a & b & c & d & e\\
\tikzkitdecimal{1{,}234}{.5} & \tikzkitdecimal{1.234}{{,}5} & \tikzkitscifrag{1{,}23}{\cdot 10^{3}} & \tikzkitscifrag{1{,}234.5}{} & \tikzkitscifrag{2.5}{E{-}3}\\
\tikzkitdecimal{12{,}345}{} & \tikzkitdecimal{12.345}{} & \tikzkitscifrag{1{,}23}{\cdot 10^{4}} & \tikzkitscifrag{12{,}345}{} & \tikzkitscifrag{1.23}{E{+}4}
\end{tabular}`);
  const { svg, ir, diagnostics } = tikzToSvg(source, { mathRenderer: "svg-text" });
  assert.deepEqual(diagnostics, []);
  const groups = nativeMathGroups(svg);
  for (const text of ["1,234", ",5"]) {
    const { glyphs } = groups.find(group => group.text === text);
    const comma = glyphs.findIndex(glyph => glyph.text === ",");
    assert.equal(glyphs[comma].family, "TikZKitCMMI10");
    assert.ok(Math.abs(glyphs[comma + 1].x - glyphs[comma].x - 2.777786) < .001, "no punctuation glue");
  }
  const [fractional, , integer] = ir.items.filter(item => item.subtype === "tabular-decimal-leading");
  assert.equal(integer.text, "$12{,}345$");
  assert.equal(integer.x, fractional.x);
  const group = groups.find(group => group.text === "12,345");
  const width = group.glyphs.at(-1).x + 5.00002;
  assert.ok(Math.abs(group.x + width * group.scale - integer.x * 100) < .001);
});
