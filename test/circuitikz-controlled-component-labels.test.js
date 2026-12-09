import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { TIKZ_UNIT } from "../src/tikz/metrics.js";
import { nativeMathGroups } from "./helpers/native-math-svg.js";

// Original pdfLaTeX fixtures: first glyph's baseline origin minus the
// labeled diamond's center, in PDF bp, converted to a y-up frame.
const oracles = [
  ["controlled-sources", [["μvx", 5, 1.5, -35.7930, -2.1452], ["βix", 7.5, 1.5, -34.5551, -2.1452]]],
  ["controlled-sinusoidal-sources", [["μvx", 1.5, 0, -7.9242, 21.5520]]]
];
for (const [name, labels] of oracles) {
  test(name + ": ordinary label glyph origins match MacTeX", () => {
    const tex = readFileSync(new URL("./fixtures/examples/circuitikz/" + name + ".tex", import.meta.url), "utf8");
    const { svg, diagnostics } = tikzToSvg(tex);
    assert.deepEqual(diagnostics, []);
    const groups = nativeMathGroups(svg);
    for (const [text, cx, cy, x, y] of labels) {
      const group = groups.find(g => g.text === text);
      assert.ok(group, text);
      const dx = (group.x / TIKZ_UNIT - cx) * 72 / 2.54;
      const dy = (-group.y / TIKZ_UNIT - cy) * 72 / 2.54;
      assert.ok(Math.abs(dx - x) < .005 && Math.abs(dy - y) < .005,
        text + ": expected " + [x, y] + " bp, got " + [dx, dy]);
    }
  });
}
