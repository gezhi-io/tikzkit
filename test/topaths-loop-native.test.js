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
const unit = 100;
const start = "(40pt,20pt)";
const dest = "(100pt,60pt)";
const node = tex`\node[circle,minimum size=24pt,inner sep=0pt,outer sep=0pt] (q) at ${start} {};`;
const target = tex`\coordinate (target) at ${dest};`;
const relativeStart = tex`${start} +(12pt,4pt)`;
const label = "sloped,anchor=center,inner sep=0pt,outer sep=0pt,minimum width=12pt,minimum height=2pt";

// Measured by helpers/topaths-loop-oracle.tex (TeX Live 2025), in TeX pt:
// start, outgoing support, incoming support, end. No renderer math in the oracle.
const bare = [40, 20, 50.05956, 30.05956, 29.94044, 30.05956, 40, 20];
const above = [40, 20, 36.31795, 33.74162, 43.68205, 33.74162, 40, 20];
const border = [36.89453, 31.59113, 31.8795, 50.30731, 48.1205, 50.30731, 43.10547, 31.59113];
const moved = [52, 24, 62.05956, 34.05956, 41.94044, 34.05956, 52, 24];
// Start/end tip present, start/end additional shortening, pen width.
const ordinaryPaint = [0, 0, 0, 0, .4];
const loopEdgePaint = [0, 1, 0, 1, .4];

const cases = [
  { id: "ordinary absolute-angle control",
    body: tex`\path ${start} edge[out=105,in=75] ${dest};`,
    curve: [40, 20, 32.6931, 47.26973, 107.3069, 87.26973, 100, 60] },
  { id: "explicit same-node loop above control",
    body: tex`${node} \draw (q) to[loop above] (q);`, curve: border },
  { id: "bare loop uses 45 and 135 and ignores even an undefined named target",
    body: tex`\draw ${start} to[loop] (target);`, curve: bare },
  { id: "picture-level loop above ignores a different defined target",
    options: "loop above", body: tex`${target} \path ${start} edge (target);`,
    curve: above, paint: loopEdgePaint },
  { id: "empty-target to uses the node border without painting an arrow",
    body: tex`${node} \draw[red] (q) to[loop above] ();`, curve: border, color: "red" },
  { id: "empty-target edge uses the same node border with a shortened end arrow",
    body: tex`${node} \path (q) edge[loop above] ();`, curve: border, paint: loopEdgePaint },
  { id: "to-local blue end arrow and shortening do not replace the outer red start arrow",
    body: tex`${node} \draw[<-,red,shorten <=2pt] (q) to[loop above,->,blue,shorten >=4pt] (q);`,
    curve: border, paint: [1, 0, 2, 0, .4], color: "red" },
  { id: "explicit node anchor stays fixed at both ends",
    body: tex`${node} \draw (q.east) to[loop above] ${dest};`,
    curve: [52, 20, 48.31795, 33.74162, 55.68205, 33.74162, 52, 20] },
  { id: "out before bare loop supplies its outgoing angle",
    body: tex`\draw ${start} to[out=0,loop] ${dest};`,
    curve: [40, 20, 54.22636, 20, 29.94044, 30.05956, 40, 20] },
  { id: "looseness before loop is replaced by eight on the node border",
    body: tex`${node} ${target} \path (q) edge[looseness=2,loop above] (target);`,
    curve: border, paint: loopEdgePaint },
  { id: "out after loop selects an ordinary curve but retains the other angle",
    body: tex`${target} \draw ${start} to[loop above,out=0] (target);`,
    curve: [40, 20, 68.23167, 20, 107.3069, 87.26973, 100, 60] },
  { id: "looseness after loop selects an ordinary edge without loop paint",
    body: tex`${target} \path ${start} edge[loop above,looseness=2] (target);`,
    curve: [40, 20, 25.38618, 74.53947, 114.61382, 114.53947, 100, 60] },
  { id: "explicit controls after loop use the written target",
    body: tex`\draw ${start} to[loop above,controls={(46pt,51pt) and (85pt,80pt)}] ${dest};`,
    curve: [40, 20, 46, 51, 85, 80, 100, 60] },
  { id: "replacement every loop sets its controls and pen, not the default arrow or shortening",
    options: "every loop/.style={line width=1.2pt,out=0,in=90,distance=8pt}",
    body: tex`\path ${start} edge[loop above] ();`,
    curve: [40, 20, 48, 20, 40, 28, 40, 20], paint: [0, 0, 0, 0, 1.2] },
  { id: "relative to continuation starts at the loop endpoint and updates its relative origin",
    body: tex`\draw ${relativeStart} to[loop] ++(60pt,40pt) -- +(3pt,5pt);`,
    curve: moved, line: [52, 24, 55, 29] },
  { id: "relative edge continuation restores the previous relative origin and outer paint",
    body: tex`\draw[red] ${relativeStart} edge[loop,blue] ++(60pt,40pt) -- +(3pt,5pt);`,
    curve: moved, paint: loopEdgePaint, color: "blue", line: [52, 24, 43, 25], lineColor: "red" },
  { id: "quarter and three-quarter labels follow the unshortened cubic and upright tangents",
    body: tex`${node} \path (q) edge[loop below,blue]
      node[pos=.25,${label}] (quarter) {Q}
      node[pos=.75,${label}] (later) {T} (q);`,
    curve: [43.10547, 8.40887, 48.1205, -10.30731, 31.8795, -10.30731, 36.89453, 8.40887],
    paint: loopEdgePaint, color: "blue",
    anchors: {
      quarter: [43.54544, -2.11899, 45.3526, 3.60205],
      later: [36.45447, -2.11899, 38.26163, -7.84003]
    } }
];

function picture(c, native = false) {
  const anchors = native ? Object.keys(c.anchors || {}).map(n => tex`\LoopAnchor{${n}}`).join("\n") : "";
  return tex`\begin{tikzpicture}${c.options ? `[${c.options}]` : ""}
    ${c.body}
    ${anchors}
  \end{tikzpicture}`;
}

function near(actual, expected, tolerance, what) {
  assert.equal(actual.length, expected.length, what);
  expected.forEach((value, i) => assert.ok(Math.abs(actual[i] - value) <= tolerance,
    `${what} [${i}]: got ${actual[i]}, native ${value} (+/- ${tolerance})`));
}

const probeColors = [
  ["black", "0,0,0", "#000", "#000000", "rgb(0,0,0)"],
  ["red", "1,0,0", "#f00", "#ff0000", "rgb(255,0,0)"],
  ["blue", "0,0,1", "#00f", "#0000ff", "rgb(0,0,255)"]
];

function checkSegments(c, segments) {
  assert.equal(segments.length, c.line ? 2 : 1, c.id + ": number of drawn segments");
  for (const [kind, expected, paint, color] of [["C", c.curve, c.paint || ordinaryPaint, c.color],
    ...(c.line ? [["L", c.line, ordinaryPaint, c.lineColor]] : [])]) {
    const seg = segments.find(s => s.kind === kind);
    assert.ok(seg, `${c.id}: expected ${kind}, got ${segments.map(s => s.kind)}`);
    near(seg.points, expected, .01, c.id + ": " + kind + " (pt)");
    near(seg.paint, paint, .001, c.id + ": " + kind + " tips, shortenings and pen (pt)");
    assert.equal(probeColors.find(row => row.includes(seg.color.toLowerCase().replace(/\s/g, "")))?.[0],
      color || "black", c.id + ": " + kind + " stroke color: " + seg.color);
  }
}

function renderedSegments(items) {
  const segments = [];
  for (const item of items.filter(i => i.type === "path" && i.style.stroke && i.style.stroke !== "none")) {
    const s = item.style;
    const paint = [Number(!!s.markerStart), Number(!!s.markerEnd),
      ...[s.shortenStart ?? 0, s.shortenEnd ?? 0, s.lineWidth].map(v => v * ptPerCm / unit)];
    let from;
    for (const p of item.commands) {
      const to = [p.x, p.y];
      if (p.type !== "moveTo") {
        assert.ok(["curveTo", "lineTo"].includes(p.type), "unexpected drawn segment: " + p.type);
        const controls = p.type === "curveTo" ? [p.x1, p.y1, p.x2, p.y2] : [];
        segments.push({ kind: controls.length ? "C" : "L", paint, color: s.stroke,
          points: [...from, ...controls, ...to].map(v => v * ptPerCm) });
      }
      from = to;
    }
  }
  return segments;
}

for (const c of cases) {
  test("native TikZ loop: " + c.id, () => {
    const { ir, diagnostics } = tikzToSvg(picture(c), { unit });
    assert.deepEqual(diagnostics, []);
    if (c.anchors) {
      for (const [name, [x, y, eastX, eastY]] of Object.entries(c.anchors)) {
        const label = ir.items.find(i => i.type === "textNode" && i.text === (name === "quarter" ? "Q" : "T"));
        assert.ok(label, name);
        near([label.x * ptPerCm, label.y * ptPerCm], [x, y], .01, name + " center (pt)");
        const nativeAngle = Math.atan2(eastY - y, eastX - x) * 180 / Math.PI;
        near([(((label.rotation || 0) - nativeAngle + 540) % 360) - 180], [0], .05,
          name + " rotation relative to native center-to-east (deg)");
      }
    }
    checkSegments(c, renderedSegments(ir.items));
  });
}

test("local pdfLaTeX reproduces the frozen loop geometry, paint and label anchors", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1 to replay"
}, () => {
  const dir = mkdtempSync(join(tmpdir(), "tikz-loop-"));
  try {
    writeFileSync(join(dir, "pictures.tex"), cases.map((c, i) => tex`\LoopCase{${i}}${picture(c, true)}`).join("\n"));
    const probe = fileURLToPath(new URL("./helpers/topaths-loop-oracle.tex", import.meta.url));
    execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex",
      ["-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", probe], { cwd: dir, timeout: 20000 });
    const trace = readFileSync(join(dir, "loop.trace"), "utf8").trim().split(/^CASE /m).slice(1);
    assert.equal(trace.length, cases.length);
    trace.forEach((block, i) => {
      const [id, ...rows] = block.trim().split(/\r?\n/);
      assert.equal(Number(id), i);
      const c = cases[i], segments = [], anchors = {};
      for (const row of rows) {
        const [geometry, paint, color] = row.split(" | ");
        const [kind, ...values] = geometry.split(/\s+/);
        if (kind === "A") anchors[values.shift()] = values.map(parseFloat);
        else segments.push({ kind, points: values.map(parseFloat), paint: paint.split(/\s+/).map(parseFloat), color });
      }
      checkSegments(c, segments);
      assert.deepEqual(Object.keys(anchors), Object.keys(c.anchors || {}));
      for (const [name, expected] of Object.entries(c.anchors || {})) {
        near(anchors[name], expected, .001, name + " native center and east (pt)");
      }
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
