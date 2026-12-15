import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { tikzToSvg } from "../src/index.js";
import { axis3DParentBounds, renderAxis3DGrid, renderAxis3DTicks } from "../src/pgfplots/axis3d.js";
import { createAxisGeometry } from "../src/pgfplots/geometry.js";

const pt = 72.27 / 2.54;
const fixture = id => readFileSync(new URL("./fixtures/examples/pgfplots/" + id + ".tex", import.meta.url), "utf8");
const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < .055,
  label + ": " + actual + "pt vs native " + expected + "pt");

function checkCenter(items, text, [x, y]) {
  const node = items.find(item => item.type === "textNode" && item.text === text);
  assert.ok(node, text);
  close(node.x * pt, x, text + " x");
  close(node.y * pt, y, text + " y");
}

// Native centers relative to axis description cs:0,0, not the cropped page.
for (const [id, labels] of [
  ["3d-extra-ticks/algorithm", {
    "Pipeline stage": [41.04814, -29.40314], Worker: [210.60368, -6.48897],
    Throughput: [-39.19533, 68.35663], handoff: [79.22974, -3.2025], budget: [-15.49089, 70.39513]
  }],
  ["3d-extra-ticks/math", { "${2}^*$": [102.16469, -1.4183] }],
  ["3d-extra-ticks/physics", { "Intensity $I$": [-49.28798, 91.31099], "alarm $10^1$": [-20.78307, 91.31099] }],
  ["3d-tick-labels/algorithm", {
    "Pipeline stage": [50.1927, -26.8323], Completion: [-38.64998, 68.72105], "100\\%": [-15.19814, 117.28085]
  }]
]) {
  test("3D tick boxes clear axis titles in " + id, () => {
    const { ir, diagnostics } = tikzToSvg(fixture(id));
    assert.deepEqual(diagnostics, []);
    for (const [text, center] of Object.entries(labels)) checkCenter(ir.items, text, center);
  });
}

test("parent anchors enclose the titles displaced by extra ticks, not just the extra nodes", () => {
  const ranges = { xMin: 0, xMax: 4, yMin: 0, yMax: 2, zMin: 0, zMax: 16 };
  const options = {
    width: "10cm", height: "7cm", view: "{35}{25}", "pgfplots 3d surface": true, "pgfplots compat": "1.18",
    xlabel: "Pipeline stage", ylabel: "Worker", zlabel: "Throughput",
    "extra x ticks": "{2.5}", "extra x tick labels": "{handoff}", "extra x tick style": "tick label style={rotate=12}",
    "extra z ticks": "{8}", "extra z tick labels": "{budget}", "extra z tick style": "tick label style={font=\\scriptsize}"
  };
  const bounds = axis3DParentBounds(options, ranges, createAxisGeometry(options, ranges));
  close(bounds.minX * pt, -46.97275, "left");
  close(bounds.minY * pt, -37.18056, "bottom");
});

test("compact decimal z axes use the same log stride for labels, ticks and grids", () => {
  for (const [zMin, zMax, exponents] of [[.1, 1000, [0, 2]], [1, 1e6, [0, 2, 4, 6]]]) {
    const ranges = { xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin, zMax };
    const options = { width: "10cm", height: "8cm", view: "{45}{30}", "pgfplots 3d surface": true,
      "pgfplots compat": "1.18", xtick: "\\empty", ytick: "\\empty", zmode: "log", grid: "both" };
    const geometry = createAxisGeometry(options, ranges);
    const ticks = renderAxis3DTicks(options, ranges, geometry);
    const labels = ticks.filter(s => s.includes("axis tick label")).map(s => s.split("$")[1]);
    assert.deepEqual(labels, exponents.map(e => "10^{" + e + "}"));
    assert.equal(ticks.some(s => s.includes("minor tick")), false);
    assert.equal(renderAxis3DGrid(options, ranges, geometry).length, 2 * exponents.length);
  }
});

test("log tick seeds use PGF's stored limits before rounding negative powers", () => {
  // Measured at pgfplots@curtickpos. An explicit base 10 uses a different
  // register from the default natural log even though both print 10^n.
  for (const [base, zMin, zMax, count, expected] of [
    [null, 1e-3, 1e3, 3, [-3, 0, 3]],
    [null, 1e-6, 1e-2, 3, [-5, -3]],
    // V8 versions return either adjacent double for 10 ** -4. MacTeX's
    // pgfmathlog@float stores -9.21034 and -9.21033 respectively.
    [null, 9.999999999999999e-5, 1, 3, [-4, -2, 0]],
    [null, 1e-4, 1, 3, [-3, -1]],
    [10, 9.999999999999999e-5, 1, 3, [-3, -1]],
    [10, 1e-4, 1, 3, [-3, -1]],
    [2, .5, 8, 3, [-1, 1, 3]],
    [2, .25, 64, 4, [-2, 0, 2, 4, 6]],
    [null, 10 ** -.8, 10 ** .8, 6, [-.5, 0, .5]]
  ]) {
    const radix = base ?? 10;
    const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin, zMax };
    const options = { width: "10cm", height: "8cm", view: "{45}{30}", "pgfplots 3d surface": true,
      "pgfplots compat": "1.18", xtick: "\\empty", ytick: "\\empty", zmode: "log",
      "max space between ticks": 200, "try min ticks": 8, "try min ticks log": count };
    if (base) options["log basis z"] = base;
    const ticks = renderAxis3DTicks(options, ranges, createAxisGeometry(options, ranges));
    const labels = ticks.filter(s => s.includes("axis tick label")).map(s => s.split("$")[1]);
    assert.deepEqual(labels, expected.map(e => radix + "^{" + e + "}"), JSON.stringify({ base, zMin, zMax, count }));
  }
});

test("native tick passes share the maximum even with changed angles, shifts and tick direction", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1; requires pdfLaTeX"
}, () => {
  const dir = mkdtempSync(join(tmpdir(), "pgfplots-extra-"));
  try {
    const original = fixture("3d-extra-ticks/algorithm");
    const inputs = [original, original.replace("rotate=12", "rotate=-37").replace("handoff", "two words"),
      original.replace("grid=major", "grid=major,tick align=outside,zticklabel shift=1pt"),
      original.replace("2.5}", "1,2.5}").replace("handoff", "release window,x").replace("budget", "b")];
    const pictures = inputs.map(source => source.split("\\begin{document}")[1].split("\\end{document}")[0]
      .replace("\\begin{axis}[", "\\begin{axis}[xlabel style={name=xl},zlabel style={name=zl},")
      .replace("\\end{axis}", "\\coordinate (origin) at (axis description cs:0,0);\\end{axis}\\report")).join("\n");
    const preamble = String.raw`\documentclass{article}
\usepackage{pgfplots}
\pgfplotsset{compat=1.18}
\newcommand{\report}{\foreach \v in {xl,zl}{
  \pgfextractx{\dimen0}{\pgfpointdiff{\pgfpointanchor{origin}{center}}{\pgfpointanchor{\v}{center}}}
  \pgfextracty{\dimen2}{\pgfpointdiff{\pgfpointanchor{origin}{center}}{\pgfpointanchor{\v}{center}}}
  \typeout{CENTER \v: \the\dimen0,\the\dimen2}}}
\begin{document}
`;
    writeFileSync(join(dir, "axis.tex"), preamble + pictures + "\\end{document}\n");
    const log = execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex",
      ["-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", "-draftmode", "axis.tex"],
      { cwd: dir, encoding: "utf8", timeout: 30000 });
    const centers = [...log.matchAll(/CENTER [xz]l: ([-.\d]+)pt,([-.\d]+)pt/g)].map(m => [+m[1], +m[2]]);
    assert.equal(centers.length, inputs.length * 2);
    for (const [i, source] of inputs.entries()) {
      const { ir, diagnostics } = tikzToSvg(source);
      assert.deepEqual(diagnostics, []);
      checkCenter(ir.items, "Pipeline stage", centers[2 * i]);
      checkCenter(ir.items, "Throughput", centers[2 * i + 1]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
