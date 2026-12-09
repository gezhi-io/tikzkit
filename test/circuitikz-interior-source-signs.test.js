import assert from "node:assert/strict";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { nativeMathGroups } from "./helpers/native-math-svg.js";

const plus = "$+$", minus = "$\\vphantom{+}-$";
const ptPerCm = 72.27 / 2.54, bpPerCm = 72 / 2.54;
const close = (a, b, tolerance = 0.00015) => assert.ok(Math.abs(a - b) < tolerance, a + " != " + b);
const rotation = node => ((node.rotation || 0) % 360 + 360) % 360;
function render(body, pkg = "", style = "american") {
  const result = tikzToSvg("\\usepackage" + pkg + "{circuitikz}\\begin{circuitikz}[" + style + "]\n" + body + "\n\\end{circuitikz}");
  assert.deepEqual(result.diagnostics, []);
  return { ...result, signs: result.ir.items.filter(i => i.type === "textNode" && [plus, minus].includes(i.text)) };
}
function pair(signs) {
  assert.equal(signs.length, 2);
  return [signs.find(n => n.text === plus), signs.find(n => n.text === minus)];
}

test("plain V and cV use the native math glyphs, side and PDF sign separation", () => {
  // MacTeX pdfLaTeX: along a 1.2-scaled, upward cV the CMR10 plus and
  // CMSY10 minus origins differ by 16.693bp and face left (180 degrees).
  const result = render("\\ctikzset{csources/scale=1.2}\\draw (0,0) to[cV] (0,3);");
  const [p, m] = pair(result.signs);
  close((m.y - p.y) * bpPerCm, 16.693, 0.002);
  close(p.x, 0); close(m.x, 0); close((m.y + p.y) / 2, 1.5);
  assert.equal(rotation(p), 180); assert.equal(rotation(m), 180);
  const groups = nativeMathGroups(result.svg);
  assert.deepEqual(groups.filter(g => g.text === "+" || g.text === "−").map(g => g.glyphs[0].family).sort(),
    ["TikZKitCMR10", "TikZKitCMSY10"]);
  // Leftward V< in basic-bipoles: plus towards the target in RP mode,
  // with 10.026bp between signs. Both PDF baselines face down.
  const [left, right] = pair(render("\\draw (2,0) to[V<=] (0,0);", "[RPvoltages]").signs);
  close((right.x - left.x) * bpPerCm, 10.026, 0.002);
  assert.equal(rotation(left), 270); assert.equal(rotation(right), 270);
});

test("label modifiers do not reverse the built-in polarity; convention and inversion do", () => {
  for (const [pkg, kind, inc] of [
    ["", "V<=", true], ["[EFvoltages]", "cV>=", true], ["[oldvoltagedirection]", "V", false],
    ["[RPvoltages]", "cV", false], ["", "V,invert", false], ["[RPvoltages]", "cV,invert", true]
  ]) {
    const [p, m] = pair(render("\\draw (0,0) to[" + kind + "] (3,0);", pkg).signs);
    assert.equal(p.x < m.x, inc, pkg + " " + kind);
  }
});

test("auto, straight and numeric sign rotation compose with the path angle", () => {
  for (const [angle, mode, expected] of [
    [45, "auto", 45], [47, "auto", 137], [133, "auto", 223], [135, "auto", 135],
    [90, "straight", 0], [-120, "straight", 0], [90, "30", 120], [-45, "30", 345]
  ]) {
    const [p, m] = pair(render("\\ctikzset{sources/symbol/sign rotation=" + mode + "}"
      + "\\draw (0,0) to[V] (" + angle + ":3);").signs);
    close(rotation(p), expected); close(rotation(m), expected);
    // Nondefault mode subtracts half TeX height, not half height + depth.
    close(Math.hypot(p.x - m.x, p.y - m.y) / 2, .7 * .42 - 5.83334 / (2 * ptPerCm));
  }
});

test("scoped source settings and local named styles affect only the chosen American symbol", () => {
  const result = render("\\tikzset{slanted/.style={cvsourceAM,circuitikz/sources/symbol/sign rotation=30}}"
    + "\\begin{scope}\\ctikzset{sources/symbol/sign rotation=straight,csources/scale=1.4,bipoles/vsourceam/margin=.8,bipoles/cvsourceam/margin=.1}"
    + "\\draw[red] (0,0) to[slanted] (0,2);\\end{scope}"
    + "\\draw (3,0) to[cvsourceAM] (3,2);\\draw (6,0) to[cvsourceEU] (6,2);", "", "european");
  const [p, m] = pair(result.signs.filter(n => n.x < 1));
  close(rotation(p), 120);
  close((m.y - p.y) / 2, .8 * .49 * 1.4 - 5.83334 / (2 * ptPerCm));
  assert.equal(p.style.fill, "red");
  const [q, r] = pair(result.signs.filter(n => n.x > 2));
  close(rotation(r), 180);
  close((r.y - q.y) / 2, .7 * .49 - (5.83334 + .83334) / (2 * ptPerCm));
});

test("the independent sign offset follows the source height, not the voltage label settings or wire length", () => {
  const { signs, svg } = render("\\ctikzset{bipoles/length=2cm,sources/scale=1.5,bipoles/vsourceam/height=.4,"
    + "no v symbols,voltage/american plus=X,voltage/american minus=Y}"
    + "\\draw (0,0) to[V] (5,0);", "", "american,font=\\tiny");
  const [p, m] = pair(signs);
  close((m.x - p.x) / 2, .7 * .6 - (5.83334 + .83334) / (2 * ptPerCm));
  // Native \pgftext in the shape does not execute TikZ's late label font.
  assert.equal(nativeMathGroups(svg).find(g => g.text === "+").glyphs[0].size, 10);
});
