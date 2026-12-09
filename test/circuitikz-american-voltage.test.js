import assert from "node:assert/strict";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { layoutNativeMath } from "../src/tex/mathBox.js";

const plus = "$+$", minus = String.raw`$\vphantom{+}-$`;
const close = (a, b) => assert.ok(Math.abs(a - b) < .0002, `${a} != ${b}`);
function nodes(body, pkg = "") {
  const source = String.raw`\usepackage${pkg}{circuitikz}
    \begin{circuitikz}[american,thick]${body}\end{circuitikz}`;
  const result = tikzToSvg(source);
  assert.deepEqual(result.diagnostics, []);
  return result.ir.items.filter(item => item.type === "textNode");
}

test("phantom signs retain the TeX box dimensions, not the phantom's ink", () => {
  const p = layoutNativeMath("+"), m = layoutNativeMath("-");
  const v = layoutNativeMath(String.raw`\vphantom{+}-`);
  assert.ok(v);
  close(v.width, m.width); close(v.height, p.height); close(v.depth, p.depth);
  assert.deepEqual(v.items, m.items);
  const word = layoutNativeMath("xy");
  for (const [macro, dims] of [["phantom", [word.width, word.height, word.depth]],
    ["hphantom", [word.width, 0, 0]], ["vphantom", [0, word.height, word.depth]]]) {
    const b = layoutNativeMath("\\" + macro + "{xy}");
    assert.deepEqual([b.width, b.height, b.depth], dims);
    assert.deepEqual(b.items, []);
  }
});

test("American csV puts text-style math signs at the saved 120/60 degree border", () => {
  const items = nodes(String.raw`\ctikzset{csources/scale=1.2}
    \draw (0,2) to[csV=$g v_x$] (3,2);`);
  const p = items.find(x => x.text === plus), m = items.find(x => x.text === minus);
  assert.ok(p && m);
  const offset = .49 * 1.2 * 1.1 * 1.2;
  close(p.x, 1.5 - offset / Math.sqrt(3)); close(m.x, 1.5 + offset / Math.sqrt(3));
  close(p.y, 2 + offset); close(m.y, p.y);
});

test("EF mode reverses the external sine-source signs; disabling them preserves its label", () => {
  const items = nodes(String.raw`\draw (0,0) to[sV=$U$] (3,0);
    \draw (0,2) to[sV=$W$,circuitikz/no v symbols] (3,2);`, "[EFvoltages]");
  assert.equal(items.filter(x => x.text === plus || x.text === minus).length, 2);
  assert.ok(items.find(x => x.text === plus).x > 1.5);
  for (const text of ["$U$", "$W$"]) assert.ok(items.some(x => x.text === text));
});

test("passive voltage uses the local lead gap and does not leak a suppressed capacitor's signs", () => {
  const items = nodes("\\draw (0,0) to[R,v=$U$,circuitikz/voltage/distance from line=.2] (3,0);"
    + "\\draw (0,2) to[C,v=$W$,no v symbols] (3,2);"
    + "\\draw (0,4) to[R,v=$V$] (3,4);");
  const signs = items.filter(n => n.text === plus || n.text === minus);
  assert.equal(signs.length, 4);
  const [first, last] = signs.filter(n => n.text === plus);
  close(first.x, 14.61758 / (72.27 / 2.54));
  close(last.x, first.x);
  close((last.y - 4) - first.y, 1.4 * (.2 - .08));
  assert.ok(items.some(n => n.text === "$W$"));
});

test("standalone circuit quantities retain the siunitx thin space and upright unit", () => {
  const items = nodes(String.raw`\draw (0,0) to[R=2<\ohm>,v=84<\volt>] (3,0)
    to[V<=$\SI{5}{\volt}$] (0,2);`, "[siunitx,RPvoltages]");
  // Full 10pt boxes from the native basic-bipoles labels, not ink widths.
  for (const [tex, width] of [[String.raw`2\,\Omega`, 13.8889],
    [String.raw`84\,\mathrm{V}`, 19.3056], [String.raw`5\,\mathrm{V}`, 14.3056]]) {
    assert.ok(items.some(item => item.text === "$" + tex + "$"));
    close(layoutNativeMath(tex).width, width);
  }
});
