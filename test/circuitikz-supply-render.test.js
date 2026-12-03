import assert from "node:assert/strict";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";

test("opposite supply nodes finish their feed wires and put the voltage outside the chevron", () => {
  const { ir, diagnostics } = tikzToSvg(String.raw`\begin{circuitikz}
    \draw (0,0) -- ++(0,1) node[vcc] (P) {$V_{CC}$};
    \draw (1,1) -- ++(0,-1) node[vee] (N) {$-5$};
  \end{circuitikz}`);
  assert.deepEqual(diagnostics, []);
  for (const [kind, name, terminal, sign, label] of [
    ["vcc", "P", { x: 0, y: 1 }, 1, "$V_{CC}$"], ["vee", "N", { x: 1, y: 0 }, -1, "$-5$"]
  ]) {
    const head = ir.items.find(item => item.subtype === "circuitikz-" + kind);
    const lead = ir.items.find(item => item.subtype === "circuitikz-" + kind + "-lead");
    assert.ok(head && lead, kind + " must paint a head and shaft");
    assert.deepEqual(ir.coordinates[name + ".center"], terminal);
    assert.deepEqual(lead.commands[0], { type: "moveTo", ...terminal });
    assert.equal(lead.commands[1].y, head.commands[1].y);
    assert.equal(head.style.lineWidth, 2 * lead.style.lineWidth);
    const text = ir.items.find(item => item.type === "textNode" && item.text === label);
    assert.ok(text && sign * (text.y - head.commands[1].y) > 0, kind + " label outside head");
    // TeX halves the box width in integer scaled points for the left anchor.
    assert.ok(Math.abs(text.x - terminal.x) < 2.54 / 72.27 / 65536);
  }
});

test("a reflected and sheared supply transforms the original CM box about its painted centre", () => {
  const { ir, svg, diagnostics } = tikzToSvg(String.raw`\begin{circuitikz}
    \node[vcc,cm={2,0,1,-1,(0,0)},anchor=text] (A) at (1,2) {Ag};
  \end{circuitikz}`, { unit: 100, margin: 0 });
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(ir.coordinates["A.text"], { x: 1, y: 2 });
  const text = ir.items.find(item => item.type === "textNode");
  assert.equal(text.font.sizePt, 10, "shape scaling must not select another optical design size");
  const group = svg.match(/<g transform="matrix\(([^)]+)\)"><g[^>]*aria-label="Ag"/);
  assert.ok(group, "one affine group around the rendered glyphs");
  const matrix = group[1].split(" ").map(Number), [a,b,c,d,e,f] = matrix;
  assert.deepEqual(matrix.slice(0, 4), [2, 0, -1, -1]);
  const x = 100 * text.x, y = -100 * text.y;
  assert.ok(Math.abs(a*x+c*y+e-x) < 1e-5 && Math.abs(b*x+d*y+f-y) < 1e-5);
});
