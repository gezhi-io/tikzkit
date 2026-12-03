import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { tikzToSvg } from "../src/index.js";

const tex = String.raw;
const ptPerCm = 72.27 / 2.54;
const pen = "(10pt,12pt)";
const place = "(50pt,40pt)";
const end = "(90pt,12pt)";
const box = "inner sep=0pt,outer sep=0pt,minimum width=20pt,minimum height=12pt";
const figure = `node[${box}] (a) at ${place} {}`;
const draw = tex`\draw[red] ${pen}`;
const east = [60, 40, 110, 40], north = [50, 46, 50, 100];
const step = [10, 12, 15, 14], line = [10, 12, 90, 12];
// The edge tests the label border, turn observes the pen and outgoing tangent,
// and the last stroke measures the axis of the sloped node itself.
const timedWitness = tex`node[pos=.25,sloped,${box}] (q) {T} edge[blue] (110pt,12pt) -- ([turn]0:10pt);
  \draw[green] (q.center) -- (q.east);`;

// Literal TeX Live 2025 soft-path measurements: start, [two supports,] end in
// TeX pt. Red denotes the parent stroke in the native PDF; edges are separate.
const sample = (title, body, strokes, centers = {}) => ({ title, body, strokes, centers });
const cases = [
  sample("explicit named shape control",
    tex`\node[${box}] (a) at ${place} {}; \path (a) edge[blue] (110pt,40pt);`, [east]),
  sample("anonymous west-anchored node at an explicit position uses its opposite border",
    tex`${draw} node[${box},anchor=west] at ${place} {A}
      edge[blue] (110pt,40pt) -- +(5pt,2pt);`, [[70, 40, 110, 40], step]),
  sample("explicit-at coordinate changes the edge source but not its relative target or parent pen",
    tex`${draw} coordinate (q) at ${place} edge[blue] ++(100pt,28pt) -- +(5pt,2pt);`,
    [[50, 40, 110, 40], step], { q: [50, 40] }),
  sample("successive edges keep the original figure, not the edge-local label or first destination",
    tex`${draw} ${figure} edge[green] node[pos=.75,${box}] (label) {L} (110pt,40pt)
      edge[blue] (50pt,100pt) -- +(5pt,2pt);`, [east, north, step], { label: [97.5, 40] }),
  sample("a node written after the edge destination is a new outer figure at the pen",
    tex`${draw} ${figure} edge[green] (110pt,40pt) node[${box}] (b) {} edge[blue] (110pt,12pt);`,
    [east, [20, 12, 110, 12]], { b: [10, 12] }),
  sample("two relative edge targets use the saved base, distinct from both pen and figure",
    tex`${draw} +(12pt,4pt) ${figure} edge[green] ++(100pt,28pt)
      edge[blue] +(40pt,88pt) -- +(5pt,2pt);`, [east, north, [22, 16, 15, 14]]),
  sample("a line after an inline figure resets the origin to its endpoint",
    tex`${draw} ${figure} -- ${end} edge[blue] (110pt,12pt);`, [line, [90, 12, 110, 12]]),
  sample("a following explicit anchor coordinate switches away from automatic border clipping",
    tex`${draw} ${figure} edge[blue] (110pt,40pt) (a.west) edge[green] (120pt,40pt);`,
    [east, [40, 40, 120, 40]]),
  ...["node", "coordinate"].flatMap(kind => ["before", "after"].map(side => {
    const label = kind === "node" ? `node[pos=.25,${box}] (q) {Q}` : "coordinate[pos=.25] (q)";
    const segment = side === "before" ? `-- ${label} ${end}` : `-- ${end} ${label}`;
    return sample(`${kind} timed ${side} the line endpoint remains the next edge origin`,
      tex`${draw} ${segment} edge[blue] (110pt,12pt);`,
      [line, kind === "node" ? [40, 12, 110, 12] : [30, 12, 110, 12]], { q: [30, 12] });
  })),
  sample("the last of several pending path-timed figures wins",
    tex`${draw} -- node[pos=.25,${box}] (q) {Q} coordinate[pos=.75] (c) ${end} edge[blue] (110pt,12pt);`,
    [line, [70, 12, 110, 12]], { q: [30, 12], c: [70, 12] }),
  sample("absolute to draws from the pen; neither its endpoint nor its local label replaces the figure",
    tex`${draw} ${figure} to node[pos=.75,${box}] (label) {L} ${end} edge[blue] (110pt,40pt);`,
    [line, east], { label: [70, 12] }),
  sample("a timed node outside to with no prior timer lands at picture origin",
    tex`${draw} ${figure} to ${end} node[pos=.25,${box}] (q) {Q} edge[blue] (110pt,12pt);`,
    [line, [10, 1.08948, 110, 12]], { q: [0, 0] }),
  sample("to updates the outgoing tangent and pen but restores the prior horizontal line timer",
    tex`${draw} -- ${end} to (90pt,52pt) ${timedWitness}`,
    [line, [90, 12, 90, 52], [40, 12, 110, 12], [90, 52, 90, 62], [30, 12, 40, 12]], { q: [30, 12] }),
  sample("bare moveto preserves the line timer and the prior tangent reference, not its direction",
    tex`${draw} -- ${end} (90pt,52pt) ${timedWitness}`,
    [line, [40, 12, 110, 12], [90, 52, 98.94363, 56.47174], [30, 12, 40, 12]], { q: [30, 12] }),
  ...[
    ["+", [80, 16, 110, 40], [80, 16, 15, 14]],
    ["++", [80, 16, 180, 44], [80, 16, 85, 18]]
  ].map(([prefix, edge, tail]) => sample(`to ${prefix} switches the source to the pen; the next relative target uses its own base`,
    tex`${draw} ${figure} to ${prefix}(70pt,4pt) edge[blue] +(100pt,28pt) -- +(5pt,2pt);`,
    [[10, 12, 80, 16], edge, tail])),
  sample("braces restore the outer figure while retaining the advanced pen",
    tex`${draw} ${figure} { -- (80pt,16pt) node[${box}] (b) at (95pt,70pt) {} edge[green] (140pt,70pt) }
      edge[blue] (110pt,40pt) -- +(5pt,2pt);`,
    [[105, 70, 140, 70], east, [10, 12, 80, 16], [80, 16, 85, 18]]),
  sample("braces with no outer figure restore pen mode, not the old pen position",
    tex`${draw} { -- (80pt,16pt) node[${box}] (b) at (95pt,70pt) {} }
      edge[blue] (110pt,40pt) -- +(5pt,2pt);`,
    [[80, 16, 110, 40], [10, 12, 80, 16], [80, 16, 85, 18]]),
  sample("a loop after an inline circle uses the figure for both curved border intersections",
    tex`\path ${pen} node[circle,minimum size=24pt,inner sep=0pt,outer sep=0pt] (q) at (40pt,20pt) {}
      edge[loop above] ();`,
    [[36.89453, 31.59113, 31.8795, 50.30731, 48.1205, 50.30731, 43.10547, 31.59113]])
];

function picture(c, native = false) {
  const anchors = native ? Object.keys(c.centers).map(n => tex`\LoopAnchor{${n}}`).join("\n") : "";
  return tex`\begin{tikzpicture}
    ${c.body}
    ${anchors}
  \end{tikzpicture}`;
}

function drawnSegments(items) {
  const segments = [];
  for (const item of items.filter(i => i.type === "path" && i.style.stroke && i.style.stroke !== "none")) {
    let from;
    for (const p of item.commands) {
      const to = [p.x, p.y];
      if (p.type !== "moveTo") {
        assert.ok(["lineTo", "curveTo"].includes(p.type), "unexpected drawn segment: " + p.type);
        const supports = p.type === "curveTo" ? [p.x1, p.y1, p.x2, p.y2] : [];
        segments.push([...from, ...supports, ...to].map(v => v * ptPerCm));
      }
      from = to;
    }
  }
  return segments;
}

const close = (a, b) => a.length === b.length && a.every((n, i) => Math.abs(n - b[i]) <= .01);

function compare(c, strokes, centers) {
  // PGF strokes the separate edges before the parent. Match physical segments,
  // not the order in which an interpreter stores its path items.
  const remaining = [...strokes];
  assert.equal(remaining.length, c.strokes.length, c.title + ": drawn segment count");
  for (const expected of c.strokes) {
    const i = remaining.findIndex(s => close(s, expected));
    assert.notEqual(i, -1, `${c.title}: missing [${expected}] pt among ${JSON.stringify(remaining)}`);
    remaining.splice(i, 1);
  }
  for (const [name, expected] of Object.entries(c.centers)) {
    assert.ok(centers[name] && close(centers[name], expected),
      `${c.title}: ${name}.center: got ${centers[name]}, native ${expected} pt`);
  }
}

for (const c of cases) {
  test("native inline edge origin: " + c.title, () => {
    const { ir, diagnostics } = tikzToSvg(picture(c));
    assert.deepEqual(diagnostics, []);
    const centers = Object.fromEntries(Object.entries(ir.coordinates).map(([n, p]) => [n, [p.x * ptPerCm, p.y * ptPerCm]]));
    compare(c, drawnSegments(ir.items), centers);
  });
}

test("local pdfLaTeX reproduces the inline edge origins and figure centers", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1 to replay"
}, () => {
  const dir = mkdtempSync(join(tmpdir(), "inline-edge-origin-"));
  try {
    writeFileSync(join(dir, "pictures.tex"), cases.map((c, i) => tex`\LoopCase{${i}}${picture(c, true)}`).join("\n"));
    const recorder = fileURLToPath(new URL("./helpers/topaths-loop-oracle.tex", import.meta.url));
    execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex", ["-no-shell-escape", "-interaction=nonstopmode",
      "-halt-on-error", recorder], { cwd: dir, timeout: 30000 });
    const blocks = readFileSync(join(dir, "loop.trace"), "utf8").trim().split(/^CASE /m).slice(1);
    assert.equal(blocks.length, cases.length);
    blocks.forEach((block, i) => {
      const [id, ...lines] = block.trim().split(/\r?\n/);
      assert.equal(id, String(i));
      const strokes = [], centers = {};
      for (const row of lines) {
        const [op, ...values] = row.split(" | ")[0].split(/\s+/);
        if (op === "A") centers[values[0]] = values.slice(1, 3).map(parseFloat);
        else {
          assert.equal(values.length, { L: 4, C: 8 }[op], row);
          strokes.push(values.map(parseFloat));
        }
      }
      compare(cases[i], strokes, centers);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
