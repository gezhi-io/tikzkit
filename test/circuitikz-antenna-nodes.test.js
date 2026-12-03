import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";

const tex = String.raw;
const ptPerCm = 72.27 / 2.54;
const header = tex`\documentclass{article}\usepackage{circuitikz}`;
const picture = body => tex`\begin{circuitikz}${body}\end{circuitikz}`;
const render = body => tikzToSvg(header + picture(body), { unit: 100, margin: 0 });

test("a feed wire reaches the antenna terminal, not the outline or the wave anchor", () => {
  const { ir, diagnostics } = render(tex`\draw (0,-1) -- (0,0) node[bareTXantenna] (T) {Tx};
    \node[bareRXantenna] (R) at (5,0) {Rx};
    \draw[red] (T.waves) -- (R.waves);
    \draw[blue] (R) -- (5,-1);`);
  assert.deepEqual(diagnostics, []);
  const wire = ink => ir.items.find(i => i.type === "path" && i.style.stroke === ink);
  assert.ok(ir.coordinates["T.waves"] && ir.coordinates["R.waves"]);
  assert.ok(ir.coordinates["T.waves"].x > ir.coordinates["T.east"].x);
  assert.ok(ir.coordinates["R.waves"].x < ir.coordinates["R.west"].x);
  assert.deepEqual(wire("red").commands, [
    { type: "moveTo", ...ir.coordinates["T.waves"] }, { type: "lineTo", ...ir.coordinates["R.waves"] }
  ]);
  assert.deepEqual(wire("blue").commands[0], { type: "moveTo", x: 5, y: 0 });
});

test("the local radio-wave clip intersects an enclosing clip and does not clip the next path", () => {
  const { ir, svg, diagnostics } = render(tex`\begin{scope}
    \clip (-1,-1) rectangle (2,2);
    \node[bareTXantenna] at (0,0) {};
    \draw[red] (0,0) -- (3,0);
    \end{scope}\draw[blue] (0,0) -- (-2,0);`);
  assert.deepEqual(diagnostics, []);
  const wave = ir.items.find(i => i.scopeClips?.length === 2);
  assert.ok(wave, "the clipped circles must survive both clip scopes");
  assert.equal(wave.commands.filter(c => c.type === "moveTo").length, 6);
  const red = ir.items.find(i => i.style?.stroke === "red");
  assert.deepEqual(red.scopeClips, wave.scopeClips.slice(0, 1));
  assert.equal(ir.items.find(i => i.style?.stroke === "blue").scopeClips?.length ?? 0, 0);
  assert.equal((svg.match(/<clipPath\b/g) ?? []).length, 2);
});

test("reusing an antenna name removes its saved wave and top anchors", () => {
  const { ir } = render(tex`\node[bareRXantenna] (N) {};\node[ground] (N) at (2,1) {};`);
  assert.deepEqual(ir.coordinates["N.center"], { x: 2, y: 1 });
  assert.equal(ir.coordinates["N.waves"], undefined);
  assert.equal(ir.coordinates["N.top"], undefined);
});

test("a path that establishes a clip and places an inline receiver applies both clips", () => {
  const { ir, diagnostics } = render(tex`\clip (-1,-1) rectangle (2,1) (0,0) node[bareRXantenna] {};`);
  assert.deepEqual(diagnostics, []);
  const waves = ir.items.find(i => i.scopeClips?.length === 2);
  assert.ok(waves && waves.commands.filter(c => c.type === "moveTo").length === 6);
});

const cases = [
  ["bare", tex`\node[bareantenna] (A) at (0,0) {Ag};`],
  ["din", tex`\draw[thick] (-1,0) -- (0,0) node[dinantenna] (A) {RF};`],
  ["tx", tex`\node[bareTXantenna] (A) {Transmitter};`],
  ["rx", tex`\node[bareRXantenna,rotate=90,anchor=waves] (A) at (1,-1) {Rx};`],
  ["legacy", tex`\node[antenna,anchor=text] (A) at (1,1) {Ag};`],
  ["legacytx", tex`\ctikzset{monopoles/txantenna/width=.19,RF/scale=1.4}
    \node[txantenna,rotate=90] (A) at (1,0) {};`],
  ["legacyrx", tex`\node[rxantenna,xscale=-1,line width=1.3pt] (A) at (1,0) {Rx};`]
];
const compass = ["center", "north", "east", "south", "west", "north east", "south west", "text"];
const near = (a, b, label) => {
  assert.equal(a.length, b.length, label);
  a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < .006, `${label} [${i}]: ${x} vs ${b[i]} TeX pt`));
};

test("installed Circuitikz: all seven terminal, label and compass positions and natural picture bounds", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1"
}, async t => {
  const dir = mkdtempSync(join(tmpdir(), "tikzkit-antenna-nodes-"));
  try {
    const anchors = id => [...compass, ...(["bare", "din", "tx", "rx"].includes(id) ? ["top", "bottom", "left", "right"] : []),
      ...(["tx", "rx"].includes(id) ? ["waves"] : [])];
    const inputs = cases.map(([id, body]) => picture(body + tex`
      \immediate\write\trace{BOX ${id} \the\pgf@picminx\space\the\pgf@picminy\space\the\pgf@picmaxx\space\the\pgf@picmaxy}
      \begingroup\pgftransformreset
      \foreach \a in {${anchors(id).join(",")}}{\pgf@process{\pgfpointanchor{A}{\a}}%
        \immediate\write\trace{${id}|\a|\the\pgf@x\space\the\pgf@y}}
      \endgroup`));
    writeFileSync(join(dir, "probes.tex"), header + tex`\makeatletter
      \newwrite\trace\immediate\openout\trace=antenna.trace\begin{document}` +
      inputs.join("\n") + tex`\end{document}`);
    execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex",
      ["-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", "probes.tex"], { cwd: dir, timeout: 30000 });
    const trace = readFileSync(join(dir, "antenna.trace"), "utf8").trim().split(/\r?\n/);
    const points = value => value.trim().split(/\s+/).map(parseFloat);
    for (const [id, body] of cases) await t.test(id, () => {
      const { svg, ir, diagnostics } = render(body);
      assert.deepEqual(diagnostics, [], id);
      const [x, y, w, h] = svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
      const box = trace.find(line => line.startsWith(`BOX ${id} `));
      near([x, -y-h, x+w, -y].map(v => v * ptPerCm / 100), points(box.split(" ").slice(2).join(" ")), id + " picture");
      for (const name of anchors(id)) {
        const a = ir.coordinates["A." + name];
        assert.ok(a, id + "." + name);
        near([a.x*ptPerCm, a.y*ptPerCm], points(trace.find(s => s.startsWith(id + "|" + name + "|")).split("|")[2]), id + "." + name);
      }
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
