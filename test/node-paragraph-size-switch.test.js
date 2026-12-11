import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { nativePlainTextBox } from "../src/renderers/svg/plainTextNode.js";
import { normalizeTikzText } from "../src/tikz/text.js";
import { nativeMathGroups } from "./helpers/native-math-svg.js";

const near = (a, b, accuracy = .002) => assert.ok(Math.abs(a - b) < accuracy, a + " != " + b);
const layout = node => nativePlainTextBox(node, normalizeTikzText(node.text));

test("convolution caption uses native text-box dimensions and the explicit hyphen break", () => {
  const tex = readFileSync(new URL("./fixtures/examples/latex-examples/convolution-linear.tex", import.meta.url), "utf8");
  const r = tikzToSvg(tex);
  assert.deepEqual(r.diagnostics, []);
  const n = r.ir.items.find(n => n.text?.includes("Result of point-wise"));
  const box = layout(n);
  assert.ok(box, "fixed-width caption should be a native paragraph");
  // MacTeX pgfnodeparttextbox, TeX scaled points, against the original source.
  near(box.height, 546132 / 65536); near(box.depth, 939348 / 65536);
  assert.deepEqual(box.rows.map(r => r.baseline), [0, 12]);
  assert.deepEqual(box.rows.map(row => box.items.filter(g => g.type === "glyph" &&
    Math.abs(g.y - row.baseline) < .001).map(g => g.text).join("")),
    ["Resultofpoint-", "wisemultiplication"]);
  assert.ok(box.items.every(g => g.size === 12));

  const filter = layout(r.ir.items.find(n => n.text?.includes("Filter kernel")));
  assert.ok(filter);
  near(filter.height, 546132 / 65536); near(filter.depth, 817179 / 65536);
  const f = filter.items.find(g => g.text === "F" && g.style === "italic");
  const rel = filter.items.find(g => g.text === "∈"), real = filter.items.find(g => g.text === "R");
  assert.equal(real.family, "TikZKitMath_AMSCaps");
  // Glyph positions in the original PDF, relative to F to remove page glue.
  near((rel.x - f.x) * 72 / 72.27, 304.50256 - 287.31100, .02);
  near((real.x - f.x) * 72 / 72.27, 320.47470 - 287.31100, .02);
});

test("a body size switch preserves the enclosing paragraph registers across explicit rows", () => {
  const r = tikzToSvg(String.raw`\begin{tikzpicture}
    \node[text width=4cm,align=center] at (0,0) {\large A B\\C D};
    \node[text width=4cm,align=center,font=\large] at (5,0) {A B\\C D};
    \end{tikzpicture}`);
  const [body, option] = r.ir.items.filter(i => i.type === "textNode").map(layout);
  assert.ok(body && option);
  assert.deepEqual(body.rows.map(r => r.baseline), [0, 12]);
  assert.deepEqual(option.rows.map(r => r.baseline), [0, 14]);
  assert.ok([...body.items, ...option.items].every(g => g.size === 12));
  assert.ok(body.rows[0].width < option.rows[0].width, "body change preserves 10pt spaceskip");
});

test("left, centered, and right caption lines distribute math glue as in the MacTeX PDF", () => {
  const source = readFileSync(new URL("./fixtures/native-caption-alignment.tex", import.meta.url), "utf8");
  const { ir, diagnostics } = tikzToSvg(source);
  assert.deepEqual(diagnostics, []);
  const nodes = ir.items.filter(n => n.type === "textNode");
  // Absolute PDF glyph origins (bp). All six text areas start at x=3.321bp.
  const origins = [
    [3.321, 15.850, 27.148], [37.847, 56.127, 73.175], [63.742, 86.337, 107.701],
    [3.321, 15.850, 27.148], [38.598, 56.124, 72.431], [66.079, 87.503, 107.707]
  ];
  assert.equal(nodes.length, origins.length);
  for (const [i, n] of nodes.entries()) {
    const { items } = layout(n);
    assert.deepEqual(items.map(g => g.text), ["F", "\u2208", "R"]);
    for (const [j, glyph] of items.entries()) near(3.321 + glyph.x * 72 / 72.27, origins[i][j], .02);
  }
  for (const options of [{}, { mathRenderer: "svg-text" }]) {
    const { svg } = tikzToSvg(source, options);
    const [vx,, vw] = svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
    const bpPerUnit = Number(svg.match(/width="([\d.]+)pt"/)[1]) / vw;
    const groups = nativeMathGroups(svg);
    assert.equal(groups.length, origins.length);
    for (const [i, g] of groups.entries()) {
      assert.equal(g.text, "F\u2208R");
      for (const [j, glyph] of g.glyphs.entries()) near((g.x + g.scale * glyph.x - vx) * bpPerUnit, origins[i][j], .02);
    }
  }
});
