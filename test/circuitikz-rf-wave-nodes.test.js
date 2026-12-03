import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { nativeInk, svgInk } from "./helpers/circuitikz-supply-ink.js";

const tex = String.raw, ptPerCm = 72.27 / 2.54, unit = 100;
const preamble = tex`\documentclass{article}\usepackage{circuitikz}`;
const render = body => tikzToSvg(preamble + tex`\begin{circuitikz}${body}\end{circuitikz}`, { unit, margin: 0 });
const point = p => p && [p.x * ptPerCm, p.y * ptPerCm];
function near(got, want, label, eps = .004) {
  assert.ok(got && want && got.length === want.length && got.every((v, i) => Math.abs(v - want[i]) <= eps),
    `${label}: got [${got}], native [${want}] pt`);
}

const unequal = tex`\ctikzset{bipoles/length=40pt,monopoles/waves/width=.25,monopoles/harmonics/width=.5}`;
const manualCircuit = tex`\draw (0,0) to[mic,name=M] ++(0,2) to[amp,t=$A$] ++(2,0)
  to[loudspeaker,name=L] ++(0,-2) to[short,-*] (0,0) node[ground]{};`;
const manual = [
  { node: "P", id: "mic", command: tex`\node[waves,scale=.7,left=5pt] (P) at (M.north) {};`,
    x: { east: -27.40013, center: -41.34186, west: -55.28358 } },
  { node: "Q", id: "speaker", command: tex`\node[waves,scale=.7,right] (Q) at (L.north) {};`,
    x: { west: 72.839, center: 86.78073, east: 100.72246 } }
];
// The two reference positions come from pgfpointanchor on the manual's actual
// microphone and loudspeaker. This isolates waves from those other components.
const manualRefs = tex`\coordinate (M) at (-23.90015pt,28.45274pt); \coordinate (L) at (72.839pt,28.45274pt);`;
for (const c of manual) test("manual 3742-3745: physical waves placement at the " + c.id, () => {
  const { ir, diagnostics } = render(manualRefs + c.command);
  assert.deepEqual(diagnostics, []);
  for (const [anchor, x] of Object.entries(c.x)) near(point(ir.coordinates[c.node + "." + anchor]), [x, 28.45274], anchor);
});

// At (30pt,20pt), a direction key shifts only along axes already transformed
// *at that key*. The eventual east anchor uses the whole node transform.
const orders = [
  ["reverse", "left=5pt,scale=.7", [25, 20], [18.00003, 20]],
  ["rotateFirst", "rotate=90,scale=.7,left=5pt", [30, 16.50002], [30, 9.50005]],
  ["rotateLast", "scale=.7,left=5pt,rotate=90", [26.50002, 20], [26.50002, 13.00003]],
  ["shiftFirst", "left=5pt,rotate=90,scale=.7", [25, 20], [25, 13.00003]]
];
const orderedNode = keys => unequal + tex`\node[waves,${keys}] (A) at (30pt,20pt) {};`;
for (const [, keys, east, center] of orders) test("native direction-key order: " + keys, () => {
  const { ir, diagnostics } = render(orderedNode(keys));
  assert.deepEqual(diagnostics, []);
  near(point(ir.coordinates["A.east"]), east, "shifted placement");
  near(point(ir.coordinates["A.center"]), center, "transformed node origin");
});

test("waves and harmonics save different anchor squares and place the measured Ag box on each", () => {
  const { ir, diagnostics } = render(unequal + tex`
    \node[waves] (W) at (0,0) {Ag}; \node[shape=harmonics] (H) at (40pt,0pt) {Ag};
    \ctikzset{RF/scale=3,monopoles/waves/width=.8,monopoles/harmonics/width=.1}
    \coordinate (numeric) at (H.37); \coordinate (saved) at (W.text);`);
  assert.deepEqual(diagnostics, []);
  for (const [name, x, s] of [["W", 0, 10], ["H", 40, 20]]) {
    const anchors = { center: [0, 0], north: [0, s], top: [0, s], south: [0, -s], bottom: [0, -s],
      east: [s, 0], right: [s, 0], west: [-s, 0], left: [-s, 0], "north east": [s, s],
      "north west": [-s, s], "south east": [s, -s], "south west": [-s, -s],
      text: [s, s - 2.44444] }; // .5 * (depth - height) for CMR10 Ag
    for (const [a, [dx, y]] of Object.entries(anchors)) {
      near(point(ir.coordinates[name + "." + a]), [x + dx, y], name + "." + a);
    }
  }
  near(point(ir.coordinates.numeric), [40, 0], "numeric border");
  near(point(ir.coordinates.saved), [10, 7.55556], "saved text baseline after key change");
  const labels = ir.items.filter(i => i.type === "textNode" && i.text === "Ag");
  assert.equal(labels.length, 2);
  near(point(labels[0]), [16.25002, 10], "waves text center");
  near(point(labels[1]), [66.25002, 20], "harmonics text center");
});

const common = unequal + tex`\ctikzset{RF/thickness=5,bipoles/thickness=3,RF/fill=green}`;
const pen = "line width=1.25pt,draw=blue,circuitikz/color=red,line cap=round,dash pattern=on 3pt off 2pt,fill=yellow";
const straight = kind => common + tex`\node[${kind},${pen}] (A) at (0,0) {Ag};`;
const rotated = common + tex`\node[shape=harmonics,anchor=text,rotate=90,xscale=-1,line width=.8pt,
  draw=blue,circuitikz/color=none,fill=yellow,circuitikz/RF/scale=1.5,circuitikz/monopoles/waves/width=.1875]
  (A) at (35pt,-12pt) {Ag};`;
const nested = common + tex`\begin{scope}\clip (-3pt,-4pt) rectangle (8pt,4pt);
  \node[harmonics,line width=1.5pt,circuitikz/color=red] (A) at (0,0) {};
  \draw[blue,line width=1pt] (-30pt,0pt) -- (30pt,0pt);\end{scope}
  \draw[red,line width=1pt] (0pt,10pt) -- (30pt,10pt);`;
const painted = ir => ir.items.filter(p => p.type === "path" && p.style.stroke !== "none" &&
  p.commands.some(c => c.type !== "moveTo"));
const boxPt = svg => {
  const [x, y, w, h] = svg.match(/\bviewBox="([^"]+)"/)[1].split(/[,\s]+/).map(Number);
  return [x, -(y + h), x + w, -y].map(v => v * ptPerCm / unit);
};
// PGF restores the current point to the circle center after closepath. That
// move, followed by a new moveto or stroke, is not a painted subpath.
const removeIdle = ops => ops.filter(([op], i) => op !== "m" || (ops[i + 1] && ops[i + 1][0] !== "m"));
function rows(commands) {
  return removeIdle(commands.map(c => {
    if (c.type === "moveTo" || c.type === "lineTo") return [c.type === "moveTo" ? "m" : "l", ...point(c)];
    if (c.type === "curveTo") return ["c", ...[c.x1, c.y1, c.x2, c.y2, c.x, c.y].map(v => v * ptPerCm)];
    if (c.type === "closePath") return ["h"];
    assert.fail("Unexpected RF path command " + c.type);
  }));
}
for (const [kind, count, pitch, halfClip] of [["waves", 7, 2.5, 10], ["harmonics", 31, .625, 5]]) {
  test(kind + ": one physical pen strokes concentric circles inside the surveyed triangle", () => {
    const { ir, svg, diagnostics } = render(straight(kind));
    assert.deepEqual(diagnostics, []);
    const paths = painted(ir);
    assert.equal(paths.length, 1, "no rectangle, label outline, or painted clip edge");
    const [p] = paths, circles = rows(p.commands);
    assert.equal(circles.map(r => r[0]).join(""), "mcccch".repeat(count));
    // Both families use waves/width for ink: center (-10,0), outer radius
    // 20pt. Only the radial spacing and the angle of the clip differ here.
    const starts = circles.filter(([op]) => op === "m");
    starts.forEach(([, x, y], i) => near([x, y], [10 - i * pitch, 0], kind + " circle " + i));
    assert.equal(p.scopeClips?.length, 1, "one local clip");
    const clip = rows(p.scopeClips[0].commands);
    assert.deepEqual(clip.map(r => r[0]), ["m", "l", "l", "h"]);
    near(clip.flatMap(r => r.slice(1)), [-10, 0, 10.50003, halfClip, 10.50003, -halfClip], "clip");
    assert.equal(p.style.stroke, "red");
    assert.equal(p.style.fill, "none");
    assert.equal(p.style.lineCap, "round");
    near([p.style.lineWidth, ...p.style.dashArray].map(v => v * ptPerCm / unit), [1.25, 3, 2], "pen and dash");
    near(boxPt(svg), [-10, -halfClip, 10.50003, halfClip], "bounds exclude full circles, their pen and label");
  });
}

test("a rotated and reflected harmonics placed at text moves its label, clip and ink together", () => {
  const { ir, svg, diagnostics } = render(rotated);
  assert.deepEqual(diagnostics, []);
  near(point(ir.coordinates["A.text"]), [35, -12], "placement at left baseline");
  near(point(ir.coordinates["A.center"]), [62.55556, 18], "origin");
  near(point(ir.coordinates["A.top"]), [32.55556, 18], "rotated top");
  near(point(ir.coordinates["A.right"]), [62.55556, -12], "reflected right");
  const [p] = painted(ir);
  assert.ok(p?.scopeClips?.length, "missing clipped stroke");
  assert.equal(p.style.stroke, "blue", "disabled component color preserves draw ink");
  near(point(p.commands[0]), [62.55556, 6.75], "outer circle start");
  near(boxPt(svg), [56.93056, 6.18747, 68.18056, 29.25], "rotated picture registers");
});

test("the triangular clip intersects the outer clip and neither leaks onto the next wire", () => {
  const { ir, svg, diagnostics } = render(nested);
  assert.deepEqual(diagnostics, []);
  const paths = painted(ir);
  assert.deepEqual(paths.map(p => p.style.stroke), ["red", "blue", "red"]);
  assert.deepEqual(paths.map(p => p.scopeClips?.length ?? 0), [2, 1, 0]);
  assert.deepEqual(paths[0].scopeClips[0], paths[1].scopeClips[0]);
  const ids = [...svg.matchAll(/<clipPath\b[^>]*\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(ids.length, 2);
  const depths = [], groups = [0];
  for (const [tag, type] of svg.replace(/<defs\b[\s\S]*?<\/defs>/g, "").matchAll(/<(\/?g|path|line|polyline)\b[^>]*>/g)) {
    const clip = tag.match(/clip-path="url\(#([^)]*)\)"/)?.[1];
    if (clip) assert.ok(ids.includes(clip), "unresolved SVG clip");
    const depth = groups.at(-1) + Number(Boolean(clip));
    if (type === "/g") groups.pop();
    else if (type === "g") groups.push(depth);
    else depths.push(depth);
  }
  assert.deepEqual(depths, [2, 1, 0], "serialized SVG clip nesting");
  near(boxPt(svg), [-3, -4, 30.5, 10.5], "outer clip and unclipped wire bound the picture");
});

// In these probes PGF has already transformed the path points into picture
// coordinates. The PDF matrices used to ship text are handled by nativeInk.
function pdfStrokes(pdf, id) {
  const block = pdf.split("/RF" + id + " BMC")[1]?.split("EMC")[0];
  assert.ok(block, "missing marked PDF content " + id);
  const bpToPt = 72.27 / 72, stack = [], strokes = [];
  let path = [], state = { pen: .4, rgb: [0, 0, 0], cap: "butt", dash: [], clips: [] };
  for (const line of block.trim().split(/\r?\n/)) {
    const words = line.trim().split(/\s+/), op = words.pop();
    if (op === "q") { stack.push(state); state = { ...state }; }
    else if (op === "Q") state = stack.pop();
    else if (op === "w") state.pen = Number(words[0]) * bpToPt;
    else if (op === "J") state.cap = ["butt", "round", "square"][words[0]];
    else if (op === "RG") state.rgb = words.slice(-3).map(Number);
    else if (op === "G") state.rgb = Array(3).fill(Number(words.at(-1)));
    else if (op === "d") state.dash = (line.match(/\[([^\]]*)\]/)[1].match(/[.\d]+/g) ?? []).map(v => v * bpToPt);
    else if (["m", "l", "c", "h"].includes(op)) path.push([op, ...words.map(v => v * bpToPt)]);
    else if (op === "W" || op === "W*") state.clips = [...state.clips, removeIdle(path)];
    else if (op === "n") path = [];
    else if (["S", "s", "f", "f*", "B", "B*", "b", "b*"].includes(op)) {
      const commands = removeIdle(path);
      if (commands.length) strokes.push({ ...state, action: op, commands });
      path = [];
    }
  }
  return strokes;
}

const clipVertices = ops => {
  assert.equal(ops.at(-1)?.[0], "h", "closed native/scene polygon");
  assert.ok(ops.slice(0, -1).every(([op], i) => op === (i === 0 ? "m" : "l")), "straight clip edges");
  return ops.slice(0, -1).map(r => r.slice(1)).sort((a, b) => a[0] - b[0] || a[1] - b[1]).flat();
};
function compareInk(paths, reference, id) {
  assert.equal(paths.length, reference.length, id + " number of paint operations");
  paths.forEach((p, i) => {
    const native = reference[i], ops = rows(p.commands), label = id + " stroke " + i;
    assert.deepEqual(ops.map(r => r[0]), native.commands.map(r => r[0]), label + " PDF operators");
    ops.forEach((r, j) => near(r.slice(1), native.commands[j].slice(1), label + " control/vertex " + j));
    assert.equal(native.action, "S", label);
    assert.equal(p.style.fill, "none", label);
    assert.deepEqual(({ red: [1, 0, 0], blue: [0, 0, 1], black: [0, 0, 0] })[p.style.stroke], native.rgb, label);
    assert.equal(p.style.lineCap ?? "butt", native.cap, label);
    near([p.style.lineWidth, ...(p.style.dashArray ?? [])].map(v => v * ptPerCm / unit), [native.pen, ...native.dash], label + " pen");
    const clips = p.scopeClips ?? [];
    assert.equal(clips.length, native.clips.length, label + " active clips");
    clips.forEach((c, j) => near(clipVertices(rows(c.commands)), clipVertices(native.clips[j]), label + " clip " + j));
  });
}

const names = ["center", "north", "north east", "east", "south east", "south", "south west", "west", "north west",
  "top", "bottom", "left", "right", "text"];
const fractional = tex`\ctikzset{bipoles/length=32.00017pt,RF/scale=1.125,monopoles/waves/width=.193}
  \node[waves,anchor=left,rotate=-90,line width=.75pt,draw=blue] (A) at (-13pt,17pt) {x};`;
const samples = [["waves", straight("waves"), "Ag"], ["harmonics", straight("harmonics"), "Ag"],
  ["turn", rotated, "Ag"], ["fractional", fractional, "x"], ["nested", nested, ""],
  ...orders.map(([id, keys]) => [id, orderedNode(keys), ""])];
const marked = (id, body) => tex`\pgfsysprotocol@literal{/RF${id} BMC}${body}\pgfsysprotocol@literal{EMC}`;
const survey = (id, node) => tex`\foreach \an in {${names.join(",")}}{\RFanchor{${id}}{${node}}{\an}}`;

test("TeX Live: saved points, surveyed bounds, painted baselines, PDF clips and Bezier controls", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1 for the native replay"
}, async t => {
  const dir = mkdtempSync(join(tmpdir(), "circuitikz-rf-wave-nodes-"));
  try {
    const pics = samples.map(([id, body]) => tex`\begin{circuitikz}${marked(id, body)}
      \RFbox{${id}}\begingroup\pgftransformreset${survey(id, "A")}\endgroup\end{circuitikz}`);
    pics.push(tex`\begin{circuitikz}${manualCircuit}${manual.map(c => marked(c.id, c.command)).join("\n")}
      \begingroup\pgftransformreset\RFanchor{manual}{M}{north}\RFanchor{manual}{L}{north}
      ${survey("manual", "P")}${survey("manual", "Q")}\endgroup\end{circuitikz}`);
    writeFileSync(join(dir, "probe.tex"), preamble + tex`\pdfcompresslevel=0\pdfobjcompresslevel=0\pagestyle{empty}
\makeatletter\newwrite\rftrace\immediate\openout\rftrace=probe.trace
\def\RFanchor#1#2#3{\pgf@process{\pgfpointanchor{#2}{#3}}%
  \immediate\write\rftrace{#1:#2.#3|\the\pgf@x|\the\pgf@y}}
\def\RFbox#1{\immediate\write\rftrace{#1:box|\the\pgf@picminx|\the\pgf@picminy|\the\pgf@picmaxx|\the\pgf@picmaxy}}
\begin{document}${pics.join("\n")}\end{document}`);
    execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex", ["-no-shell-escape", "-halt-on-error",
      "-interaction=nonstopmode", "probe.tex"], { cwd: dir, timeout: 30000 });
    const pdf = readFileSync(join(dir, "probe.pdf"), "latin1");
    const trace = new Map(readFileSync(join(dir, "probe.trace"), "utf8").trim().split(/\r?\n/).map(row => {
      const [name, ...dims] = row.split("|");
      return [name, dims.map(parseFloat)];
    }));
    for (const [id, body, text] of samples) await t.test(id, () => {
      const { ir, svg, diagnostics } = render(body);
      assert.deepEqual(diagnostics, []);
      for (const a of names) near(point(ir.coordinates["A." + a]), trace.get(id + ":A." + a), id + "." + a);
      near(boxPt(svg), trace.get(id + ":box"), id + " picture registers");
      compareInk(painted(ir), pdfStrokes(pdf, id), id);
      const pdfText = nativeInk(pdf, "RF" + id).labels;
      assert.equal(pdfText.length, text ? 1 : 0, id + " native text runs");
      // Preserve all SVG text group matrices, including reflections. The
      // straight-path reader only needs the text, not the circle paths.
      const svgText = svgInk(svg.replace(/<path\b[^>]*>/g, ""), unit).labels;
      if (text) near(svgText[0], pdfText[0], id + " painted first-glyph baseline");
      else assert.equal(svgText.length, 0, id + " no default label");
    });
    const refs = ["M", "L"].map(n => {
      const [x, y] = trace.get("manual:" + n + ".north");
      return tex`\coordinate (${n}) at (${x}pt,${y}pt);`;
    }).join("\n");
    for (const { id, node, command } of manual) await t.test("manual placement against the original " + id, () => {
      const { ir, diagnostics } = render(refs + command);
      assert.deepEqual(diagnostics, []);
      for (const a of names) near(point(ir.coordinates[node + "." + a]), trace.get("manual:" + node + "." + a), node + "." + a);
      compareInk(painted(ir), pdfStrokes(pdf, id), id + " physical ink");
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
