import assert from "node:assert/strict";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";

function render(body) {
  const { ir, diagnostics } = tikzToSvg(String.raw`\begin{circuitikz}[american,thick]
    ${body}
    \end{circuitikz}`);
  assert.deepEqual(diagnostics, []);
  return ir.items;
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 0.0001, `${actual} != ${expected} cm`);
}

test("csI uses the actual scaled diamond contact and the target to locate its currarrow", () => {
  const items = render(String.raw`\ctikzset{csources/scale=1.2}
    \draw (0,1) to[csI=$g i_x$] (3,1);`);
  const head = items.find(item => item.subtype === "circuitikz-current-arrow");
  const tip = head.commands.reduce((p,q) => q.x > p.x ? q : p);
  const origin = (1.5 + 0.49 * 1.2 + 3) / 2;
  close(tip.x, origin + 1.4/16);
  close(tip.y, 1);
  const label = items.find(item => item.text === "$g i_x$");
  close(label.x, origin);
  // CircuitikZ 1.8.3: Xcurrent.center is at 2389150sp, including half
  // the thick path's pen in the south anchor of the unpainted text node.
  close(label.y, 2389150 / 65536 / (72.27 / 2.54));
});

test("current key order chooses the lead independently from arrow direction", () => {
  for (const [key, before, sign] of [
    ["i>^", true, 1], ["i^>", false, 1], ["i<_", true, -1], ["i_<", false, -1]
  ]) {
    const items = render(String.raw`\ctikzset{current/distance=.25,current arrow scale=8}
      \draw (0,0) to[R,${key}=$i$] (4,0);`);
    const path = items.find(item => item.subtype === "circuitikz-current-arrow").commands;
    // R's contact is 0.56 cm from its center, independently of the lead length.
    const origin = (before ? 0 : 2.56) + 1.44 / 4;
    const tip = path.reduce((p,q) => sign*q.x > sign*p.x ? q : p);
    close(tip.x, origin + sign * 1.4/8);
    close(tip.y, 0);
    const label = items.find(item => item.text === "$i$");
    close(label.x, origin);
    assert.equal(label.y > 0, key.includes("^"));
  }
});

test("a short interpolates along the whole wire; disabling its symbol keeps the label", () => {
  const items = render(String.raw`\ctikzset{current/distance=.25}
    \draw (0,0) to[short,i=$I$] (0,4);
    \draw (2,0) to[short,i=$J$,circuitikz/no i symbols] (2,4);`);
  const arrows = items.filter(item => item.subtype === "circuitikz-current-arrow");
  assert.equal(arrows.length, 1);
  close(Math.max(...arrows[0].commands.map(p => p.y ?? -Infinity)), 1 + 1.4/16);
  for (const text of ["$I$", "$J$"]) close(items.find(item => item.text === text).y, 1);
});
