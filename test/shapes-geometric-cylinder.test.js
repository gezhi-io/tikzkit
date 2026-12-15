import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import {
  cylinderBorderPoint,
  cylinderGeometry,
  cylinderLayoutSize
} from "../src/tikz/libraries/shapes.geometric.js";

function close(actual, expected, epsilon = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${actual} to be close to ${expected}`);
}

test("cylinder layout preserves PGF width/height semantics through quarter rotation", () => {
  const horizontal = cylinderLayoutSize(1.2, 0.6, {
    aspect: 0.5,
    innerYSep: 0.1,
    minimumHeight: 2
  });
  const vertical = cylinderLayoutSize(0.6, 1.2, {
    aspect: 0.5,
    innerXSep: 0.1,
    minimumHeight: 2,
    shapeBorderRotate: 90
  });
  const wideEnds = cylinderLayoutSize(0.6, 0.5, {
    aspect: 0.5,
    innerYSep: 0.1,
    minimumWidth: 1.5
  });

  close(horizontal.width, 2);
  close(vertical.width, horizontal.height);
  close(vertical.height, horizontal.width);
  close(wideEnds.height, 1.5);
});

test("cylinder geometry exposes curved paths, named anchors, and curved border hits", () => {
  const geometry = cylinderGeometry({ width: 2.4, height: 1.2 }, {
    cylinderAspect: 0.5,
    cylinderInnerYSep: 0.1,
    cylinderLineWidth: 0.02
  });
  const diagonal = cylinderBorderPoint(geometry, { x: 2, y: 1 });

  assert.ok(geometry.outlineCommands.filter((command) => command.type === "curveTo").length >= 6);
  assert.ok(geometry.bodyCommands.some((command) => command.type === "curveTo"));
  assert.ok(geometry.endCommands.some((command) => command.type === "curveTo"));
  assert.ok(geometry.anchors.top.x > geometry.anchors["before top"].x);
  assert.ok(geometry.anchors.bottom.x < geometry.anchors["before bottom"].x);
  assert.ok(diagonal.x < geometry.bounds.maxX && diagonal.y < geometry.bounds.maxY);
});

test("cylinder geometry applies PGF outer separation and text baseline border anchors", () => {
  const geometry = cylinderGeometry({ width: 2.4, height: 1.2 }, {
    cylinderAspect: 0.5,
    cylinderInnerYSep: 0.1,
    cylinderLineWidth: 0.02,
    cylinderOuterXSep: 0.04,
    cylinderOuterYSep: 0.08,
    cylinderMidOffset: 0.15,
    cylinderBaseOffset: -0.12
  });

  close(geometry.anchors["before top"].y, 0.68);
  close(geometry.anchors["after top"].y, -0.68);
  close(geometry.anchors.top.x - geometry.anchors["before top"].x, 0.38);
  close(geometry.anchors["mid east"].y, 0.15);
  close(geometry.anchors["mid west"].y, 0.15);
  close(geometry.anchors["base east"].y, -0.12);
  close(geometry.anchors["base west"].y, -0.12);
  assert.ok(geometry.anchors["mid west"].x < geometry.anchors["mid east"].x);
  assert.ok(geometry.anchors["base west"].x < geometry.anchors["base east"].x);
});

test("TikZ cylinder nodes render body/end fills and use curved anchors", () => {
  const result = tikzToSvg(String.raw`
\usetikzlibrary{shapes.geometric,arrows.meta}
\begin{tikzpicture}
  \node[cylinder,shape border rotate=90,shape aspect=.4,draw,
    minimum width=1.6cm,minimum height=2.4cm,cylinder uses custom fill,
    cylinder body fill=orange!20,cylinder end fill=orange!45] (tank) at (0,0) {Tank};
  \draw[->] (tank.shape center) -- (tank.east);
  \draw (tank.before bottom) -- (tank.before top);
\end{tikzpicture}`, { mathRenderer: "svg-text" });
  const cylinder = result.ir.items.find((item) => item.type === "nodeBox" && item.id === "tank");
  const paths = result.ir.items.filter((item) => item.type === "path");

  assert.deepEqual(result.diagnostics, []);
  assert.equal(cylinder?.shape, "cylinder");
  assert.equal(cylinder?.shapeData.cylinderUsesCustomFill, true);
  assert.equal(cylinder?.shapeData.cylinderBodyFill, "rgb(255 230 204)");
  assert.match(result.svg, /tikz-node-cylinder-body/);
  assert.match(result.svg, /tikz-node-cylinder-end/);
  assert.match(result.svg, /tikz-node-cylinder-outline/);
  assert.ok(paths.length >= 2);
  const expectedGeometry = cylinderGeometry(cylinder, cylinder.shapeData);
  close(paths[0].commands[0].y, expectedGeometry.anchors["shape center"].y);
  close(paths[0].commands.at(-1).x, cylinderBorderPoint(expectedGeometry, { x: 1, y: 0 }).x);
});

test("TikZ cylinder mid/base anchors follow TeX baselines and explicit anchor placement", () => {
  const result = tikzToSvg(String.raw`
\usetikzlibrary{shapes.geometric}
\begin{tikzpicture}
  \node[cylinder,shape aspect=.35,draw,
    minimum width=1.8cm,minimum height=2.8cm,outer sep=2pt] (tank) at (0,0) {$H_2O$};
  \draw[blue] (tank.mid west) -- (tank.mid east);
  \draw[red] (tank.base west) -- (tank.base east);
  \node[cylinder,shape border rotate=90,draw,anchor=mid east] (probe) at (3,0) {M};
  \draw (3,0) -- (probe.mid east);
\end{tikzpicture}`, { mathRenderer: "svg-text" });
  const paths = result.ir.items.filter((item) => item.type === "path");

  assert.deepEqual(result.diagnostics, []);
  assert.ok(paths.length >= 3);
  close(paths[0].commands[0].y, paths[0].commands.at(-1).y);
  close(paths[1].commands[0].y, paths[1].commands.at(-1).y);
  assert.ok(paths[0].commands[0].y > paths[1].commands[0].y);
  assert.ok(paths[0].commands[0].x + paths[0].commands.at(-1).x > 0.1);
  assert.ok(paths[1].commands[0].x + paths[1].commands.at(-1).x > 0.1);
  close(paths[2].commands[0].x, paths[2].commands.at(-1).x);
  close(paths[2].commands[0].y, paths[2].commands.at(-1).y);
});

// Compare PGF's saved anchors, not just the distance between two JS anchors.
// The oracle uses \pgfpointanchor on TeX Live 2025, in TeX points.
function checkAnchors(source, expected) {
  const probes = Object.keys(expected).map((name, i) => "\\coordinate (check" + i + ") at (" + name + ");");
  const result = tikzToSvg(source.replace("\\end{tikzpicture}", probes.join("\n") + "\n\\end{tikzpicture}"));
  assert.deepEqual(result.diagnostics, []);
  for (const [i, [name, point]] of Object.entries(expected).entries()) {
    const actual = result.ir.coordinates["check" + i];
    for (const [axis, target] of Object.entries(point)) {
      const pt = actual[axis] * 72.27 / 2.54;
      assert.ok(Math.abs(pt - target) < 0.025, name + "." + axis + ": " + pt + " vs " + target + "pt");
    }
  }
}

test("flowchart links meet the end ellipses at the last aligned row's midline and baseline", () => {
  const source = readFileSync(new URL("./fixtures/examples/shapes/cylinder-anchors-flowchart.tex", import.meta.url), "utf8");
  checkAnchors(source, {
    "store.mid west": { x: 80.46237, y: -6.92259 },
    "store.base east": { x: 172.7365, y: -9.0754 },
    "store.text": { x: 110.97034, y: -9.0754 }
  });
});

test("live PGF cylinder anchors across all quarter turns", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1"
}, () => {
  const anchors = ["base", "base east", "base west", "mid", "mid east", "mid west",
    "text", "before top", "top", "bottom", "west", "east"];
  const labels = ["A", "$g_1$", "event\\\\store", "$\\frac{x}{y^2}$", "$p_m$", "", "Descender: g", "a\\\\b", "y\\\\$\\rho$"];
  const nodes = [], probes = [];
  for (const angle of [0, 90, 180, 270]) {
    for (const [index, label] of labels.entries()) {
      const name = "c" + angle + "-" + index;
      nodes.push("\\node[cylinder,draw,shape border rotate=" + angle + ",shape aspect=.45,align=center," +
        "outer sep=1pt,minimum width=16mm] (" + name + ") at (0,0) {" + label + "};");
      for (const anchor of anchors) probes.push("\\probe{" + name + "}{" + anchor + "}");
    }
  }
  const source = [
    "\\documentclass{article}", "\\usepackage{tikz}", "\\usetikzlibrary{shapes.geometric}",
    "\\begin{document}", "\\begin{tikzpicture}", ...nodes, "\\end{tikzpicture}", "\\end{document}"
  ].join("\n");
  const macro = String.raw`\makeatletter
\def\probe#1#2{\begingroup\pgf@process{\pgfpointanchor{#1}{#2}}%
  \typeout{PORT:#1.#2:\the\pgf@x:\the\pgf@y}\endgroup}
\makeatother`;
  const native = source.replace("\\begin{document}", macro + "\n\\begin{document}")
    .replace("\\end{tikzpicture}", probes.join("\n") + "\n\\end{tikzpicture}");
  const cwd = mkdtempSync(join(tmpdir(), "tikzkit-cylinder-"));
  try {
    writeFileSync(join(cwd, "ports.tex"), native);
    execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex", [
      "-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", "ports.tex"
    ], { cwd, timeout: 30000 });
    const log = readFileSync(join(cwd, "ports.log"), "utf8");
    const expected = {};
    for (const [, name, x, y] of log.matchAll(/^PORT:([^:]+):(-?[\d.]+)pt:(-?[\d.]+)pt/gm)) {
      expected[name] = { x: Number(x), y: Number(y) };
    }
    assert.equal(Object.keys(expected).length, probes.length);
    checkAnchors(source, expected);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("rotating a cylinder's border leaves the math baseline and attached gauge horizontal", () => {
  const source = readFileSync(new URL("./fixtures/examples/shapes/cylinder-anchors-physics.tex", import.meta.url), "utf8");
  checkAnchors(source, {
    "tank.base east": { x: 32.70688, y: -8.5 },
    "tank.mid west": { x: -32.7028, y: -6.3469 },
    "gauge.center": { x: -79.75125, y: -7.44246 },
    "gauge.mid": { y: -6.47025 },
    "gauge.mid east": { x: -64.00082, y: -6.3469 },
    "gauge.base": { y: -8.62302 }
  });
});

test("the asymmetric cylinder outline, not a second text rectangle, bounds the page", () => {
  // Standalone page sizes in PDF points from the original documents (4pt border).
  for (const [id, width, height] of [
    ["anchors-flowchart", 318.006, 68.629],
    ["anchors-physics", 230.596, 130.213],
    ["anchors-math", 139.343, 69.889],
    ["data-flow", 440.446, 48.472],
    ["manual-catalog", 289.437, 91.769],
    ["volume-physics", 177.395, 94.205]
  ]) {
    const source = readFileSync(new URL("./fixtures/examples/shapes/cylinder-" + id + ".tex", import.meta.url), "utf8");
    const { svg, diagnostics } = tikzToSvg(source);
    assert.deepEqual(diagnostics, []);
    const [, w, h] = svg.match(/<svg\b[^>]*\bwidth="([\d.]+)pt" height="([\d.]+)pt"/);
    assert.ok(Math.abs(w - width) < 0.03 && Math.abs(h - height) < 0.03, id + ": " + w + " x " + h);
  }
});

test("cylinder text anchors preserve optical font metrics, scaling, explicit dimensions and zero depth", () => {
  checkAnchors(String.raw`
\usetikzlibrary{shapes.geometric}
\begin{tikzpicture}
  \node[cylinder,anchor=text,shape aspect=.5,font=\scriptsize,scale=1.5] (short) at (0,0) {Ag};
  \node[cylinder,node font=\scriptsize,shape aspect=.5] (small) at (0,0) {Ag};
  \node[cylinder,text height=8pt,text depth=2pt,inner sep=3pt,minimum height=4cm,
        shape border rotate=90,anchor=base west] (forced) at (0,0) {X};
  \node[cylinder,minimum width=2cm,minimum height=3cm] (empty) at (0,0) {};
  \node[cylinder,shape aspect=.5,text width=2cm,align=center,anchor=text] (para) at (0,0) {a\\b};
\end{tikzpicture}`, {
    "short.text": { x: 0, y: 0 },
    "short.center": { x: 7.4167, y: 2.56668 },
    "short.mid": { y: 3.22916 },
    "small.text": { x: -4.94447, y: -1.71112 },
    "small.mid": { y: -0.20418 },
    "forced.center": { x: 6.95068, y: 3 },
    "forced.base west": { x: 0, y: 0 },
    "empty.base": { y: 0 },
    "empty.mid": { y: 2.15277 },
    "para.center": { x: 28.45274, y: -3.84723 }
  });
});
