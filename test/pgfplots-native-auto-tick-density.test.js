import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";

const ptPerCm = 72.27 / 2.54;
const csv = readFileSync(new URL("./fixtures/examples/latex-examples/csv-line-plot-two-axes.tex", import.meta.url), "utf8");
const resourceDir = fileURLToPath(new URL("./fixtures/examples/resources/csv-line-plot-two-axes/", import.meta.url));
const axisPattern = /\\begin\{axis\}\[[\s\S]*?\\end\{axis\}/g;
const csvTicks = [0, 50, 100, 150, 200, 250, 300];

function render(source) {
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text",
    pgfplotsTableResolver: name => readFileSync(join(resourceDir, name), "utf8") });
  assert.deepEqual(result.diagnostics, []);
  return result.ir.items;
}

function near(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 0.04, `${label}: got ${actual}pt, expected ${expected}pt`);
}

const strokes = (items, subtype) => items.filter(i => i.subtype === subtype && i.style.stroke !== "none").map(i => i.commands);
const tickLabels = items => items.filter(i => i.type === "textNode").map(i => Number(i.text.replaceAll("\u2212", "-")));

test("CSV right ticks stay 50 apart both standalone and after the original middle axis", () => {
  const axes = [...csv.matchAll(axisPattern)];
  assert.equal(axes.length, 2);
  for (const [label, source] of [["standalone", csv.replace(axes[0][0], "")], ["overlaid", csv]]) {
    const items = render(source);
    const right = strokes(items, "axis-frame").find(([a, b]) => a.x === b.x);
    assert.ok(right, `${label} painted right border`);
    const labels = items.filter(i => i.type === "textNode" && i.x > right[0].x && /^\d+$/.test(i.text));
    assert.deepEqual(labels.map(i => Number(i.text)), csvTicks, label);
  }
});

const picture = body => String.raw`\begin{tikzpicture}${body}\end{tikzpicture}`;
const axis = (keys, coordinates) => String.raw`\begin{axis}[${keys}]
  \addplot[mark=none] coordinates {${coordinates}};\end{axis}`;

// Both axes request exactly the same outer dimensions. Only the secondary
// decides whether they include the 45pt reserve (pgfplots.scaling.code.tex).
const sizeKeys = "width=9cm,height=6cm,xmin=0,xmax=2,ymin=-45,ymax=205";
const quietPrimary = axis(String.raw`${sizeKeys},xtick=\empty,ytick=\empty`, "(0,-45)(2,205)");
const sizeCases = [
  { id: "reserved", option: "", width: 211.072, height: 125.713, ticks: [0, 100, 200] },
  { id: "inner", option: ",scale only axis", width: 256.073, height: 170.715, ticks: [0, 50, 100, 150, 200] },
  { id: "minimum", option: ",try min ticks=6", width: 211.072, height: 125.713, ticks: [0, 50, 100, 150, 200] }
];
const secondary = c => axis(sizeKeys + ",hide x axis,axis y line*=right" + c.option, "(0,-45)(2,205)");

for (const c of sizeCases) {
  test(`right ticks use the secondary's own size and minimum: ${c.id}`, () => {
    const items = render(picture(quietPrimary + secondary(c)));
    assert.deepEqual(tickLabels(items), c.ticks);
    const paths = strokes(items, "axis-plot");
    assert.equal(paths.length, 2);
    // The second series connects explicit frame corners. No border is painted on its x axis.
    near((paths[1].at(-1).x - paths[1][0].x) * ptPerCm, c.width, "width");
    near((paths[1].at(-1).y - paths[1][0].y) * ptPerCm, c.height, "height");
  });
}

// Native pt offsets above the southwest anchor. TeX's fixed-point 10% pad
// is not exactly 0.1, so compare physical lengths within 0.04 TeX pt.
const padCases = [
  { id: "margins", pad: ".6", tall: true, data: [54.546, 145.455], ticks: [-5, 5, 10, 15] },
  { id: "both", pad: "true", data: [8.750, 96.249], ticks: [5, 10] },
  { id: "auto", pad: "auto", data: [0, 104.999], ticks: [2, 4, 6, 8, 10] },
  { id: "negativeFactor", pad: "-0.1", data: [0, 104.999], ticks: [2, 4, 6, 8, 10] },
  { id: "upperRelative", pad: "{upper,value=0.25}", data: [0, 84.000], ticks: [5, 10] },
  { id: "absLast", pad: "{upper,abs=3}", data: [19.688, 85.313], ticks: [5, 10] },
  { id: "upperLast", pad: "{abs=3,upper}", data: [0, 80.768], ticks: [5, 10] },
  { id: "negativeRange", pad: "{abs=3,lower}", min: -12, max: -2,
    data: [24.230, 104.998], ticks: [-15, -10, -5] }
];
const padAxis = c => axis(String.raw`axis lines=middle,width=240pt,height=${c.tall ? 245 : 150}pt,
  xmin=0,xmax=10,ymin=${c.min ?? 0},ymax=${c.max ?? 10},enlarge y limits=${c.pad},xtick=\empty,grid=major`,
  `(0,${c.min ?? 0})(10,${c.max ?? 10})`);

for (const c of padCases) {
  test(`bounded middle y axis: ${c.id} plans, positions and paints the enlarged interval`, () => {
    const items = render(picture(padAxis(c)));
    assert.deepEqual(tickLabels(items), c.ticks);
    const vert = strokes(items, "axis-line").find(([a, b]) => a.x === b.x);
    const [series] = strokes(items, "axis-plot");
    const aboveBottom = p => (p.y - vert[0].y) * ptPerCm;
    near(aboveBottom(vert[1]), c.tall ? 200 : 105, "frame height");
    near(aboveBottom(series[0]), c.data[0], "lower data limit");
    near(aboveBottom(series.at(-1)), c.data[1], "upper data limit");
    for (const subtype of ["axis-tick", "axis-grid-line"]) {
      const lines = strokes(items, subtype).filter(([a, b]) => a.y === b.y);
      assert.equal(lines.length, c.ticks.length, subtype);
      const min = c.min ?? 0, max = c.max ?? 10;
      for (const [i, value] of c.ticks.entries()) {
        near(aboveBottom(lines[i][0]), c.data[0] + (value - min) / (max - min) * (c.data[1] - c.data[0]),
          `${subtype} at ${value}`);
      }
    }
  });
}

const xOnly = axis(String.raw`axis lines=middle,width=9cm,height=5cm,xmin=-65,xmax=220,
  ymin=-3,ymax=9,enlarge x limits=true,ytick=\empty`, "(-65,-3)(220,9)");
const xTicks = [-50, 50, 100, 150, 200];
test("x-only enlargement changes the horizontal data interval but not the vertical one", () => {
  const items = render(picture(xOnly));
  assert.deepEqual(tickLabels(items), xTicks);
  const lines = strokes(items, "axis-line");
  const h = lines.find(([a, b]) => a.y === b.y), v = lines.find(([a, b]) => a.x === b.x);
  near((h[1].x - h[0].x) * ptPerCm, 211.075, "width");
  near((v[1].y - v[0].y) * ptPerCm, 97.247, "height");
  near((v[0].x - h[0].x) * ptPerCm, 57.707, "origin x from left");
  near((h[0].y - v[0].y) * ptPerCm, 24.312, "origin y from bottom");
  const [path] = strokes(items, "axis-plot");
  near((path[0].x - h[0].x) * ptPerCm, 17.590, "raw xmin");
  near((path.at(-1).x - h[0].x) * ptPerCm, 193.485, "raw xmax");
  near((path[0].y - v[0].y) * ptPerCm, 0, "unchanged ymin");
  near((path.at(-1).y - v[1].y) * ptPerCm, 0, "unchanged ymax");
});

// Read pgfplotsticks.code.tex's *painted* tick labels, not its unfiltered
// candidate list. The point probes use PGF's named anchors after axis layout.
const dump = (id, shape, anchor) => String.raw`\pgfpointanchor{${shape}}{${anchor}}\pgfgetlastxy{\px}{\py}\typeout{DENSITY ${id} \px,\py}`;
function probe(body, id, direction = "y", coords = []) {
  const keys = String.raw`${direction}ticklabel={\typeout{DENSITY ${id} tick \tick}\pgfmathprintnumber{\tick}},`;
  const scale = id === "primary" ? "every y tick scale label/.append style={name=densityScale}," : "";
  return body.replace("\\begin{axis}[", "\\begin{axis}[" + keys + scale)
    .replace("\\end{axis}", coords.map((p, i) => String.raw`\coordinate (density${i}) at (axis cs:${p});`).join("\n") +
      "\\end{axis}\n" + [dump(id + "SW", "current axis", "south west"), dump(id + "NE", "current axis", "north east"),
        dump(id + "Origin", "current axis", "origin"), ...coords.map((_, i) => dump(id + i, "density" + i, "center")),
        ...(scale ? [dump("scaleSW", "densityScale", "south west"), dump("scaleNE", "densityScale", "north east")] : [])].join("\n"));
}

test("TeX Live replays frame anchors, actual data limits, multiplier extent and visible ticks", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1 for native replay"
}, () => {
  const dir = mkdtempSync(join(tmpdir(), "tikzkit-tick-density-"));
  try {
    const additional = [
      ...sizeCases.map(c => picture(quietPrimary + probe(secondary(c), c.id))),
      ...padCases.map(c => picture(probe(padAxis(c), c.id, "y", [`0,${c.min ?? 0}`, `10,${c.max ?? 10}`]))),
      picture(probe(xOnly, "xOnly", "x", ["-65,-3", "220,9"])),
      picture(probe(axis("axis x line=middle,axis y line=middle,width=15cm,height=8cm,xmin=1986,xmax=2014," +
        "ymin=0,ymax=26000,enlarge y limits=true", "(1986,0)(2014,26000)"), "years", "y", ["1986,0", "2014,26000"]))
    ];
    let index = 0;
    const oracle = csv.replace(axisPattern, a => probe(a, ["primary", "right"][index++]))
      .replace("\\end{tikzpicture}", () => dump("pictureNE", "current bounding box", "north east") + "\n\\end{tikzpicture}")
      .replace("\\end{document}", () => "\\par\n" + additional.join("\\par\n") + "\n\\end{document}");
    writeFileSync(join(dir, "probe.tex"), oracle);
    execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex", ["-no-shell-escape", "-halt-on-error",
      "-interaction=nonstopmode", "probe.tex"], { cwd: dir, env: { ...process.env, TEXINPUTS: resourceDir + ":" } });
    const log = readFileSync(join(dir, "probe.log"), "utf8");
    function xy(id) {
      const match = log.match(new RegExp(`^DENSITY ${id} ([-.\\d]+)pt,([-.\\d]+)pt$`, "m"));
      assert.ok(match, id);
      return [Number(match[1]), Number(match[2])];
    }
    function point(id, expected) {
      const actual = xy(id);
      expected.forEach((v, i) => near(actual[i], v, id));
    }
    function ticks(id, expected) {
      assert.deepEqual([...log.matchAll(new RegExp(`^DENSITY ${id} tick ([-.\\d]+)$`, "gm"))].map(m => Number(m[1])), expected, id);
    }
    for (const id of ["primary", "right", "years"]) {
      point(id + "SW", [0, 0]);
      point(id + "NE", [381.791, 182.621]);
      point(id + "Origin", [id === "right" ? 31.611 : 0, 15.219]);
    }
    point("years0", [0, 15.219]);
    point("years1", [381.791, 167.404]);
    point("scaleSW", [0, 185.620]);
    point("scaleNE", [17.664, 194.160]);
    point("pictureNE", [403.656, 193.960]);
    ticks("right", csvTicks);
    for (const c of sizeCases) {
      ticks(c.id, c.ticks);
      point(c.id + "NE", [c.width, c.height]);
    }
    for (const c of padCases) {
      ticks(c.id, c.ticks);
      near(xy(c.id + "0")[1], c.data[0], c.id);
      near(xy(c.id + "1")[1], c.data[1], c.id);
      point(c.id + "NE", [195, c.tall ? 200 : 105]);
    }
    ticks("xOnly", xTicks);
    point("xOnlyNE", [211.075, 97.247]);
    point("xOnlyOrigin", [57.707, 24.312]);
    point("xOnly0", [17.590, 0]);
    point("xOnly1", [193.485, 97.247]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
