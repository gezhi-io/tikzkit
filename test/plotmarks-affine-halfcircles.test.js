import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";

const tex = String.raw, ptPerCm = 72.27 / 2.54, unit = 100;
const header = tex`\documentclass{article}\usepackage{pgfplots}\usetikzlibrary{plotmarks}\pgfplotsset{compat=1.18}`;
const picture = body => tex`\begin{tikzpicture}${body}\end{tikzpicture}`;
const render = body => {
  const result = tikzToSvg(header + picture(body), { unit, margin: 0 });
  assert.deepEqual(result.diagnostics, []);
  return result;
};
const xy = p => [p.x * ptPerCm, p.y * ptPerCm];
function near(got, want, label, eps = .004) {
  assert.ok(got?.length === want.length && got.every((v, i) => Math.abs(v - want[i]) <= eps),
    `${label}: got [${got}], expected [${want}] pt`);
}
const stretch = "xscale=2,yscale=.5,xshift=2pt,yshift=-2pt";
const reflected = "xslant=.5,rotate=90,xscale=-1.5,yscale=.75,xshift=2pt,yshift=-1pt";
const pen = "draw=red,fill=blue,line width=1.3pt,line cap=round,line join=bevel,dash pattern=on 2pt off 1pt";
const local = stretch + "," + pen;
const options = (mark, color, transform = local) =>
  `mark=${mark},mark size=4pt,${color == null ? "" : "mark color=" + color + ","}mark options={${transform}}`;
const direct = opts => tex`\draw[only marks,black,line width=.4pt,${opts}] plot coordinates {(20pt,30pt)};`;
const axis = opts => tex`\begin{axis}[hide axis,scale only axis,width=40pt,height=60pt,
  xmin=0,xmax=1,ymin=0,ymax=1,clip=false]
  \addplot[only marks,black,line width=.4pt,${opts}] coordinates {(.5,.5)};\end{axis}`;
const fills = ir => ir.items.filter(p => p.type === "path" && p.style.fill !== "none" &&
  p.commands.some(c => c.type === "curveTo" || c.type === "lineTo"));

for (const [name, source] of [["direct TikZ", direct], ["PGFPlots", axis]]) {
  test(name + ": the upper starred fill follows both transformed axes and the local shift", () => {
    const { ir } = render(source(options("halfcircle*", "none")));
    const halves = fills(ir);
    assert.equal(halves.length, 1, "mark color=none omits just the lower half");
    const commands = halves[0].commands;
    near(xy(commands[0]), [32, 29], "upper starts on transformed +x radius");
    const quarter = commands.find(c => c.type === "curveTo");
    assert.ok(quarter, "curved half outline");
    near(xy(quarter), [24, 31], "0 to 180 degrees goes through transformed +y");
  });
}

// Each document is both the renderer input and the source for the PDF oracle.
// A local /pgf key must override the outer, unqualified mark color in order.
const variants = [
  ["plainDefault", "halfcircle", "", "", "white"],
  ["plainNone", "halfcircle", "/pgf/mark color=none", "", null],
  ["plainColor", "halfcircle", "/pgf/mark color=green", "", "green"],
  ["starColor", "halfcircle*", "mark color=green", "", "green"],
  ["starNone", "halfcircle*", "mark color=green", "/pgf/mark color=none", null],
  ["starEmpty", "halfcircle*", "mark color=none", "/pgf/mark color={}", "white"],
  ["starDot", "halfcircle*", "mark color=none", "/pgf/mark color=.", "green"]
];
const markOptions = (mark, outer, inside) => [`mark=${mark}`, "mark size=4pt", outer,
  `mark options={${[reflected, "color=green", pen, inside].filter(Boolean).join(",")}}`].filter(Boolean).join(",");
const pgfRgb = { black: [0,0,0], white: [255,255,255], blue: [0,0,255], red: [255,0,0], green: [0,255,0] };
const cases = [];
for (const [mode, source] of [["direct", direct], ["axis", axis]]) {
  for (const [variant, mark, outer, inside, lower] of variants) {
    const id = mode + variant, body = source(markOptions(mark, outer, inside));
    cases.push({ id, body });
    test(id + ": independent upper, secondary and outline inks and local pen", () => {
      const parts = svgPaint(render(body).svg);
      const upper = mark === "halfcircle*";
      const expected = [...(upper ? ["blue"] : []), ...(lower ? [lower] : [])];
      assert.deepEqual(parts.map(p => p.fill), [...expected.map(c => pgfRgb[c]), null]);
      assert.deepEqual(parts.map(p => p.stroke), [...expected.map(() => null), [255, 0, 0]]);
      checkPen(parts.at(-1), 1.3, "round", "bevel", [2, 1]);
      // The reflection and shear send +x to (-3,-6) and +y to (-3,0)
      // in pt; the local shift sends the symbol center to (19.25,27).
      for (const [i, half] of parts.slice(0, -1).entries()) {
        const sign = upper && i === 0 ? 1 : -1;
        near(half.ops[0].slice(1), [19.25 - sign * 3, 27 - sign * 6], id + " arc start");
        near(half.ops.find(([op]) => op === "c").slice(-2), [19.25 - sign * 3, 27], id + " arc midpoint");
      }
      assert.equal(parts.at(-1).ops.filter(([op]) => op === "l").length, upper ? 0 : 1, "stroked diameters");
    });
  }
}

const legendPen = "draw=blue,fill=red,/pgf/mark color=green,line width=.85pt,line cap=rect,line join=round,dash pattern=on 1pt off 3pt";
const legend = tex`\begin{axis}[hide axis,scale only axis,width=40pt,height=60pt,xmin=0,xmax=1,ymin=0,ymax=1,
  clip=false,legend pos=north west,legend style={draw=none,fill=none},
  legend image post style={mark options={${reflected},${legendPen}}}]
  \addplot[black,line width=.4pt,${options("halfcircle*", "none")}] coordinates {(.25,.5)(.75,.5)};
  \addlegendentry{L}\end{axis}`;
const legendPlain = tex`\begin{axis}[hide axis,scale only axis,width=40pt,height=60pt,xmin=0,xmax=1,ymin=0,ymax=1,
  clip=false,legend pos=north west,legend style={draw=none,fill=none}]
  \addplot[black,line width=.4pt,${markOptions("halfcircle", "/pgf/mark color=none", "")}]
    coordinates {(.25,.5)(.75,.5)};\addlegendentry{L}\end{axis}`;
cases.push({ id: "legendStar", body: legend, hasLegend: true }, { id: "legendPlain", body: legendPlain, hasLegend: true });

const nums = s => (s.match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
function ink(color) {
  if (!color || color === "none") return null;
  if (color.startsWith("rgb(")) return nums(color);
  if (color === "green") return [0, 128, 0]; // CSS green is not xcolor green.
  assert.ok(Object.hasOwn(pgfRgb, color), "unexpected fixture SVG color " + color);
  return pgfRgb[color];
}
const identity = [1, 0, 0, 1, 0, 0];
const mul = ([a,b,c,d,e,f], [g,h,i,j,k,l]) => [a*g+c*h,b*g+d*h,a*i+c*j,b*i+d*j,a*k+c*l+e,b*k+d*l+f];
function mapped(m, op, args) {
  const [a,b,c,d,e,f] = m, row = [op];
  for (let i = 0; i < args.length; i += 2) row.push(a*args[i]+c*args[i+1]+e, b*args[i]+d*args[i+1]+f);
  return row;
}
// A PGF circle can leave a nonpainting moveto at its center after closepath.
const physical = ops => ops.filter(([op], i) => op !== "m" || (ops[i + 1] && ops[i + 1][0] !== "m"));
function svgTransform(raw) {
  let m = identity;
  for (const [, name, values] of (raw ?? "").matchAll(/(\w+)\(([^)]*)\)/g)) {
    const args = nums(values), [a, b] = args;
    if (name === "matrix") m = mul(m, args);
    else if (name === "translate") m = mul(m, [1, 0, 0, 1, a, b ?? 0]);
    else if (name === "scale") m = mul(m, [a, 0, 0, b ?? a, 0, 0]);
    else assert.fail("unexpected fixture SVG transform " + name);
  }
  return m;
}
// Read the materialized SVG, including the actual legend sample. No axes,
// complex glyphs or backgrounds are painted in these controlled fixtures.
function svgPaint(svg) {
  const paths = [], s = ptPerCm / unit, groups = [[s, 0, 0, -s, 0, 0]];
  const body = svg.replace(/<defs\b[\s\S]*?<\/defs>/g, "");
  for (const [tag, name] of body.matchAll(/<(\/?g|path)\b[^>]*>/g)) {
    if (name === "/g") { groups.pop(); continue; }
    const attrs = Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
    const m = mul(groups.at(-1), svgTransform(attrs.transform));
    if (name === "g") { groups.push(m); continue; }
    const stroke = ink(attrs.stroke), fill = ink(attrs.fill);
    if (!stroke && !fill) continue;
    const tokens = attrs.d.match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?|[a-z]/gi) ?? [];
    const ops = [];
    for (let i = 0; i < tokens.length;) {
      const op = tokens[i++], n = { M: 2, L: 2, C: 6, Z: 0 }[op];
      assert.notEqual(n, undefined, "unexpected fixture SVG operator " + op);
      ops.push(mapped(m, op === "Z" ? "h" : op.toLowerCase(), tokens.slice(i, i + n).map(Number)));
      i += n;
    }
    const length = Math.sqrt(Math.abs(m[0]*m[3] - m[1]*m[2]));
    const visible = physical(ops);
    if (visible.length) paths.push({ ops: visible, stroke, fill, width: Number(attrs["stroke-width"]) * length,
      cap: attrs["stroke-linecap"] ?? "butt", join: attrs["stroke-linejoin"] ?? "miter",
      dash: nums(attrs["stroke-dasharray"] ?? "").map(v => v * length) });
  }
  return paths;
}
function checkPen(part, width, cap, join, dash) {
  near([part.width, ...part.dash], [width, ...dash], "physical pen and dash");
  assert.equal(part.cap, cap);
  assert.equal(part.join, join);
}
function shiftPath(p, dx, dy) {
  return { ...p, ops: p.ops.map(([op, ...pts]) => [op, ...pts.map((v, i) => v + (i % 2 ? dy : dx))]) };
}
// Native line legend: the symbol is placed on the middle point of its
// 0/.3/.6cm sample line. Use the independently painted line as ruler, not
// the marker's own center: a lost or wrongly composed mark shift must fail.
function splitLegend(parts) {
  const lines = parts.filter(p => !p.fill && p.stroke?.every(v => v === 0) && p.ops.every(([op]) => op === "m" || op === "l"));
  assert.equal(lines.length, 2, "data and materialized legend sample lines");
  const line = lines[1], first = line.ops[0].slice(1), last = line.ops.at(-1).slice(1);
  near([last[0] - first[0], last[1] - first[1]], [.6 * ptPerCm, 0], "sample ruler");
  const i = parts.indexOf(line), x = (first[0] + last[0]) / 2, y = (first[1] + last[1]) / 2;
  return { data: parts.slice(0, i).filter(p => p !== lines[0]), sample: parts.slice(i + 1).map(p => shiftPath(p, -x, -y)) };
}
test("the materialized legend replaces the mark transform and pen without changing data marks", () => {
  const { data, sample } = splitLegend(svgPaint(render(legend).svg));
  assert.deepEqual(data.map(p => p.fill), [[0, 0, 255], null, [0, 0, 255], null]);
  near(data[0].ops[0].slice(1), [22, 29], "first data mark");
  near(data[2].ops[0].slice(1), [42, 29], "second data mark");
  checkPen(data[1], 1.3, "round", "bevel", [2, 1]);
  assert.deepEqual(sample.map(p => p.fill), [[255, 0, 0], [0, 255, 0], null]);
  assert.deepEqual(sample[2].stroke, [0, 0, 255]);
  checkPen(sample[2], .85, "square", "round", [1, 3]);
  near(sample[0].ops[0].slice(1), [-3.75, -9], "legend +x radius and shift");
  near(sample[0].ops[1].slice(-2), [-3.75, -3], "legend +y radius and shift");
  near(sample[1].ops[1].slice(-2), [2.25, -3], "legend -y radius and shift");
});
test("the unstarred legend retains its reflected diameter with no secondary fill", () => {
  const { data, sample } = splitLegend(svgPaint(render(legendPlain).svg));
  assert.equal(data.length, 2);
  assert.deepEqual(sample.map(p => [p.stroke, p.fill]), [[[255, 0, 0], null]]);
  assert.deepEqual(sample[0].ops.map(r => r[0]), ["m", "l", "m", "c", "c", "c", "c", "h"]);
  near(sample[0].ops[0].slice(1), [2.25, 3], "legend diameter start");
  near(sample[0].ops[1].slice(1), [-3.75, -9], "legend diameter end");
  checkPen(sample[0], 1.3, "round", "bevel", [2, 1]);
});

// The markers are delimited *in the original picture*. The PDF graphics
// stack matters: PGFPlots ships the legend in its own translated TeX box.
function pdfPaint(pdf, id) {
  const block = pdf.split("/HC" + id + " BMC")[1]?.split("EMC")[0];
  assert.ok(block, "missing PDF probe " + id);
  const k = 72.27 / 72, paths = [], stack = [];
  let args = [], ops = [], st = { m: [k,0,0,k,0,0], stroke: [0,0,0], fill: [0,0,0],
    width: .4, cap: "butt", join: "miter", dash: [] };
  for (const word of block.match(/\[[^\]]*\]|\S+/g)) {
    if (Number.isFinite(Number(word))) { args.push(Number(word)); continue; }
    if (word.startsWith("[")) { args.push(word); continue; }
    switch (word) {
      case "q": stack.push(st); st = { ...st }; break;
      case "Q": st = stack.pop(); break;
      case "cm": st.m = mul(st.m, args); break;
      case "w": st.width = args[0] * k; break;
      case "J": st.cap = ["butt", "round", "square"][args[0]]; break;
      case "j": st.join = ["miter", "round", "bevel"][args[0]]; break;
      case "d": st.dash = nums(args[0]).map(v => v * k); break;
      case "RG": case "rg": case "G": case "g": {
        const rgb = (args.length === 1 ? Array(3).fill(args[0]) : args).map(v => Math.round(255 * v));
        st[word === word.toUpperCase() ? "stroke" : "fill"] = rgb;
        break;
      }
      case "m": case "l": case "c": case "h": ops.push(mapped(st.m, word, args)); break;
      case "re": {
        const [x,y,w,h] = args;
        for (const [op, ...v] of [["m",x,y],["l",x+w,y],["l",x+w,y+h],["l",x,y+h],["h"]]) ops.push(mapped(st.m, op, v));
        break;
      }
      case "n": ops = []; break;
      case "S": case "f": case "B": {
        const visible = physical(ops);
        if (visible.length) paths.push({ ...st, ops: visible, fill: word === "S" ? null : st.fill, stroke: word === "f" ? null : st.stroke });
        ops = [];
        break;
      }
    }
    args = [];
  }
  return paths;
}
function comparePaint(got, want, id) {
  assert.equal(got.length, want.length, id + " paint actions");
  got.forEach((p, i) => {
    const ref = want[i], label = id + " action " + i;
    assert.deepEqual([p.fill, p.stroke], [ref.fill, ref.stroke], label + " fill/stroke inks");
    if (p.stroke) checkPen(p, ref.width, ref.cap, ref.join, ref.dash);
    // PDF f implicitly closes its subpath; an explicit close on a fill-only
    // half has the same physical edge. Never remove a stroked divider.
    const closed = a => a.fill && !a.stroke && a.ops.at(-1)[0] !== "h" ? [...a.ops, ["h"]] : a.ops;
    const actual = closed(p), expected = closed(ref);
    assert.deepEqual(actual.map(r => r[0]), expected.map(r => r[0]), label + " painted contour");
    actual.forEach((r, j) => near(r.slice(1), expected[j].slice(1), label + " vertex/controls " + j));
  });
}
test("native PDF: affine data and legend contours, paint order, inks and physical outline pen", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1 to replay"
}, async t => {
  const dir = mkdtempSync(join(tmpdir(), "plotmarks-affine-halfcircles-"));
  try {
    const fixtures = cases.map(({ id, body }) => picture(tex`\pgfsysprotocol@literal{/HC${id} BMC}${body}\pgfsysprotocol@literal{EMC}`));
    writeFileSync(join(dir, "probe.tex"), header + tex`\pdfcompresslevel=0\pdfobjcompresslevel=0\pagestyle{empty}
      \makeatletter\begin{document}${fixtures.join("\n\n")}\end{document}`);
    execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex", ["-no-shell-escape", "-halt-on-error",
      "-interaction=nonstopmode", "probe.tex"], { cwd: dir, timeout: 30000 });
    const pdf = readFileSync(join(dir, "probe.pdf"), "latin1");
    for (const { id, body, hasLegend } of cases) await t.test(id, () => {
      const actual = svgPaint(render(body).svg), native = pdfPaint(pdf, id);
      if (!hasLegend) return comparePaint(actual, native, id);
      const a = splitLegend(actual), b = splitLegend(native);
      comparePaint(a.data, b.data, id + " data");
      comparePaint(a.sample, b.sample, id + " sample relative to its line");
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
