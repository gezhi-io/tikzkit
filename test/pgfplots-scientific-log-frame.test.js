import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { computeAxisRanges } from "../src/pgfplots/rangeResolver.js";

const ptPerCm = 72.27 / 2.54;
// Node centers in TeX pt, measured from current axis.south west.
const cases = [
  { path: "scientific-number-templates/algorithm", titles: ["Processed states", "Search latency"],
    centers: [[133.98972, -21.14891], [-66.19057, 69.96918]] },
  { path: "log-axes/math", titles: ["$x$", "$x^2$"],
    centers: [[105.53656, -20.69171], [-35.20511, 77.08392]] },
  { path: "log-axes/algorithm", titles: ["Input size $n$", "Runtime (ms)"],
    centers: [[119.76646, -22.92781], [-20.39893, 62.85706]] }
];

function fixture(c) {
  return readFileSync(new URL(`./fixtures/examples/pgfplots/${c.path}.tex`, import.meta.url), "utf8");
}
function render(c) {
  const { ir, diagnostics } = tikzToSvg(fixture(c), { margin: 0, mathRenderer: "svg-text" });
  assert.deepEqual(diagnostics, []);
  return ir.items;
}
function close(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${label}: got ${actual}, expected ${expected}`);
}

for (const c of cases) {
  test(`boxed axis titles clear the formatted tick nodes: ${c.path}`, () => {
    const items = render(c), { clipRect } = items.find(i => i.subtype === "axis-plot");
    c.titles.forEach((text, i) => {
      const title = items.find(n => n.type === "textNode" && n.text === text);
      assert.equal(title.rotation ?? 0, i * 90);
      close((title.x - clipRect.minX) * ptPerCm, c.centers[i][0], .02, text + " x/pt");
      close((title.y - clipRect.minY) * ptPerCm, c.centers[i][1], .02, text + " y/pt");
    });
  });
}

test("a declared small linear limit survives survey and projection", () => {
  const range = computeAxisRanges({ xmin: "-.00067", xmax: "-.00012", ymin: ".0001", ymax: "1.65e-4" }, []);
  assert.deepEqual([range.xMin, range.xMax, range.yMin, range.yMax], [-.00067, -.00012, .0001, .000165]);
  const partial = computeAxisRanges({ ymin: ".0001" }, [
    { type: "coordinates", points: [{ x: 0, y: .0002 }, { x: 1, y: .0003 }] }
  ]);
  assert.deepEqual([partial.yMin, partial.yMax], [.0001, .00032]);
  const items = render(cases[0]), plot = items.find(i => i.subtype === "axis-plot");
  const { minY, maxY } = plot.clipRect, height = maxY - minY;
  const rows = items.filter(i => i.subtype === "axis-grid-line" && i.commands[0].y === i.commands[1].y);
  assert.equal(rows.length, 4);
  rows.forEach(({ commands }, i) => close((commands[0].y - minY) / height, i / 3, 1e-6, "grid"));
  const observations = [.00095, .00062, .00038, .00021];
  assert.equal(plot.commands.length, observations.length);
  plot.commands.forEach(({ y }, i) => close((y - minY) / height, (observations[i] - .0001) / .0009, 1e-6, "point"));
});

test("the semilog algorithm grid uses the native 1..9 subdivisions, stroke and extent", () => {
  const items = render(cases[2]), plot = items.find(i => i.subtype === "axis-plot");
  const { minX, maxX, minY, maxY } = plot.clipRect;
  const grid = items.filter(i => i.subtype === "axis-minor-grid-line");
  assert.equal(grid.length, 3 * 9);
  grid.forEach(({ commands: [from, to], style }, i) => {
    const x = Math.floor(i / 9) + Math.log10(i % 9 + 1);
    close((from.x - minX) / (maxX - minX), x / 3, 1e-6, "decade subdivision");
    assert.equal(from.x, to.x);
    close(from.y, minY, 1e-6, "south");
    close(to.y, maxY, 1e-6, "north");
    assert.equal(style.stroke, "rgb(191 191 191)");
    close(style.lineWidth * ptPerCm / 100, .4, 1e-6, "grid stroke/pt");
  });
  const ys = [.4, .8, 1.7, 3.4]; // -10 is rejected on the log axis.
  assert.equal(plot.commands.length, ys.length);
  plot.commands.forEach(({ x, y }, i) => {
    close((x - minX) / (maxX - minX), i / 3, 1e-6, "log x");
    close((y - minY) / (maxY - minY), ys[i] / 4, 1e-6, "linear y");
  });
});

test("pdfLaTeX reports the fixture title centers relative to the same plot frame", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1 for the native probe"
}, () => {
  const dir = mkdtempSync(join(tmpdir(), "pgfplots-title-probe-"));
  try {
    for (const c of cases) {
      const tex = fixture(c).replace("width=", "xlabel style={name=ProbeX},ylabel style={name=ProbeY},width=")
        .replace("\\end{tikzpicture}", String.raw`\makeatletter
          \def\probe#1{\pgfpointdiff{\pgfpointanchor{current axis}{south west}}{\pgfpointanchor{#1}{center}}%
            \typeout{TITLE-CENTER: \the\pgf@x,\the\pgf@y}}
          \probe{ProbeX}\probe{ProbeY}\makeatother\end{tikzpicture}`);
      writeFileSync(join(dir, "probe.tex"), tex);
      execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex", ["-no-shell-escape", "-halt-on-error",
        "-interaction=nonstopmode", "probe.tex"], { cwd: dir });
      const centers = [...readFileSync(join(dir, "probe.log"), "utf8")
        .matchAll(/^TITLE-CENTER: ([-.\d]+)pt,([-.\d]+)pt/gm)].map(m => [+m[1], +m[2]]);
      assert.equal(centers.length, 2);
      centers.forEach((point, i) => point.forEach((v, j) => close(v, c.centers[i][j], .02, c.titles[i])));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
