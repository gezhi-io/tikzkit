import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { layoutNativeMath } from "../src/tex/mathBox.js";
import { layoutNativeTextRun } from "../src/tex/textBox.js";

const ptPerCm = 72.27 / 2.54;
const source = readFileSync(new URL("./fixtures/examples/pgfplots/pgfplotstable-sci-superscript.tex", import.meta.url), "utf8");
const close = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `expected ${a} within 0.01 TeX pt of ${b}`);
const box = text => text.startsWith("$") ? layoutNativeMath(text.slice(1, -1)) : layoutNativeTextRun({ text });
const baseline = item => item.y * ptPerCm - (box(item.text).height - box(item.text).depth) / 2;

test("a wide spanning header leaves the mantissa/exponent join fixed and uses a common row baseline", () => {
  const { ir, diagnostics } = tikzToSvg(source);
  assert.deepEqual(diagnostics, []);
  const header = ir.items.find(i => i.text === "Superscript align");
  const headLeft = header.x * ptPerCm - box(header.text).width / 2;
  const leading = ir.items.filter(i => i.subtype === "tabular-scientific-leading");
  const trailing = ir.items.filter(i => i.subtype === "tabular-scientific-trailing");
  assert.equal(leading.length, 5);
  assert.equal(trailing.length, 5);
  for (const [i, val] of leading.entries()) {
    close(val.x * ptPerCm, headLeft + box("$1.00$").width);
    close(trailing[i].x * ptPerCm, val.x * ptPerCm);
    close(baseline(val), baseline(trailing[i]));
    close(baseline(header) - baseline(val), (i + 1) * 12);
  }
});

test("superscript fixture matches pdfLaTeX page size and first numeric row glyph origins", () => {
  const { ir, svg } = tikzToSvg(source);
  // Original standalone PDF, in PostScript points measured from the page corner.
  const [width, height] = svg.match(/width="([\d.]+)pt" height="([\d.]+)pt"/).slice(1).map(Number);
  close(width, 195.047);
  close(height, 75.716);
  const toBp = pt => pt * 72 / 72.27;
  for (const [subtype, expectedX, expectedY] of [
    ["tabular-scientific-leading", 113.076, 22.316],
    ["tabular-scientific-trailing", 130.788, 18.701],
  ]) {
    const item = ir.items.find(i => i.subtype === subtype);
    const hbox = box(item.text);
    const first = hbox.items[0];
    const x = item.x * ptPerCm - (item.svgTextAnchor === "end" ? hbox.width : 0);
    close(toBp(2 + x + first.x), expectedX);
    close(toBp(2 - baseline(item) + first.y), expectedY);
  }
});

test("the widest mantissa and exponent can come from different rows; header alignment cannot move the digits", () => {
  for (const align of ["l", "c", "r"]) {
    const variant = source.replace("sci sep align}", "sci sep align=" + align + "}")
      .replace("Superscript align", "N")
      .replace("D 1 1", "D 1 -123.4");
    const { ir, diagnostics } = tikzToSvg(variant);
    assert.deepEqual(diagnostics, []);
    const header = ir.items.find(i => i.text === "N");
    const leading = ir.items.filter(i => i.subtype === "tabular-scientific-leading");
    const trailing = ir.items.filter(i => i.subtype === "tabular-scientific-trailing");
    assert.equal(leading.length, 5);
    const join = leading[0].x * ptPerCm;
    const left = join - Math.max(...leading.map(i => box(i.text).width));
    const right = join + Math.max(...trailing.map(i => box(i.text).width));
    assert.equal(header.svgTextAnchor, { l: "start", c: "middle", r: "end" }[align]);
    close(header.x * ptPerCm, { l: left, c: (left + right) / 2, r: right }[align]);
  }
});
