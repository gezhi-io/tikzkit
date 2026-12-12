import assert from "node:assert/strict";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";

// MacTeX TL2025, CircuitikZ 1.8.3: pgfgetpath at pgfusepath (M/L endpoints
// and pgflinewidth), pgfpointanchor{Blabel}{text} for the painted baseline.
// All reference values are TeX scaled points, relative to the path midpoint.
const SP = 65536, SP_CM = SP * 72.27 / 2.54, UNIT = 100;
const CUSTOM = "bipoles/length=2cm,batteries/scale=.75,bipoles/battery/width=.48,bipoles/battery/height=.8," +
  "bipoles/battery1/width=.6,bipoles/battery1/height=.5,bipoles/battery2/width=.4,bipoles/battery2/height=.7";
const kinds = ["battery", "battery1", "battery2"];

function picture(body, pkg = "") {
  const r = tikzToSvg(`\\documentclass{article}\\usepackage${pkg ? `[${pkg}]` : ""}{circuitikz}
    \\begin{document}\\begin{circuitikz}[american]${body}\\end{circuitikz}\\end{document}`,
    { unit: UNIT, margin: 0, mathRenderer: "svg-text" });
  assert.deepEqual(r.diagnostics, []);
  return r;
}

function battery(options, { keys = "", half = 2, pen = .4, pkg } = {}) {
  return picture(`\\ctikzset{${keys}}\\draw[line width=${pen}pt] (-${half},0) to[${options}] (${half},0);`, pkg);
}

function near(actual, expected, name) {
  assert.ok(Math.abs(actual - expected) <= 64, `${name}: got ${Math.round(actual)} sp, native ${expected} sp`);
}

// Only the painted segments matter, not their path grouping or drawing order.
function segments(result) {
  const axial = [], plates = [];
  for (const p of result.ir.items.filter(i => i.type === "path" && i.style.stroke !== "none")) {
    let prev;
    for (const c of p.commands) {
      if (c.type === "lineTo") {
        const pen = p.style.lineWidth / UNIT * SP_CM;
        if (c.y === prev.y) {
          near(c.y * SP_CM, 0, "wire y");
          axial.push({ ends: [prev.x, c.x].sort((a, b) => a - b).map(x => x * SP_CM), pen });
        } else {
          near((c.x - prev.x) * SP_CM, 0, "plate tilt");
          plates.push({ x: c.x * SP_CM, lo: Math.min(prev.y, c.y) * SP_CM, hi: Math.max(prev.y, c.y) * SP_CM, pen });
        }
      } else assert.equal(c.type, "moveTo");
      prev = c;
    }
  }
  return { plates: plates.sort((a, b) => a.x - b.x), axial: axial.sort((a, b) => a.ends[0] - b.ends[0] || a.ends[1] - b.ends[1]) };
}

function checkLeads(axial, pairs) {
  assert.equal(axial.length, pairs.length, "lead and connector count");
  pairs.forEach((ends, i) => ends.forEach((x, j) => near(axial[i].ends[j], x, `lead ${i} end ${j}`)));
}

function geometry(result, outer, inner, tall, small, four, terminal = 3729358) {
  const { axial, plates } = segments(result);
  const faces = four ? [[-outer, tall], [-inner, small], [inner, tall], [outer, small]] : [[-inner, tall], [inner, small]];
  assert.equal(plates.length, faces.length);
  faces.forEach(([x, h], i) => {
    near(plates[i].x, x, `plate ${i} x`);
    near(plates[i].lo, -h, `plate ${i} bottom`);
    near(plates[i].hi, h, `plate ${i} top`);
  });
  const ranges = [[-terminal, -outer], [outer, terminal]];
  if (!four) ranges.push([-outer, -inner], [inner, outer]);
  checkLeads(axial, ranges.map(p => p.sort((a, b) => a - b)).sort((a, b) => a[0] - b[0] || a[1] - b[1]));
}

function paintOrigin({ svg }, glyphs) {
  const groups = [...svg.matchAll(/<g\b[^>]*transform="translate\(([-.\d]+) ([-.\d]+)\)[^"]*"[^>]*>(.*?)<\/g>/gs)];
  const hits = groups.filter(g => [...g[3].matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map(t => t[1]).join("") === glyphs);
  assert.equal(hits.length, 1, "expected one painted " + glyphs);
  return [Number(hits[0][1]) / UNIT * SP_CM, -Number(hits[0][2]) / UNIT * SP_CM];
}

function baseline(r, y) {
  const [left, base] = paintOrigin(r, "45");
  near(left, -327681, "text left");
  near(base, y, "text baseline");
}

// For both PGF math nodes the left baseline is (-254863,-163840) sp
// from center. Read the visible SVG glyph, not the TeX source string.
function signCenter(r, glyph, x, y) {
  const [left, base] = paintOrigin(r, glyph);
  near(left + 254863, x, glyph + " center x");
  near(base + 163840, y, glyph + " center y");
}

test("plain wire and base-anchored text calibrate vector units, pen and baseline", () => {
  const r = picture(String.raw`\draw[line width=.8pt] (-2,0) -- (2,0);\node[anchor=base] at (0,0) {45};
    \node at (0,0) {$+$};\node at (0,0) {$\vphantom{+}-$};`);
  const { axial } = segments(r);
  checkLeads(axial, [[-3729358, 3729358]]);
  near(axial[0].pen, 52429, "wire pen");
  baseline(r, 0);
  signCenter(r, "+", 0, 0);
  signCenter(r, "\u2212", 0, 0);
});

for (const [i, kind] of kinds.entries()) {
  test(`${kind} uses its own width and height with the scaled bipole length`, () => {
    const custom = [[671278, 223759, 1118811, 559405], [839114, 276909, 699254, 349627], [559395, 184601, 978952, 489476]];
    geometry(battery(kind, { keys: CUSTOM }), ...custom[i], i === 0);
  });
  test(`${kind} keeps native plates and backtracks to the body on a 0.10 cm path`, () => {
    geometry(battery(kind, { half: .05 }), 391584, i === 0 ? 130528 : 129223, 783169, 391584, i === 0, 93239);
  });
}

test("batteries/scale alone scales both axes and leaves terminals fixed", () => {
  geometry(battery("battery2", { keys: "batteries/scale=.5" }), 195792, 64611, 391584, 195792, false);
});

test("voltage direction controls the long pole; invert reflects the resulting body", () => {
  for (const [kind, dir, invert, pkg, expected] of [
    ["battery2", "noold", false, "RPvoltages", [783169, 391584]],
    ["battery1", "old", true, "", [391584, 783169]],
    ["battery", "RP", false, "", [391584, 783169, 391584, 783169]],
    ["battery2", "EF", false, "", [391584, 783169]],
    ["battery2", "EF", true, "", [783169, 391584]],
    ["battery1", "", false, "RPvoltages", [391584, 783169]]
  ]) {
    const r = battery(kind + (invert ? ",invert" : ""), { keys: dir && `voltage dir=${dir}`, pkg });
    const { plates } = segments(r);
    assert.equal(plates.length, expected.length);
    expected.forEach((h, i) => near(plates[i].hi, h, `${kind} ${dir || pkg} plate ${i}`));
  }
});

test("plate thickness inherits or overrides bipoles/thickness; wires and stubs keep the incoming pen", () => {
  for (const [kind, pen, keys, wire, platePens] of [
    ["battery", .4, "", 26214, [52428, 52428, 52428, 52428]],
    ["battery1", .4, "", 26214, [52428, 52428]],
    ["battery2", .4, "", 26214, [52428, 157284]],
    ["battery2", .8, "bipoles/thickness=1.5,batteries/thickness=none", 52429, [78643, 235929]],
    ["battery2", .8, "bipoles/thickness=1.5,batteries/thickness=2.5", 52429, [131072, 393216]]
  ]) {
    const { axial, plates } = segments(battery(kind, { pen, keys }));
    assert.equal(axial.length, kind === "battery" ? 2 : 4);
    assert.equal(plates.length, platePens.length);
    axial.forEach(s => near(s.pen, wire, `${kind} ${keys} lead pen`));
    plates.forEach((s, i) => near(s.pen, platePens[i], `${kind} ${keys} plate ${i} pen`));
  }
});

test("component labels clear the configured body on the requested side", () => {
  for (const [opts, y] of [["battery,l=45", 1442324], ["battery1,l^=45", 980809], ["battery2,l_=45", -1733166]]) {
    const r = battery(opts, { keys: CUSTOM });
    assert.deepEqual(r.ir.items.filter(i => i.type === "textNode").map(i => i.text), ["45"]);
    baseline(r, y);
  }
});

test("battery voltage shorthand and explicit v paint the native signs and baseline", () => {
  // pgfcirc@Vfrom0/Vto0, Bvoltage.text and PDF glyph order, left-to-right wire.
  for (const [opts, keys, plusX, y, base] of [
    ["battery=45", "", -603038, 1044496, 1345306],
    ["battery1=45", "", -516891, 895284, 1196094],
    ["battery2=45", "", -516891, 895284, 1196094],
    ["battery2,v=45", "", -516891, 895284, 1196094],
    ["battery2=45,invert", "", -516891, 895284, 1196094],
    ["battery2=45", "voltage dir=RP", 516891, 895284, 1196094],
    ["battery2=45,invert", "voltage dir=RP", 516891, 895284, 1196094],
    ["battery2=45", "voltage dir=EF", 516891, 895284, 1196094],
    ["battery2,v^=45", "", -516891, 895284, 1196094],
    ["battery2,v_=45", "", -516891, -895284, -1618436]
  ]) {
    const r = battery(opts, { keys });
    signCenter(r, "+", plusX, y);
    signCenter(r, "\u2212", -plusX, y);
    baseline(r, base);
  }
});
