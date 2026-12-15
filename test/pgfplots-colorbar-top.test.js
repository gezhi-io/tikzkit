import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { tikzToSvg } from "../src/index.js";
import { axis3DParentBounds, renderAxis3DColorbar } from "../src/pgfplots/axis3d.js";
import { createAxisGeometry } from "../src/pgfplots/geometry.js";

const ranges = { xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: -1, zMax: 1 };

function render(style, rangeOverrides = {}, optionOverrides = {}) {
  const currentRanges = { ...ranges, ...rangeOverrides };
  const axisOptions = {
    width: "10cm",
    height: "7cm",
    view: "{35}{25}",
    "pgfplots 3d surface": true,
    "colorbar horizontal": true,
    compat: "1.18",
    "colorbar style": style,
    ...optionOverrides
  };
  const geometry = createAxisGeometry(axisOptions, currentRanges);
  return {
    commands: renderAxis3DColorbar(axisOptions, currentRanges, geometry),
    parent: axis3DParentBounds(axisOptions, currentRanges, geometry)
  };
}

function points(command) {
  return [...String(command || "").matchAll(/\(([-+\d.]+),([-+\d.]+)\)/g)]
    .map((match) => ({ x: Number(match[1]), y: Number(match[2]) }));
}

// MacTeX 2025: \pgfpointanchor on the child frame and title nodes relative
// to the parent's south west. Projection rounding contributes < .02 TeX pt.
for (const [name, bottom, title, titleY] of [
  ["algorithm", 133.23494, "Risk score", 160.4659],
  ["physics", 111.6856, "Energy density", 139.88878],
  ["math", 120.40398, "$x^2-y^2$", 149.20496]
]) {
  test("colorbar and title match the native frame: " + name, () => {
    const source = readFileSync(new URL("./fixtures/examples/pgfplots/colorbar-top/" + name + ".tex", import.meta.url), "utf8");
    const { diagnostics, ir } = tikzToSvg(source);
    assert.deepEqual(diagnostics, []);
    const bar = ir.items.find(item => item.style?.shading === "axis");
    const label = text => ir.items.find(item => item.type === "textNode" && item.text === text);
    function close(cm, pt) {
      const actual = cm * 72.27 / 2.54;
      assert.ok(Math.abs(actual - pt) < .025, actual + "pt vs " + pt + "pt");
    }
    close(bar.commands[0].y, bottom);
    close(label(title).y, titleY);
    if (name === "algorithm") close(label("Pipeline risk").y, 125.45752);
  });
}

for (const orientation of ["horizontal", "right", "left"]) {
  test(`pgfplots ${orientation} colorbar positions all compass anchors at the requested point`, () => {
    const options = { "colorbar horizontal": orientation === "horizontal", colorbar: orientation };
    const rectangle = (anchor) => points(render(
      `{at={(0.5,1.08)},anchor=${anchor},width=2cm,height=0.4cm}`,
      {}, options
    ).commands.find((command) => command.includes("axis colorbar frame")));
    const centered = rectangle("center");
    const at = { x: (centered[0].x + centered[2].x) / 2, y: (centered[0].y + centered[2].y) / 2 };
    for (const [anchor, fx, fy] of [
      ["south west", 0, 0], ["south", 0.5, 0], ["south east", 1, 0],
      ["west", 0, 0.5], ["center", 0.5, 0.5], ["east", 1, 0.5],
      ["north west", 0, 1], ["north", 0.5, 1], ["north east", 1, 1]
    ]) {
      const box = rectangle(anchor);
      assert.ok(Math.abs(box[0].x + 2 * fx - at.x) < 0.00001, `${anchor} x`);
      assert.ok(Math.abs(box[0].y + 0.4 * fy - at.y) < 0.00001, `${anchor} y`);
    }
  });
}

test("only named parent anchors retain the colorbar's composed shifts", () => {
  const source = readFileSync(new URL("./fixtures/examples/pgfplots/colorbar-top/algorithm.tex", import.meta.url), "utf8");
  const bottom = input => {
    const { diagnostics, ir } = tikzToSvg(input);
    assert.deepEqual(diagnostics, []);
    return ir.items.find(item => item.style?.shading === "axis").commands[0].y * 72.27 / 2.54;
  };
  const reset = "colorbar shift/.style={}";
  for (const [input, expected] of [
    [source.replace("yshift=0.3cm,", ""), 124.69904],
    [source.replace("yshift=0.3cm", "yshift=0.6cm"), 141.77086],
    [source.replace("title={Pipeline risk},", ""), 111.6801],
    [source.replace("colorbar horizontal,", reset + ",colorbar horizontal,"), 133.23494],
    [source.replace("colorbar horizontal,", "colorbar horizontal," + reset + ","), 141.77084],
    [source.replace("yshift=", reset + ",yshift="), 141.77084],
    [source.replace("parent axis.above north west", "0.5,1.08").replace("yshift=0.3cm", "yshift=0.6cm"), 120.39871]
  ]) {
    const actual = bottom(input);
    assert.ok(Math.abs(actual - expected) < .025, actual + "pt vs " + expected + "pt");
  }
});

test("pgfplots horizontal colorbar can anchor above the parent with upper ticks", () => {
  const { commands, parent } = render(
    "{at={(parent axis.above north west)},anchor=south west,yshift=0.3cm,xtick={-1,0,1},xticklabel pos=upper}"
  );
  const fill = commands.find((command) => command.includes("axis colorbar") && command.includes("draw=none"));
  const rectangle = points(fill);
  const tickLines = commands.filter((command) => command.includes("axis colorbar tick,"));
  const labels = commands.filter((command) => command.includes("axis colorbar tick label"));

  // The explicit +.3cm cancels the horizontal colorbar's -.3cm shift.
  assert.ok(Math.abs(rectangle[0].y - parent.maxY) < 0.00001);
  assert.equal(tickLines.length, 6);
  assert.ok(tickLines.every((command) => {
    const [from, to] = points(command);
    return to.y > rectangle[0].y && to.y < rectangle[2].y && Math.abs(to.y - from.y) > 0;
  }));
  assert.ok(labels.every((command) => command.includes("anchor=south")));
});

test("pgfplots upper horizontal colorbar accepts top and right tick-label aliases", () => {
  for (const alias of ["upper", "top", "right"]) {
    const { commands } = render(`{at={(0.5,1.05)},anchor=south,xtick={-1,1},xticklabel pos=${alias}}`);
    const tickLines = commands.filter((command) => command.includes("axis colorbar tick,"));
    const labels = commands.filter((command) => command.includes("axis colorbar tick label"));
    assert.equal(tickLines.length, 4);
    assert.ok(tickLines.some(command => points(command)[1].y > points(command)[0].y), alias);
    assert.ok(tickLines.some(command => points(command)[1].y < points(command)[0].y), alias);
    assert.ok(labels.every((command) => command.includes("anchor=south")), alias);
  }
});

test("pgfplots upper horizontal colorbar keeps scaled tick multiplier above the bar", () => {
  const { commands } = render(
    "{at={(parent axis.above north west)},anchor=south west,yshift=0.3cm,xtick={10000,20000},xticklabel pos=upper,title={Latency scale}}",
    { zMin: 10000, zMax: 20000 }
  );
  const fill = commands.find((command) => command.includes("axis colorbar") && command.includes("draw=none"));
  const top = Math.max(...points(fill).map((point) => point.y));
  const scale = commands.find((command) => command.includes("axis colorbar tick scale label"));
  const title = commands.find((command) => command.includes("axis colorbar title"));

  assert.match(scale || "", /anchor=south,/);
  assert.ok(points(scale)[0].y > top);
  assert.ok(Math.abs(points(title)[0].y - top - 6 * 2.54 / 72.27) < .001);
});

test("pgfplots upper horizontal colorbar reaches browser SVG without diagnostics", () => {
  const result = tikzToSvg(String.raw`\documentclass[tikz]{standalone}
\usepackage{pgfplots}
\begin{document}
\begin{tikzpicture}
  \begin{axis}[
    view={35}{25},colorbar horizontal,
    colorbar style={at={(parent axis.above north west)},anchor=south west,yshift=0.3cm,xtick={-1,0,1},xticklabel pos=upper,title={Score}}
  ]
    \addplot3[surf,domain=-1:1,y domain=-1:1,samples=5] {x*y};
  \end{axis}
\end{tikzpicture}
\end{document}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /<linearGradient[^>]+x1="0%"[^>]+x2="100%"/);
  assert.ok(result.ir.items.some(item => item.type === "textNode" && item.text === "Score" && item.style.preferNativeText));
  assert.match(result.svg, /data-text-layout="cm-tex-box"/);
});
