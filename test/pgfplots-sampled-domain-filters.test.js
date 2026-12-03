import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parseAddplots, tikzToSvg } from "../src/internal.js";
import { parseOptions } from "../src/engine/options.js";
import { sampledAddplotData } from "../src/pgfplots/addplotData.js";
import { sampleFunctionBars } from "../src/pgfplots/bars.js";
import { filterUnboundedCoordinates } from "../src/pgfplots/coordinates.js";
import { computeAxisRanges } from "../src/pgfplots/rangeResolver.js";

const square = "set xrange [-2:2]; set yrange [0:1]; set samples 5; plot x==0 ? 1/0 : x*x";
const raw = { data: "gnuplot[raw gnuplot]{" + square + "}", limits: [-2,2,1,3],
  points: [[-2,3],[-1,1],[1,1],[2,3]], indices: [0,1,3,4] };
// Survey results in data units. Upper-case operations are the independently
// observed moves/lines of the painted soft path (not inferred from the gap).
const cases = [
  { id: "reciprocal", axis: "domain=-1:1,samples=3", opts: "restrict y to domain*=-2:2", data: "{1/x}",
    limits: [-1,1,-1,2], points: [[-1,-1],[0,2],[1,1]], indices: [0,1,2], ops: "MLL" },
  { id: "negative-pole", axis: "domain=-1:1,samples=3", opts: "restrict y to domain*=-2:2", data: "({x},{-1/x})",
    limits: [-1,1,-2,1], points: [[-1,1],[0,-2],[1,-1]], indices: [0,1,2], ops: "MLL" },
  { id: "function", axis: "domain=-2:2,samples=5", opts: "restrict y to domain=1:4", data: "{x^2}",
    limits: [-2,2,1,4], points: [[-2,4],[-1,1],[1,1],[2,4]], indices: [0,1,3,4], ops: "MLML" },
  { id: "parametric", axis: "domain=0:4,samples=5", opts: "restrict x to domain*=0:4,restrict y to domain*=1:3",
    data: "({2*x-2},{4-x})", limits: [0,4,1,3], points: [[0,3],[0,3],[2,2],[4,1],[4,1]], indices: [0,1,2,3,4], ops: "MLLLL" },
  { id: "default", axis: "domain=0:24,restrict x to domain=9.8:12.2", data: "{x}",
    limits: [10,12,10,12], points: [[10,10],[11,11],[12,12]], indices: [10,11,12], ops: "MLL" },
  { id: "undefined", axis: "domain=-2:2,samples=5", opts: "restrict x to domain=-2:2",
    data: "({x},{x == 0 ? sqrt(-1) : x})", limits: [-2,2,-2,2], points: [[-2,-2],[-1,-1],[1,1],[2,2]], indices: [0,1,3,4], ops: "MLML" },
  { id: "endpoint", axis: "domain=0:3,samples=4", opts: "restrict x to domain=0:3",
    data: "{x == 0 ? sqrt(-1) : x}", limits: [1,3,1,3], points: [[1,1],[2,2],[3,3]], indices: [1,2,3], ops: "MLL" },
  { ...raw, id: "raw", axis: "empty line=none", opts: "unbounded coords=jump,restrict y to domain*=1:3", ops: "MLML" },
  { ...raw, id: "rawauto", axis: "empty line=auto", opts: "restrict y to domain*=1:3", ops: "MLML" },
  { ...raw, id: "rawnan", axis: "empty line=nan", opts: "restrict y to domain*=1:3", ops: "MLLL" },
];

const limits = r => [r.xMin, r.xMax, r.yMin, r.yMax];
const statement = c => "\\addplot[mark=none," + (c.opts ?? "") + "] " + c.data;
const picture = (c, native = false) => "\\begin{tikzpicture}\\begin{axis}[" +
  "hide axis,scale only axis,width=100pt,height=100pt,enlargelimits=false," + c.axis + "]\n" +
  statement(c) + (native ? " \\pgfextra{\\DFpath};\\pgfplotsextra{\\DFlimits}" : ";") + "\n\\end{axis}\\end{tikzpicture}";

function plotCommands(source) {
  const { ir, diagnostics } = tikzToSvg(source);
  assert.deepEqual(diagnostics, []);
  return ir.items.filter(p => p.subtype === "axis-plot").map(p => p.commands);
}

function checkPath(c, rows) {
  assert.equal(rows.map(row => row[0]).join(""), c.ops, c.id);
  const [xmin, xmax, ymin, ymax] = c.limits;
  c.points.forEach(([x,y], i) => {
    const [, tx, ty] = rows[i];
    assert.ok(Math.abs(tx - 100*(x-xmin)/(xmax-xmin)) < .035 &&
      Math.abs(ty - 100*(y-ymin)/(ymax-ymin)) < .035, c.id + ": vertex " + i + " at " + [tx, ty] + "pt");
  });
}

for (const c of cases) test("sampled domain filters: " + c.id + " survey and paint", () => {
  const axis = parseOptions("enlargelimits=false," + c.axis);
  const plots = filterUnboundedCoordinates(parseAddplots(statement(c) + ";"), axis);
  assert.deepEqual(limits(computeAxisRanges(axis, plots)), c.limits);
  const [plot] = plots;
  const points = plot.type === "coordinates" ? plot.points : sampledAddplotData(plot, axis, {});
  assert.deepEqual(points.map(({ x,y }) => [x,y]), c.points);
  assert.deepEqual(points.map(p => p.sourceIndex), c.indices);
  const commands = plotCommands("\\pgfplotsset{compat=1.18}" + picture(c)).flat();
  checkPath(c, commands.map(p => [{ moveTo: "M", lineTo: "L" }[p.type], p.x * 72.27/2.54, p.y * 72.27/2.54]));
});

test("filtered survey and paint honor the same sample grid, explicit samples and renderer cap", () => {
  for (const data of ["{x}", "({x},{x})"]) {
    for (const [keys, opts, expected] of [
      ["domain=0:8,restrict x to domain=1.9:4.1", { pgfplotsSamples: 9 }, [2,3,4]],
      ["domain=0:100,samples=101,restrict x to domain=39.9:42.1", {}, [40,41,42]],
      ["domain=0:8,samples=9,restrict x to domain=1:8", { pgfplotsSamples: 5, pgfplotsMaxSamples: 3 }, [4,8]],
      ["samples at={4,1,3,2},restrict x to domain=2:4", {}, [4,3,2]]
    ]) {
      const axis = parseOptions("enlargelimits=false," + keys), plots = parseAddplots("\\addplot " + data + ";");
      const lo = Math.min(...expected), hi = Math.max(...expected);
      assert.deepEqual(limits(computeAxisRanges(axis, plots, opts)), [lo,hi,lo,hi]);
      assert.deepEqual(sampledAddplotData(plots[0], axis, {}, opts).map(p => p.x), expected);
    }
  }
});

test("a wholly rejected function does not survey its domain or paint a fallback line", () => {
  const axis = { enlargelimits: false, domain: "0:24" };
  const body = "\\addplot[restrict y to domain=100:200]{x};";
  const empty = parseAddplots(body);
  assert.deepEqual(limits(computeAxisRanges(axis, empty)), [0,1,0,1]);
  assert.deepEqual(sampledAddplotData(empty[0], axis, {}), []);
  assert.deepEqual(limits(computeAxisRanges(axis, parseAddplots(body + "\\addplot coordinates {(2,3)(4,5)};"))), [2,4,3,5]);
});

test("tick=data uses only the accepted observations of the first sampled series", () => {
  const { ir, diagnostics } = tikzToSvg(String.raw`\begin{tikzpicture}\begin{axis}[
    xmin=0,xmax=4,ymin=0,ymax=10,enlargelimits=false,xtick=data,ytick=\empty]
    \addplot[domain=0:4,samples=5,restrict y to domain=0:10] {x==2 ? 11 : x};
    \end{axis}\end{tikzpicture}`);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(ir.items.filter(item => item.type === "textNode").map(item => item.text), ["0","1","3","4"]);
});

test("painting reuses the observations from the range survey", () => {
  const axis = { domain: "0:24", "restrict x to domain": "9.8:12.2", enlargelimits: false };
  const [plot] = parseAddplots("\\addplot {x};");
  let reads = 0;
  Object.defineProperty(plot, "expression", { get() { reads++; return "x"; } });
  computeAxisRanges(axis, [plot]);
  const points = sampledAddplotData(plot, axis, {});
  assert.equal(sampledAddplotData(plot, axis, {}), points);
  assert.equal(reads, 1);
});

test("expression bars and prepared raw coordinates execute a non-idempotent chain once", () => {
  const opts = "restrict y to domain=1:3,restrict y to domain*=0:4";
  for (const data of ["{x}", "({x},{x})", "gnuplot[raw gnuplot]{set xrange [0:4];set samples 5;plot x}"]) {
    const axis = parseOptions("ybar,domain=0:4,samples=5," + opts);
    const plots = filterUnboundedCoordinates(parseAddplots("\\addplot " + data + ";"), axis);
    const [bar] = sampleFunctionBars(plots, axis);
    assert.deepEqual(bar.points.map(p => p.y), [4,1,2,3,0]);
    assert.deepEqual(bar.points.map(p => p.sourceIndex), [0,1,2,3,4]);
  }
});

test("chi-squared PDF curves depend on the PGFPlots restriction, not the gnuplot yrange", () => {
  const source = readFileSync(new URL("./fixtures/examples/latex-examples/2d-chi-squared-pdf.tex", import.meta.url), "utf8");
  const curves = plotCommands(source);
  assert.deepEqual(curves.map(path => path.length), [758,800,800,800,800,800]);
  assert.deepEqual(plotCommands(source.replace("set yrange [0.00000:0.500000];", "set yrange [0:0.01];")), curves);
  assert.deepEqual(plotCommands(source.replace("restrict y to domain = 0:0.5,", "")).map(path => path.length), Array(6).fill(800));
});

test("installed PGFPlots replays sampled limits and soft paths without shell escape", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1 to replay"
}, () => {
  const dir = mkdtempSync(join(tmpdir(), "pgfplots-sampled-domain-"));
  try {
    const preamble = readFileSync(new URL("./helpers/pgfplots-domain-filter-oracle.tex", import.meta.url), "utf8");
    // Only replace the gnuplot producer. PGFPlots still reads and classifies
    // the table itself: i=in range, o=out of range, u=undefined.
    writeFileSync(join(dir, "prepared.table"), "-2 4 o\n-1 1 i\n0 0 u\n1 1 i\n2 4 o\n");
    writeFileSync(join(dir, "probe.tex"), [preamble, "\\def\\pgfplotgnuplot[#1]#2{\\pgfplotxyfile{prepared.table}}",
      "\\begin{document}", ...cases.map(c => "\\def\\DFid{" + c.id + "}" + picture(c, true) + "\\par"), "\\end{document}"].join("\n"));
    execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex", ["-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", "probe.tex"],
      { cwd: dir, stdio: "pipe", timeout: 30000 });
    const log = readFileSync(join(dir, "probe.log"), "utf8").split(/\r?\n/);
    for (const c of cases) {
      const rows = tag => log.filter(s => s.startsWith(tag + "|" + c.id + "|")).map(s => s.split("|").slice(2));
      assert.deepEqual(rows("DFR").map(parts => parts.map(Number)), [c.limits], c.id);
      checkPath(c, rows("DFP").map(([op,x,y]) => [op, Number(x), Number(y)]));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
