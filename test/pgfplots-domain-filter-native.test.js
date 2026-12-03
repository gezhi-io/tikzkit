import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { interpretTikz, tikzToSvg } from "../src/index.js";

const ptPerCm = 72.27 / 2.54;
const frame = "hide axis,clip=false,scale only axis,width=100pt,height=100pt,enlargelimits=false";
const linear = "xmin=0,xmax=10,ymin=0,ymax=10";
const coords = s => "coordinates {" + s + "}";
const mixed = coords("(0,1) (1,3) (2,4) (3,2) (4,1) (5,-1) (6,2) (7,3)");
const retained = [[0,10], [10,30], [30,20], [40,10], [60,20], [70,30]];
const decimal = "xmode=log,log basis x=10,xmin=.001,xmax=1000,ymin=0,ymax=20";

// Frozen PGF soft-path vertices in TeX pt from the lower-left axis corner.
// M/L measures connectivity, including jumps; it does not prescribe how
// many SVG paths the renderer should use.
const cases = [
  { id: "control", name: "unfiltered explicit coordinates", data: coords("(0,1) (2,4) (5,3)"),
    ops: "MLL", xy: [[0,10], [20,40], [50,30]] },
  { id: "before", name: "unstarred y installs jump after an earlier discard and includes both bounds",
    opts: "unbounded coords=discard,restrict y to domain=1:3", data: mixed, ops: "MLMLML", xy: retained },
  { id: "after", name: "discard after an unstarred y restriction connects the retained vertices",
    opts: "restrict y to domain=1:3,unbounded coords=discard", data: mixed, ops: "MLLLLL", xy: retained },
  { id: "nonfinite", name: "starred y clips signed infinities and does not turn the default discard into a jump",
    opts: "restrict y to domain*=1:3", data: coords("(0,1) (1,inf) (2,-inf) (3,nan) (4,0) (5,4) (6,2)"),
    ops: "MLLLLL", xy: [[0,10], [10,30], [20,10], [40,10], [50,30], [60,20]] },
  { id: "base2", name: "starred x clips base-two exponents and cannot rescue nonpositive input",
    axis: "xmode=log,log basis x=2,xmin=1,xmax=16,ymin=0,ymax=10", opts: "restrict x to domain*=1:3",
    data: coords("(1,0) (2,1) (4,2) (8,3) (16,4) (0,5) (-4,6) (4,7)"),
    ops: "MLLLLL", xy: [[25,0], [25,10], [50,20], [75,30], [75,40], [50,70]] },
  { id: "natural", name: "starred y uses natural-log bounds when no base is specified",
    axis: "ymode=log,xmin=0,xmax=10,ymin=1,ymax=100", opts: "restrict y to domain*=1:3",
    data: coords("(0,1) (1,2) (2,4) (3,8) (4,16) (5,100) (6,0) (7,4)"),
    ops: "MLLLLLL", xy: [[0,21.715], [10,21.715], [20,30.103], [30,45.155], [40,60.205], [50,65.145], [70,30.103]] },
  { id: "xy", name: "y reads the completed x chain even when its key comes first",
    opts: "y filter/.expression={x+y},x filter/.expression={x+2},restrict x to domain*=2:4,x filter/.append expression={\\pgfmathresult+1}",
    data: coords("(0,1) (1,2) (4,3)"), ops: "MLL", xy: [[30,40], [40,60], [50,80]] },
  { id: "recover", name: "a subsequent star clips the signed infinities produced by an unstarred restriction",
    opts: "restrict x to domain=1:3,restrict x to domain*=0:5", data: coords("(0,1)(1,2)(2,3)(3,4)(4,5)"),
    ops: "MLLLL", xy: [[50,10], [10,20], [20,30], [30,40], [0,50]] },
  { id: "replace", name: "a plot expression replaces an axis restriction but leaves its jump policy in effect",
    axis: linear + ",restrict x to domain=1:3", opts: "x filter/.expression={x+1}",
    data: coords("(0,1)(1,2)(2,nan)(3,4)(5,5)"), ops: "MLML", xy: [[10,10], [20,20], [40,40], [60,50]] },
  { id: "duplicate", name: "repeated starred keys append on opposite sides of an expression",
    opts: "restrict x to domain*=2:4,x filter/.append expression={\\pgfmathresult*2},restrict x to domain*=3:5",
    data: coords("(1,1)(3,2)(9,3)"), ops: "MLL", xy: [[40,10], [50,20], [50,30]] },
  { id: "original", name: "current-axis variables, rawx and the previous expression result are distinct",
    opts: "x filter/.expression={x+2},x filter/.append expression={x+\\pgfmathresult},"
      + "y filter/.expression={x+rawx+y},y filter/.append expression={y+\\pgfmathresult}",
    data: coords("(0,1)(1,2)(2,3)"), ops: "MLL", xy: [[20,40], [40,90], [60,140]] },
  { id: "autodrop", name: "rejected y observations do not contribute their x values to automatic limits",
    axis: "", opts: "restrict y to domain=1:3", data: coords("(-100,8)(1,1)(2,3)(100,-2)(5,2)(7,1)"),
    limits: [1,7,1,3], ops: "MLML", xy: [[0,0], [16.666,100], [66.663,50], [100,0]] },
  { id: "autostar", name: "only attained clipped values contribute to the automatic range",
    axis: "", opts: "restrict x to domain*=1:9", data: coords("(-4,10)(2,11)(4,14)(5,17)"),
    limits: [1,5,10,17], ops: "MLLL", xy: [[0,0], [25,14.285], [75,57.141], [100,100]] },
  ...["jump","discard"].map(policy => ({
    id: "sample-" + policy, name: policy + ": filters count every sample but labels count only retained points",
    opts: "domain=2:7,samples=6,x filter/.expression={\\coordindex==2 ? 20 : x},restrict x to domain=0:10,"
      + "y filter/.expression={\\coordindex+1},nodes near coords={\\coordindex},unbounded coords=" + policy,
    data: "{9}", labels: ["0","1","2","3","4"], ops: policy === "jump" ? "MLMLL" : "MLLLL",
    xy: [[20,10], [30,20], [50,40], [60,50], [70,60]]
  })),
  { id: "expr-nan", name: "a filter can return nan without a math error; a previous star leaves the jump intact",
    opts: "unbounded coords=jump,restrict y to domain*=0:6,y filter/.append expression={\\coordindex==2 ? nan : \\pgfmathresult}",
    data: coords("(1,1)(2,2)(3,3)(4,4)(5,9)"), ops: "MLML", xy: [[10,10], [20,20], [40,40], [50,60]] },
  { id: "logchain", name: "pgfmathresult receives the exponent and a later y filter sees the clipped exponent",
    axis: "xmode=log,log basis x=10,xmin=1,xmax=1000,ymin=0,ymax=10",
    opts: "x filter/.expression={\\pgfmathresult+.5},restrict x to domain*=.75:2.25,y filter/.expression={x+rawy}",
    data: coords("(1,0)(10,1)(100,2)(1000,3)"), ops: "MLLL", xy: [[25,7.5], [50,25], [75,42.5], [75,52.5]] },
  { id: "named-log", name: "x in its own log filter is still raw, while x in the y filter is the resulting exponent",
    axis: "xmode=log,log basis x=10,xmin=1,xmax=1000,ymin=0,ymax=10",
    opts: "x filter/.expression={x},restrict x to domain*=.5:2.5,y filter/.expression={x+rawx+rawy}",
    data: coords("(1,1)(2,2)(3,3)"), ops: "MLL", xy: [[33.333,30], [66.666,60], [83.332,85]] },
  { id: "log-nf", name: "log infinities and nan cannot be clipped; an earlier jump survives a star",
    axis: "xmode=log,log basis x=2,xmin=1,xmax=16,ymin=0,ymax=10", opts: "unbounded coords=jump,restrict x to domain*=.5:3.5",
    data: coords("(1,0)(2,1)(inf,2)(4,3)(8,4)(-inf,5)(16,6)(2,7)(nan,8)(4,9)(8,10)"),
    ops: "MLMLMLML", xy: [[12.5,0], [25,10], [50,30], [75,40], [87.5,60], [25,70], [50,90], [75,100]] },
  { id: "log-recover", name: "a later constant expression can replace even an empty logarithmic filter input",
    axis: decimal, opts: "restrict x to domain*=0:2,x filter/.append expression={1}",
    data: coords("(0,1)(-1,2)(inf,3)(-inf,4)(nan,5)(10,6)"), ops: "MLLLLL",
    xy: [[66.664,5], [66.664,10], [66.664,15], [66.664,20], [66.664,25], [66.664,30]] },
  { id: "decimal", name: "inclusive log bounds retain exact negative and positive powers of ten",
    axis: decimal, opts: "restrict x to domain=-2:2",
    data: coords("(.001,0)(.0099,1)(.01,2)(.0101,3)(.1,4)(1,5)(10,6)(99.9,7)(100,8)(100.1,9)(1000,10)"),
    ops: "MLLLLLL", xy: [[16.666,10], [16.738,15], [33.332,20], [49.998,25], [66.664,30], [83.323,35], [83.33,40]] },
  { id: "binary", name: "native fixed-point log2 places .25 just below -2 and 8 just above 3",
    axis: "xmode=log,log basis x=2,xmin=.125,xmax=16,ymin=0,ymax=20", opts: "restrict x to domain=-2:3",
    data: coords("(.125,0)(.249,1)(.25,2)(.251,3)(.5,4)(1,5)(2,6)(4,7)(7.99,8)(8,9)(8.01,10)(16,11)"),
    ops: "MLLLLL", xy: [[14.368,15], [28.572,20], [42.858,25], [57.142,30], [71.430,35], [85.685,40]] },
];

const sharedData = coords("(1,1)(2,3)(0,6)(2,2)(3,1)(nan,9)(2,4)(3,5)");
const siblings = [
  { id: "local", color: "red", opts: "restrict x to domain=1:3", data: sharedData,
    ops: "MLMLML", xy: [[10,10], [20,30], [20,20], [30,10], [20,40], [30,50]] },
  { id: "sibling", color: "blue", data: sharedData,
    ops: "MLLLLLL", xy: [[10,10], [20,30], [0,60], [20,20], [30,10], [20,40], [30,50]] }
];

function picture(c, native = false) {
  const gauges = c.limits ? "\\coordinate (filterLo) at (axis cs:" + c.limits[0] + "," + c.limits[2] + ");\n"
    + "\\coordinate (filterHi) at (axis cs:" + c.limits[1] + "," + c.limits[3] + ");\n" : "";
  const plots = (c.plots ?? [c]).map(p => {
    const labelProbe = native && p.labels ? "nodes near coords style={/tikz/execute at begin node={\\typeout{DFI|\\DFid|\\coordindex}}}" : "";
    const opts = ["mark=none", p.color, p.opts, labelProbe].filter(Boolean).join(",");
    const trace = native ? " \\pgfextra{\\def\\DFid{" + p.id + "}\\DFpath}" : "";
    return "\\addplot[" + opts + "] " + p.data + trace + ";";
  });
  return "\\begin{tikzpicture}\\begin{axis}[" + frame + "," + (c.axis ?? linear) + "]\n"
    + plots.join("\n") + "\n" + gauges + (native && c.limits ? "\\pgfplotsextra{\\DFlimits}\n" : "") + "\\end{axis}\\end{tikzpicture}";
}

function checkPath(c, rows) {
  assert.equal(rows.map(([op]) => op).join(""), c.ops, c.id + ": distinct subpaths and retained vertices");
  for (const [i, [,x,y]] of rows.entries()) {
    for (const [axis, value] of [x,y].entries()) {
      // A 100pt frame can differ by ~0.01pt between TeX's log tables and
      // double precision. This is far smaller than the tested displacements.
      const expected = c.xy[i][axis];
      assert.ok(Math.abs(value - expected) <= .035, c.id + ": vertex " + i + " " + "xy"[axis]
        + " was " + value + "pt, expected " + expected + "pt");
    }
  }
}

const types = { moveTo: "M", lineTo: "L" };
function pathRows(items) {
  return items.flatMap(i => i.commands.map(p => [types[p.type] ?? p.type, p.x * ptPerCm, p.y * ptPerCm]));
}

for (const c of cases) test("PGFPlots domain filter: " + c.name, () => {
  const { ir, diagnostics } = tikzToSvg("\\pgfplotsset{compat=1.18}" + picture(c));
  assert.deepEqual(diagnostics, []);
  checkPath(c, pathRows(ir.items.filter(i => i.subtype === "axis-plot")));
  if (c.limits) {
    for (const [name, pt] of [["filterLo",0], ["filterHi",100]]) {
      const p = ir.coordinates[name];
      assert.ok(p && [p.x,p.y].every(cm => Math.abs(cm * ptPerCm - pt) <= .035), c.id + ": " + name + " axis limit");
    }
  }
  if (c.labels) {
    const labels = ir.items.filter(p => p.type === "textNode");
    assert.deepEqual(labels.map(p => p.text), c.labels);
    labels.forEach((p,i) => assert.ok(Math.abs(p.x * ptPerCm - c.xy[i][0]) <= .035, "label " + p.text + " at wrong sample"));
  }
});

test("a plot-local restriction and its jump policy do not leak: compare the two native strokes to a fixed TikZ AST", () => {
  // These plain TikZ paths have no axes, filters, stylesheets or sampling.
  // Compare their geometry with the original addplots, without requiring a
  // particular stage of the parser or interpreter to implement filtering.
  const statements = siblings.map(p => ({
    type: "path", command: "draw", options: { [p.color]: true },
    path: { segments: p.xy.flatMap(([x,y], i) => [
      ...(p.ops[i] === "L" ? [{ kind: "operator", value: "--" }] : []),
      { kind: "coordinate", raw: x + "pt," + y + "pt" }
    ]) }
  }));
  const reference = interpretTikz({ type: "document", pictures: [{ type: "tikzpicture", statements }] });
  const actual = tikzToSvg("\\pgfplotsset{compat=1.18}" + picture({ plots: siblings }));
  assert.deepEqual(reference.diagnostics, []);
  assert.deepEqual(actual.diagnostics, []);
  for (const p of siblings) {
    const colorPaths = ir => ir.items.filter(item => item.type === "path" && item.style.stroke === p.color);
    const rows = pathRows(colorPaths(reference.ir));
    checkPath({ id: p.id, ops: rows.map(([op]) => op).join(""), xy: rows.map(([,x,y]) => [x,y]) },
      pathRows(colorPaths(actual.ir)));
  }
});

test("installed PGFPlots replays the frozen domain-filter paths", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1 to replay"
}, () => {
  const preamble = readFileSync(new URL("./helpers/pgfplots-domain-filter-oracle.tex", import.meta.url), "utf8");
  const dir = mkdtempSync(join(tmpdir(), "pgfplots-domain-"));
  try {
    writeFileSync(join(dir, "probe.tex"), [preamble, "\\begin{document}",
      ...cases.map(c => "\\def\\DFid{" + c.id + "}" + picture(c, true) + "\\par"),
      picture({ plots: siblings }, true), "\\end{document}"].join("\n"));
    const run = spawnSync(process.env.QA_LATEX_ENGINE || "pdflatex", ["-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", "probe.tex"],
      { cwd: dir, timeout: 30000, encoding: "utf8" });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stdout.slice(-2000));
    const log = readFileSync(join(dir, "probe.log"), "utf8").split(/\r?\n/);
    for (const c of [...cases, ...siblings]) {
      const prefix = "DFP|" + c.id + "|";
      const rows = log.filter(s => s.startsWith(prefix)).map(s => s.slice(prefix.length).split("|"));
      checkPath(c, rows.map(([op, x, y]) => [op, Number(x), Number(y)]));
      if (c.limits) {
        const limits = log.filter(s => s.startsWith("DFR|" + c.id + "|")).map(s => s.split("|").slice(2).map(Number));
        assert.deepEqual(limits, [c.limits], c.id + ": native linear survey limits");
      }
      if (c.labels) assert.deepEqual(log.filter(s => s.startsWith("DFI|" + c.id + "|")).map(s => s.split("|")[2]), c.labels);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
