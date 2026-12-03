import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { tikzToSvg } from "../src/index.js";
import { nativeInk, svgInk } from "./helpers/circuitikz-supply-ink.js";

const tex = String.raw;
const ptPerCm = 72.27 / 2.54, unit = 100;
const triangle = "Triangle[length=5pt,width=4pt]";
const plain = tex`bipoles/length=40pt,monopoles/vcc/width=.25`;
const large = plain + ",power supplies/scale=1.5,bipoles/thickness=3";
const wire = [10, 20, 30, 20];
const node = (keys, at = "0,0", text = "") => tex`\node[${keys}] (R) at (${at}) {${text}};`;

// From pgfpointanchor, the picture registers and actual PDF strokes. "Right"
// and "tip" are measured displacement vectors, also for the rotated pictures.
// shoulder is the midpoint of the two ends of the open legacy chevron.
function standard(kind, label = "") {
  const s = kind === "vcc" ? 1 : -1;
  return { kind, label, origin: [0, 0], right: [3.9833, 0], tip: [0, s * 11.94992],
    shoulder: [0, s * 6.3733], capPen: .8, leadPen: .4,
    text: label ? [-6.25002, s > 0 ? 19.34988 : -26.1832] : [0, s * 15.93323],
    box: label ? (s > 0 ? [-6.25002, -.2, 6.25002, 29.59985] : [-6.25002, -29.59985, 6.25002, .2])
      : (s > 0 ? [-4.3833, -.2, 4.3833, 15.93323] : [-4.3833, -15.93323, 4.3833, .2]) };
}

const cases = [
  ...[["vcc", "vcc"], ["vee", "vee"], ["vdd", "vcc"], ["vss", "vee"]].map(([key, kind]) =>
    ({ id: key, body: node(key), ...standard(kind) })),
  ...["vcc", "vee"].map(kind => ({ id: kind + "text", body: node(kind, "0,0", "Ag"), ...standard(kind, "Ag") })),
  { ...standard("vcc", "Ag"), id: "textanchor", body: node("shape=vcc,anchor=text", "30pt,20pt", "Ag"),
    origin: [36.25002, .65012], text: [30, 20], box: [23.74998, .45012, 40.63332, 49.59985] },
  { id: "rotated", kind: "vee", settings: large, body: node("vee,rotate=90,line width=1.2pt", "30pt,20pt"),
    origin: [30, 20], right: [0, 7.5], tip: [22.5, 0], shoulder: [12.00005, 0], text: [60, 20],
    capPen: 3.6, leadPen: 1.2, box: [29.40001, 10.70001, 60, 29.29999] },
  { id: "inline", kind: "vcc", settings: large,
    body: tex`\draw[line width=2pt] (10pt,20pt) -- (30pt,20pt) node[vcc,rotate=90] (R) {};`,
    origin: [30, 20], right: [0, 7.5], tip: [-22.5, 0], shoulder: [-12.00005, 0], text: [0, 20],
    capPen: 6, leadPen: 2, wirePen: 2, box: [0, 9.5, 31, 30.5] },
  { id: "nodepen", kind: "vee", settings: plain + ",power supplies/thickness=4,bipoles/thickness=3",
    body: tex`\draw[line width=2pt] (10pt,20pt) -- (30pt,20pt) node[vee,line width=.7pt] (R) {};`,
    origin: [30, 20], right: [5, 0], tip: [0, -15], shoulder: [0, -8.00003], text: [30, 0],
    capPen: 2.8, leadPen: .7, wirePen: 2, box: [9, 0, 36.4, 21] },
  { id: "custom", kind: "vcc", settings: plain + `,monopoles/vcc/arrow={${triangle}},power supplies/thickness=4`,
    body: node("vcc,line width=1pt"), origin: [0, 0], right: [5, 0], tip: [0, 15], text: [0, 20],
    leadPen: 1, box: [-2, -.5, 2, 20], custom: true }
];

function picture(c, native = false) {
  return tex`\begin{circuitikz}
    ${c.settings ? tex`\ctikzset{${c.settings}}` : ""}
    ${native ? tex`\RailBegin{${c.id}}` : ""}
    ${c.body}
    ${native ? (c.direct ? tex`\RailStop` : tex`\RailEnd`) : ""}
  \end{circuitikz}`;
}

function near(got, want, label, eps = .012) {
  assert.ok(got && got.length === want.length && got.every((v, i) => Math.abs(v - want[i]) <= eps),
    `${label}: got [${got}], native [${want}] (tolerance ${eps})`);
}
const add = (a, b, k = 1) => a.map((v, i) => v + k * b[i]);
function anchors(c) {
  const o = c.origin, tip = add(o, c.tip), middle = add(o, c.tip, .5);
  const n = c.kind === "vcc" ? tip : o, s = c.kind === "vee" ? tip : o;
  return { center: o, left: o, right: o, north: n, south: s, east: add(middle, c.right),
    west: add(middle, c.right, -1), "north east": add(n, c.right), "north west": add(n, c.right, -1),
    "south east": add(s, c.right), "south west": add(s, c.right, -1), text: c.text };
}

function capPoints(c) {
  const shoulder = add(c.origin, c.shoulder);
  return [...add(shoulder, c.right, -1), ...add(c.origin, c.tip), ...add(shoulder, c.right)];
}
const point = p => p && [p.x * ptPerCm, p.y * ptPerCm];
function checkPart(item, coords, pen, name) {
  assert.ok(item, "missing " + name);
  assert.deepEqual(item.commands.map(c => c.type), coords.length === 6
    ? ["moveTo", "lineTo", "lineTo"] : ["moveTo", "lineTo"], name + " open stroke");
  near(item.commands.flatMap(point), coords, name + " points (pt)");
  near([item.style.lineWidth * ptPerCm / unit], [pen], name + " width (pt)");
  assert.equal(item.style.fill, "none", name);
}

const header = tex`\usepackage{circuitikz}\usetikzlibrary{arrows.meta}`;
function render(c) {
  const r = tikzToSvg(header + picture(c), { unit, margin: 0 });
  assert.deepEqual(r.diagnostics, [], c.id);
  return r;
}

// World-space PDF vectors, from the marked original Triangle and a separate
// literal PGF arrow. A collinear midpoint on the back edge has no paint effect.
function checkTriangle(paths, name) {
  const bpToPt = 72.27 / 72;
  assert.equal(paths.length, 2, name + ": one shortened shaft and one closed tip");
  const shaft = paths.find(p => !p.closed && p.stroke && !p.fill);
  const tip = paths.find(p => p.closed && p.stroke && p.fill);
  assert.ok(shaft && tip, name + ": both parts must paint");
  near(shaft.pts.flat(), [0, 0, 0, 10.21184 * bpToPt], name + " shortened shaft");
  near([shaft.pen, tip.pen], [1, 1], name + " pen widths");
  const pts = [...tip.pts], first = pts[0], last = pts.at(-1);
  if (Math.hypot(first[0]-last[0], first[1]-last[1]) < .0001) pts.pop();
  const corners = pts.filter(([x,y], i) => {
    const [ax,ay] = pts[(i+pts.length-1)%pts.length], [bx,by] = pts[(i+1)%pts.length];
    return Math.abs((x-ax)*(by-y)-(y-ay)*(bx-x)) > .0001;
  }).sort((a,b) => a[0]-b[0]);
  near(corners.flat(), [-1.38324,10.46091, 0,13.60287, 1.38324,10.46091].map(v => v*bpToPt),
    name + " three tip vertices (pt)");
}

for (const c of cases) {
  test("native Circuitikz supply rail: " + c.id, () => {
    const { ir, svg } = render(c);
    near(point(ir.coordinates.R), c.origin, c.id + " named connection");
    for (const [name, xy] of Object.entries(anchors(c))) {
      near(point(ir.coordinates["R." + name]), xy, c.id + "." + name);
    }
    const base = "circuitikz-" + c.kind;
    const paths = ir.items.filter(i => i.type === "path" && i.style.stroke !== "none" &&
      i.commands.some(p => p.type !== "moveTo"));
    const lead = paths.find(i => i.subtype === base + "-lead");
    assert.ok(lead, "missing " + base + "-lead");
    if (c.custom) checkTriangle(svgInk(svg, unit).paths, c.id);
    else {
      assert.equal(paths.length, 2 + (c.wirePen ? 1 : 0), c.id + " painted paths");
      checkPart(paths.find(i => i.subtype === base), capPoints(c), c.capPen, base);
      checkPart(lead, [...c.origin, ...add(c.origin, c.tip)], c.leadPen, base + "-lead");
      assert.ok(!lead.style.markerEnd, "legacy shaft has no additional arrowhead");
    }
    if (c.wirePen) checkPart(paths.find(i => !i.subtype?.startsWith("circuitikz-")), wire, c.wirePen, "parent wire");
    const [x, y, w, h] = svg.match(/\bviewBox="([^"]+)"/)[1].split(/[,\s]+/).map(Number);
    near([x, -y - h, x + w, -y].map(v => v * ptPerCm / unit), c.box, c.id + " surveyed picture (pt)");
    const labels = ir.items.filter(i => i.type === "textNode" && i.text);
    assert.deepEqual(labels.map(i => i.text), c.label ? [c.label] : [], "no automatic supply-name label");
    if (c.label) {
      near(svgInk(svg, unit).labels[0], c.text, c.id + " painted baseline, not survey height");
    }
  });
}

const direct = { id: "direct", direct: true,
  body: tex`\draw[line width=1pt,-{${triangle}}] (0,0) -- (0pt,15pt);` };

test("original Circuitikz supply anchors, saved moves, PDF baselines, painted pens and direct Triangle control", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1 to replay"
}, () => {
  const dir = mkdtempSync(join(tmpdir(), "circuitikz-supplies-"));
  try {
    writeFileSync(join(dir, "pictures.tex"), [...cases, direct].map(c => picture(c, true)).join("\n"));
    const probe = fileURLToPath(new URL("./helpers/circuitikz-supply-rails-oracle.tex", import.meta.url));
    execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex",
      ["-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", "-jobname=rails", probe],
      { cwd: dir, timeout: 30000 });
    const raw = readFileSync(join(dir, "rail.trace"), "utf8"), pdf = readFileSync(join(dir, "rails.pdf"), "latin1");
    const [font, ...blocks] = raw.trim().split(/^CASE /m);
    near(font.trim().split(/\s+/).slice(1).map(parseFloat), [12.50003, 6.83331, 1.94444], "CMR Ag width/height/depth");
    assert.equal(blocks.length, cases.length + 1);
    for (const [i, c] of cases.entries()) {
      const [id, ...rows] = blocks[i].trim().split(/\r?\n/);
      assert.equal(id, c.id);
      assert.ok(rows.includes("SHAPE " + c.kind), id + " registered PGF shape");
      const read = (prefix) => rows.filter(s => s.startsWith(prefix)).map(s =>
        s.slice(prefix.length).trim().split(/\s+/).map(parseFloat));
      near(read("BOX ")[0], c.box, id + " original PGF picture registers");
      for (const [name, xy] of Object.entries(anchors(c))) near(read("A " + name + "|")[0], xy, id + "." + name);
      const moves = read("MOVE ");
      let ghost = [c.text, c.text];
      if (c.label) {
        const y = c.id === "textanchor" ? 49.59985 : (c.kind === "vcc" ? 29.59985 : -29.59985);
        const x = c.id === "textanchor" ? 30 : 0;
        ghost = [[x-6.25002,y], [x+6.25002,y]];
      }
      assert.ok(moves.some((_, j) => ghost.every((p,k) =>
        p.every((v,d) => Math.abs(v - moves[j+k]?.[d]) < .002))), id + " two nonpainting survey moves");
      const ink = nativeInk(pdf, id);
      if (c.custom) checkTriangle(ink.paths, "original supply");
      else {
        const parts = [[capPoints(c), c.capPen], [[...c.origin, ...add(c.origin, c.tip)], c.leadPen]];
        if (c.wirePen) parts.unshift([wire, c.wirePen]);
        assert.equal(ink.paths.length, parts.length, id + " PDF strokes; survey moves must not paint");
        parts.forEach(([coords, pen], j) => {
          const p = ink.paths[j];
          assert.ok(p.stroke && !p.fill && !p.closed, id + " open PDF stroke");
          near(p.pts.flat(), coords, id + " PDF points");
          near([p.pen], [pen], id + " PDF pen");
        });
      }
      assert.equal(ink.labels.length, c.label ? 1 : 0, id + " number of PDF text runs");
      if (c.label) near(ink.labels[0], c.text, id + " actual PDF baseline (pt)");
    }
    checkTriangle(nativeInk(pdf, direct.id).paths, "independently drawn ordinary PGF arrow");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
