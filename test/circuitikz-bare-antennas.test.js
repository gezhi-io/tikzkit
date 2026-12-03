import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { bareAntennaGeometry, bareAntennaLocalAnchor, bareAntennaParts } from "../src/extensions/circuitikz/bareAntennas.js";
import { tikzToSvg } from "../src/index.js";

const ptPerCm = 72.27 / 2.54;
const ptPoint = p => p && [p.x * ptPerCm, p.y * ptPerCm];
function pictureBox(svg) {
  const [x, y, w, h] = svg.match(/\bviewBox="([^"]+)"/)[1].split(/[,\s]+/).map(Number);
  return [x, -y - h, x + w, -y].map(v => v * ptPerCm / 100);
}
function near(got, want, what, eps = .001) {
  assert.ok(got && got.length === want.length && got.every((v, i) => Math.abs(v - want[i]) <= eps),
    `${what}: got [${got}], native [${want}] pt`);
}

// TeX Live 2025: pgfpointanchor, pgflinewidth and untransformed soft paths,
// in TeX points. The nonempty box is a 12pt rule, 7pt high and 2pt deep.
const cases = [
  { kind: "bareantenna", empty: true, w: 9.95842, h: 19.91684, text: [9.95842, 9.95842], bodyPen: .79999 },
  { kind: "dinantenna", w: 7.96661, h: 23.90044, text: [7.96661, 9.45021], bodyPen: .79999 },
  { kind: "dinantenna", keys: { "bipoles/length": "28pt", "RF/scale": 1.25, "RF/fill": "green" },
    node: { "monopoles/dinantenna/width": .125, "monopoles/dinantenna/height": .75, "RF/thickness": 4 },
    w: 4.375, h: 26.25, text: [4.375, 10.625], pen: .6, bodyPen: 2.40002 },
  { kind: "bareTXantenna", empty: true, keys: { "bipoles/length": "32.00006pt" },
    w: 8.00002, h: 16.00003, text: [-8.00002, 8.00002], bodyPen: .79999,
    waves: [33.60004, 8.00002], clip: [0, 8.00002, 33.60004, 24.00005, 33.60004, -8.00002],
    starts: [32, 28, 24, 20, 16, 12], cubic: [32, 25.67336, 17.67334, 40.00002, 0, 40.00002] },
  { kind: "bareTXantenna", keys: { "bipoles/length": "40pt", "RF/scale": 1.5, "RF/thickness": 2.5,
    "bipoles/thickness": 4, "RF/fill": "green" },
    node: { "monopoles/bareantenna/width": .2, "monopoles/bareantenna/label/xanchor": 1.25,
      "monopoles/bareantenna/label/yanchor": -.25 },
    w: 11.99982, h: 23.99963, text: [-26.99977, -8.49991], pen: 1.2, bodyPen: 2.99998, fill: "rgb(0 255 0)",
    waves: [50.39919, 11.99982], clip: [0, 11.99982, 50.39919, 35.99945, 50.39919, -11.99982],
    starts: [47.99927, 41.99936, 35.99945, 29.99954, 23.99963, 17.99973],
    cubic: [47.99927, 38.50941, 26.5096, 59.99908, 0, 59.99908] },
  { kind: "bareRXantenna", keys: { "bipoles/length": "36pt", "RF/scale": .75, "bipoles/thickness": 3.5 },
    node: { "monopoles/bareantenna/width": .375, "monopoles/bareantenna/label/xanchor": -.5,
      "monopoles/bareantenna/label/yanchor": 1.25 },
    w: 10.125, h: 20.25, text: [-5.0625, 22.8125], pen: .8, bodyPen: 2.8,
    waves: [-42.52496, 10.125], clip: [-52.64996, 10.125, -10.125, 30.375, -10.125, -10.125],
    starts: [-12.14996, -17.21246, -22.27496, -27.33746, -32.39996, -37.46246],
    cubic: [-12.14996, 32.49281, -30.28215, 50.625, -52.64996, 50.625] }
];
const nodeKeys = c => Object.fromEntries(Object.entries(c.node ?? {}).map(([k, v]) => ["circuitikz/" + k, v]));
function local(c) {
  const options = nodeKeys(c), env = { circuitikz: c.keys };
  const style = { stroke: "black", fill: "none", lineWidth: (c.pen ?? .4) * 100 / ptPerCm,
    lineJoin: "round", lineCap: "round" };
  const box = c.empty ? {} : { width: 12 / ptPerCm, height: 7 / ptPerCm, depth: 2 / ptPerCm };
  const g = bareAntennaGeometry(c.kind, options, env, box);
  return { g, parts: bareAntennaParts(g, options, env, style) };
}
function anchors(c) {
  const { w, h } = c;
  return { center: [0, 0], bottom: [0, 0], south: [0, 0], "37.5": [0, 0], "-90": [0, 0],
    north: [0, h], top: [0, h], left: [-w, h / 2], west: [-w, h / 2], right: [w, h / 2], east: [w, h / 2],
    "north west": [-w, h], "north east": [w, h], "south west": [-w, 0], "south east": [w, 0],
    text: c.text, ...(c.waves && { waves: c.waves }) };
}
const types = commands => commands.map(p => ({ moveTo: "M", lineTo: "L", curveTo: "C", closePath: "Z" })[p.type]).join("");
const coords = p => (p.type === "curveTo" ? [p.x1, p.y1, p.x2, p.y2, p.x, p.y] :
  p.type === "closePath" ? [] : [p.x, p.y]).map(v => v * ptPerCm);

for (const c of cases) test(`${c.kind}: saved anchors and painted paths at ${c.h} pt`, () => {
  const { g, parts } = local(c);
  assert.equal(g.kind, c.kind);
  near([g.width * ptPerCm, g.height * ptPerCm], [2 * c.w, c.h], "saved body size");
  for (const [name, xy] of Object.entries(anchors(c))) near(ptPoint(bareAntennaLocalAnchor(name, g)), xy, name);
  assert.equal(bareAntennaLocalAnchor("not an anchor", g), null);
  if (!c.waves) assert.equal(bareAntennaLocalAnchor("waves", g), null);
  near(ptPoint(g.textAnchor), c.text, "left baseline");
  near(ptPoint(g.textCenter), c.empty ? c.text : [c.text[0] + 6, c.text[1] + 2.5], "text box center");

  const din = c.kind === "dinantenna";
  assert.equal(parts.length, din ? 1 : c.waves ? 3 : 2);
  for (const [i, p] of parts.entries()) {
    assert.equal(p.type, "path");
    assert.ok(p.subtype);
    assert.equal(p.style.fill, i === 0 && c.fill ? c.fill : "none");
    assert.equal(p.style.lineCap, "round");
    assert.equal(p.style.lineJoin, !din && i === 0 ? "bevel" : "round");
    near([p.style.lineWidth * ptPerCm / 100], [i === 0 ? c.bodyPen : c.pen ?? .4], "physical pen");
    if (i < 2) assert.ok(!p.clipCommands, "body and lead are not clipped");
  }
  const { w, h } = c, body = parts[0].commands;
  assert.equal(types(body), din ? "MLMLMLML" : "MLLZ");
  near(body.flatMap(coords), din ? [0, 0, 0, h, 0, h / 2, -w, h, 0, h / 2, w, h, 0, h / 2, 0, h] :
    [0, 0, -w, h, w, h], "body vertices");
  if (!din) {
    assert.equal(types(parts[1].commands), "ML");
    near(parts[1].commands.flatMap(coords), [0, 0, 0, h], "thin center lead");
  }
  if (c.waves) {
    const { clipCommands, commands } = parts[2];
    assert.equal(types(clipCommands), "MLLZ");
    near(clipCommands.flatMap(coords), c.clip, "clip triangle");
    assert.equal(types(commands), "MCCCCZ".repeat(6), "one stroke of six complete circles");
    near(commands.filter(p => p.type === "moveTo").map(p => p.x * ptPerCm), c.starts, "circle starts");
    near(coords(commands[1]), c.cubic, "outer circle controls", .00005);
  }
});

test("RF draworfill, enabled component color and inherited pen state", () => {
  const c = { circuitikz: { "RF/fill": "green", tikzDrawInk: "red" }, texCurrentColor: "blue" };
  const style = { stroke: "red", fill: "none", lineWidth: 3, dashArray: [2, 1], dashPhase: .5, strokeOpacity: .4 };
  for (const [options, stroke, fill] of [
    [{ draw: "red", "circuitikz/color": "blue" }, "blue", "rgb(0 255 0)"],
    [{ draw: "red", "circuitikz/color": "none", fill: "orange" }, "red", "rgb(255 128 0)"],
    [{ draw: "none", fill: true }, "red", "rgb(0 255 0)"],
    [{ "circuitikz/RF/fill": ".", "circuitikz/color": "." }, "blue", "blue"]
  ]) {
    const g = bareAntennaGeometry("bareTXantenna", options, c);
    const parts = bareAntennaParts(g, options, c, options.draw === "none" ? { ...style, stroke: "none" } : style);
    assert.deepEqual(parts.map(p => p.style.fill), [fill, "none", "none"]);
    for (const p of parts) {
      assert.equal(p.style.stroke, stroke);
      assert.deepEqual(p.style.dashArray, [2, 1]);
      assert.equal(p.style.dashPhase, .5);
      assert.equal(p.style.strokeOpacity, .4);
    }
  }
});

test("a waves-anchored RX transforms its body and clip together and surveys only the clip vertices", () => {
  const { ir, svg, diagnostics } = tikzToSvg(String.raw`\begin{circuitikz}
    \ctikzset{bipoles/length=40pt,RF/thickness=4}
    \begin{scope}[xscale=-2,yscale=.5,transform shape]
      \node[bareRXantenna,anchor=waves,rotate=90,line width=.9pt] (A) at (15pt,23pt) {};
    \end{scope}
    \end{circuitikz}`, { unit: 100, margin: 0 });
  assert.deepEqual(diagnostics, []);
  near(ptPoint(ir.coordinates["A.center"]), [-50, 32.49998], "feed");
  near(ptPoint(ir.coordinates["A.waves"]), [-30, 11.5], "placement");
  near(ptPoint(ir.coordinates["A.top"]), [-10, 32.49998], "top");
  const waves = ir.items.find(i => i.commands?.some(c => c.type === "curveTo"));
  assert.ok(waves, "missing six clipped circles");
  near(ptPoint(waves.commands[0]), [-30, 26.5], "outer circle start");
  const match = svg.match(/<clipPath\b[^>]*>\s*<path\b[^>]*\bd="([^"]+)"/);
  assert.ok(match, "missing SVG path clip");
  near(match[1].match(/-?\d*\.?\d+/g).map(v => Number(v) * ptPerCm / 100),
    [-30, -6.5, 10, -27.49998, -70, -27.49998], "transformed SVG clip");
  near(pictureBox(svg), [-70, 6.5, 10, 39.29997], "picture survey");
});

test("text, top and bottom placements use the saved anchor; the label does not enlarge the survey", () => {
  for (const [kind, anchor, keys, feed, baseline, bounds] of [
    ["bareTXantenna", "text", ",monopoles/bareantenna/label/xanchor=1.5,monopoles/bareantenna/label/yanchor=-.25",
      [57.50003, 27.44444], [30, 20], [47.10004, 17.44444, 99.5, 57.44444]],
    ["bareantenna", "top", "", [30, 0], [40, 7.55556], [19.6, -.4, 40.4, 20.4]],
    ["dinantenna", "bottom", "", [30, 20], [37.99988, 29.55568], [21.60013, 19.6, 38.39987, 44.40024]]
  ]) {
    const { ir, svg, diagnostics } = tikzToSvg(String.raw`\begin{circuitikz}
      \ctikzset{bipoles/length=40pt${keys}}
      \node[${kind},anchor=${anchor}] (A) at (30pt,20pt) {Ag};
      \end{circuitikz}`, { unit: 100, margin: 0 });
    assert.deepEqual(diagnostics, []);
    near(ptPoint(ir.coordinates["A." + anchor]), [30, 20], kind + " placement");
    near(ptPoint(ir.coordinates["A.center"]), feed, kind + " feed");
    near(ptPoint(ir.coordinates["A.text"]), baseline, kind + " baseline");
    const label = ir.items.find(p => p.type === "textNode" && p.text === "Ag");
    near(ptPoint(label), [baseline[0] + 6.25002, baseline[1] + 2.44444], kind + " text box center");
    near(pictureBox(svg), bounds, kind + " picture survey");
  }
});

// pgfpathellipse leaves a nonpainting moveto to the center after closepath.
// Remove just idle moves before comparing the original PGF paths to the IR.
function nativePaths(block) {
  const paths = [];
  for (const row of block.split("\n")) {
    if (row.startsWith("PATH ")) {
      const [action, width] = row.slice(5).split("|");
      paths.push({ action: action.replaceAll(" ", ""), pen: parseFloat(width), rows: [] });
    } else if (/^[MLCZ](?: |$)/.test(row)) paths.at(-1).rows.push(row.split(" "));
  }
  for (const p of paths) p.rows = p.rows.filter(([op], i, rows) =>
    op !== "M" || (rows[i + 1] && rows[i + 1][0] !== "M"));
  return paths;
}

test("native TeX replay of every saved anchor, pen, clip and cubic control point", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1 to replay"
}, () => {
  const dir = mkdtempSync(join(tmpdir(), "circuitikz-bare-antennas-"));
  try {
    const opts = o => Object.entries(o ?? {}).map(([k, v]) => k + "=" + v).join(",");
    const helper = fileURLToPath(new URL("./helpers/circuitikz-bare-antennas-oracle.tex", import.meta.url));
    const pictures = cases.map((c, i) => String.raw`\begin{circuitikz}
      \ctikzset{${opts(c.keys)}}\AntennaCase{${i}}
      \node[${c.kind},line width=${c.pen ?? .4}pt,line cap=round,line join=round,${opts(nodeKeys(c))}] (A)
        {${c.empty ? "" : String.raw`\rule[-2pt]{12pt}{9pt}`}};
      \ctikzset{RF/scale=3,monopoles/bareantenna/label/xanchor=9}
      \AntennaSurvey{${Object.keys(anchors(c)).join(",")}}\end{circuitikz}`).join("\n");
    writeFileSync(join(dir, "antennas.tex"), String.raw`\input{${helper}}\begin{document}${pictures}\end{document}`);
    const run = spawnSync(process.env.QA_LATEX_ENGINE || "pdflatex", ["-draftmode", "-no-shell-escape", "-halt-on-error",
      "-interaction=nonstopmode", "antennas.tex"],
      { cwd: dir, timeout: 30000, encoding: "utf8" });
    if (run.error) throw run.error;
    assert.equal(run.status, 0, run.stdout.slice(-2000));
    const blocks = readFileSync(join(dir, "antennas.trace"), "utf8").trim().split(/^CASE /m).slice(1);
    assert.equal(blocks.length, cases.length);
    for (const [i, block] of blocks.entries()) {
      const c = cases[i], { g, parts } = local(c);
      assert.equal(block.split("\n")[0], String(i));
      const rows = [...block.matchAll(/^A ([^|]+)\|([^\n]+)/gm)];
      assert.equal(rows.length, Object.keys(anchors(c)).length);
      for (const [, name, xy] of rows) near(ptPoint(bareAntennaLocalAnchor(name, g)), xy.split(" ").map(parseFloat), c.kind + "." + name, .00005);
      const paths = nativePaths(block);
      const localPaths = parts.flatMap(p => [
        ...(p.clipCommands ? [{ action: "clip", commands: p.clipCommands, style: p.style }] : []),
        { ...p, action: p.style.fill === "none" ? "draw" : "draw,fill" }
      ]);
      assert.equal(localPaths.length, paths.length);
      for (const [j, p] of localPaths.entries()) {
        const native = paths[j], id = c.kind + " " + p.action;
        assert.equal(p.action, native.action, id);
        near([p.style.lineWidth * ptPerCm / 100], [native.pen], id + " pen", .00005);
        assert.equal(types(p.commands), native.rows.map(([op]) => op).join(""), id);
        for (const [k, cmd] of p.commands.entries()) near(coords(cmd), native.rows[k].slice(1).map(parseFloat), id + " command " + k, .00005);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
