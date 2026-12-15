import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { nativeMathGroups } from "./helpers/native-math-svg.js";
import { decodePng } from "../scripts/diff-example-pngs.js";
import { parseDimension } from "../src/engine/math.js";
import { parseStatements } from "../src/frontend/parser.js";
import { createSvgTextEngine } from "../src/renderers/svg/textEngine.js";
import {
  PGFPLOTS_DEFAULT_AXIS_HEIGHT,
  PGFPLOTS_DEFAULT_AXIS_WIDTH
} from "../src/pgfplots/geometry.js";
import { formatAxisPoint } from "../src/pgfplots/format.js";
import { axisAutoMajorTickCountForOptions } from "../src/pgfplots/ticks.js";
import { pgfplotsSurfaceColor } from "../src/pgfplots/surface.js";

function projectedPatch(geometry, corners) {
  return corners.map(([x, y, z]) => formatAxisPoint(geometry.mapPoint3d({ x, y, z }))).join(" -- ");
}

function assertNativeDimension(cm, expectedPt) {
  const actualPt = cm * 72.27 / 2.54;
  assert.ok(Math.abs(actualPt - expectedPt) < 0.055, `expected MacTeX ${expectedPt}pt, got ${actualPt}pt`);
}

function assertLabelAnchor(commands, text, anchor, nativePointPt) {
  const node = parseStatements(commands.join("\n")).find(item => item.text === text);
  assert.ok(node, `missing ${text} description`);
  assert.equal(node.options.anchor, anchor);
  const point = node.at.split(",").map(Number);
  point.forEach((value, i) => assertNativeDimension(value, nativePointPt[i]));
}

// Internal painting flags may be added without changing TikZ node semantics.
function isTickLabel(command, options) {
  if (!command.startsWith("\\node[")) return false;
  const node = parseStatements(command)[0];
  return Boolean(node?.options?.["axis tick label"]) &&
    Object.entries(options).every(([key, value]) => node.options[key] === value);
}
import { samplePgfplotsSurfaceDomain } from "../src/pgfplots/sampling.js";
import { sampleAxisQuiverPlot } from "../src/pgfplots/quiver.js";
import {
  TIKZ_PGFPLOTS_DEFAULT_MIDDLE_AXIS_RESERVED_X,
  TIKZ_PGFPLOTS_DEFAULT_MIDDLE_AXIS_RESERVED_Y
} from "../src/tikz/metrics.js";
import {
  tikzToSvg,
  parseTikz,
  axisModelToSceneGraphPlan,
  axisPlotPointChain,
  axisSamples,
  axisTickValues,
  computeAxisRanges,
  createAxisGeometry,
  createAxisGridModel,
  createAxisModel,
  createAxisTickModel,
  createDataToCanvasTransform,
  evaluateAxisExpression,
  evaluateAxisExpressionAtSample,
  expandPgfplotsAxes,
  findContainingTikzPictureOptions,
  findNextPgfplotsEnvironment,
  isAxisBarPlot,
  isAxisCombPlot,
  isSurfacePlot,
  legendFontOption,
  majorTickValues,
  collectPgfplotsCycleLists,
  parseCoordinateAddplot,
  parseAxisAt,
  parseAxisDimension,
  parseAddplots,
  parseDomain,
  parseLegendEntries,
  parsePgfplotsDeclaredFunctions,
  parsePgfplotsCoordinateList,
  parseZRestriction,
  PGFPLOTS_ENVIRONMENTS,
  renderPgfplotsAxisAsTikz,
  collectPgfplotsPlotReferences,
  lowerPgfplotsPlotReferences,
  renderAddplot,
  axis3DParentBounds,
  renderAxis3DBox,
  renderAxis3DBoxForeground,
  renderAxis3DColorbar,
  renderAxis3DGrid,
  renderAxis3DTicks,
  renderAxisLabels3D,
  renderAxisBounds,
  renderAxisBox,
  renderAxisBars,
  renderAxisComb,
  renderAxisGrid,
  renderAxisLabels,
  renderAxisLines,
  renderAxisOverlayStatements,
  renderAxisPlotInlineNodes,
  renderAxisSurfaceCoordinatePlot,
  renderAxisSurfacePlot,
  renderAxisTicks,
  renderDatavisualizationCleanAxes,
  renderLegendEntries,
  renderNodesNearCoords,
  renderPlotMark,
  normalizeAxisExpression,
  normalizePgfplotsSymbolicCoordinates,
  pgfMathRuntimePrelude,
  restrictSurfaceZ,
  sampleParametricDataPoints,
  selectPlotStyle,
  shouldRenderAxisPlotPath,
  shouldRenderPlotMarks,
  splitLegendEntries,
  symbolicCoordinateLabels,
  transformDataToCanvas
} from "../src/internal.js";

function svgDocumentSizePt(svg) {
  const match = svg.match(/<svg\b[^>]*\bwidth="([0-9.]+)pt"\s+\bheight="([0-9.]+)pt"/);
  assert.ok(match, "expected SVG document width/height in pt");
  return { width: Number(match[1]), height: Number(match[2]) };
}

function svgViewBox(svg) {
  const match = svg.match(/\bviewBox="(-?[0-9.]+) (-?[0-9.]+) ([0-9.]+) ([0-9.]+)"/);
  assert.ok(match, "expected SVG viewBox");
  return {
    minX: Number(match[1]),
    minY: Number(match[2]),
    width: Number(match[3]),
    height: Number(match[4])
  };
}

function svgCoordinateYToDocumentPt(svg, y) {
  const size = svgDocumentSizePt(svg);
  const viewBox = svgViewBox(svg);
  const unitsPerPt = viewBox.width / size.width;
  return (Number(y) - viewBox.minY) / unitsPerPt;
}

function horizontalBlackAxisYDocumentPt(svg) {
  for (const tag of svg.matchAll(/<path\b[^>]*>/g)) {
    const path = tag[0];
    if (!path.includes('stroke="black"')) continue;
    const d = path.match(/\bd="([^"]+)"/)?.[1];
    const match = d?.match(/^M 0 (-?[0-9.]+) L [0-9.]+ \1$/);
    if (match) return svgCoordinateYToDocumentPt(svg, Number(match[1]));
  }
  assert.fail("expected horizontal black axis path");
}

function testNumber(value) {
  return Number(Number(value).toFixed(6)).toString();
}

function decodeAxisSurfaceRasterCommand(command) {
  const match = command.match(/axis surface raster image=([A-Za-z0-9_-]+)/);
  assert.ok(match, `expected encoded axis surface raster image payload in ${command}`);
  const json = Buffer.from(match[1], "base64url").toString("utf8");
  const payload = JSON.parse(json);
  assert.ok(String(payload.href || "").startsWith("data:image/png;base64,"), "expected PNG data URI raster payload");
  return {
    payload,
    png: decodePng(Buffer.from(String(payload.href).slice("data:image/png;base64,".length), "base64"))
  };
}

function pngPixel(png, x, y) {
  const offset = (y * png.width + x) * 4;
  return Array.from(png.data.subarray(offset, offset + 4));
}

function decodeFirstRasterImageFromSvg(svg) {
  const match = String(svg).match(/<image\b[^>]*\bhref="data:image\/png;base64,([^"]+)"/);
  assert.ok(match, "expected SVG raster image data URI");
  return decodePng(Buffer.from(match[1], "base64"));
}

function countBlueRasterPixels(png) {
  let count = 0;
  for (let index = 0; index < png.data.length; index += 4) {
    const red = png.data[index];
    const green = png.data[index + 1];
    const blue = png.data[index + 2];
    const alpha = png.data[index + 3];
    if (alpha > 180 && blue > 140 && blue > red * 1.6 && blue > green * 1.4) count += 1;
  }
  return count;
}

function assertAxisPointsNearlyEqual(actual, expected, tolerance = 1e-9) {
  assert.ok(Math.abs(actual.x - expected.x) < tolerance, `expected x ${actual.x} ~= ${expected.x}`);
  assert.ok(Math.abs(actual.y - expected.y) < tolerance, `expected y ${actual.y} ~= ${expected.y}`);
}

function legendBoxWidthFromCommand(command) {
  const matches = [...String(command).matchAll(/\((-?[0-9.]+),(-?[0-9.]+)\)/g)];
  assert.ok(matches.length >= 2, `expected rectangle points in ${command}`);
  return Math.abs(Number(matches[1][1]) - Number(matches[0][1]));
}

function legendBoxHeightFromCommand(command) {
  const matches = [...String(command).matchAll(/\((-?[0-9.]+),(-?[0-9.]+)\)/g)];
  assert.ok(matches.length >= 3, `expected rectangle points in ${command}`);
  const ys = matches.map((match) => Number(match[2]));
  return Math.max(...ys) - Math.min(...ys);
}

function legendNodeYFromCommand(command) {
  const match = String(command).match(/\bat \((-?[0-9.]+),(-?[0-9.]+)\)/);
  assert.ok(match, `expected positioned legend node in ${command}`);
  return Number(match[2]);
}

function legendNodeXFromCommand(command) {
  const match = String(command).match(/\bat \((-?[0-9.]+),(-?[0-9.]+)\)/);
  assert.ok(match, `expected positioned legend node in ${command}`);
  return Number(match[1]);
}

function legendSampleWidthFromCommand(command) {
  const matches = [...String(command).matchAll(/\((-?[0-9.]+),(-?[0-9.]+)\)/g)];
  assert.ok(matches.length >= 2, `expected sample line points in ${command}`);
  return Math.abs(Number(matches[1][1]) - Number(matches[0][1]));
}

function legendSampleLeftInsetFromCommands(boxCommand, sampleCommand) {
  const boxMatches = [...String(boxCommand).matchAll(/\((-?[0-9.]+),(-?[0-9.]+)\)/g)];
  const sampleMatches = [...String(sampleCommand).matchAll(/\((-?[0-9.]+),(-?[0-9.]+)\)/g)];
  assert.ok(boxMatches.length >= 2, `expected legend box points in ${boxCommand}`);
  assert.ok(sampleMatches.length >= 1, `expected legend sample points in ${sampleCommand}`);
  const boxLeft = Math.min(...boxMatches.map((match) => Number(match[1])));
  return Number(sampleMatches[0][1]) - boxLeft;
}

test("PGFPlots direct plot labels retain the current legend-line style for inline references", () => {
  const body = String.raw`
    \addplot[blue,ultra thick] {x};
    \label{upper}
    \addplot[red,densely dashed,thick] {-x};
    \label{lower}
    \node at (0,0) {\ref{upper}, \ref{lower}, \ref{ordinary}};
  `;
  const addplots = [
    { options: { blue: true, "ultra thick": true } },
    { options: { red: true, "densely dashed": true, thick: true } }
  ];
  const bindings = collectPgfplotsPlotReferences(body, addplots);
  const lowered = lowerPgfplotsPlotReferences(body, addplots);

  assert.equal(bindings.get("upper").replace(/\s/g, ""), "blue,ultrathick");
  assert.equal(bindings.get("lower").replace(/\s/g, ""), "red,thick,denselydashed");
  assert.match(lowered, /\\tikzkitplotsample\{blue,\s*ultra thick\}/);
  assert.match(lowered, /\\tikzkitplotsample\{red,\s*thick,\s*densely dashed\}/);
  assert.match(lowered, /\\ref\{ordinary\}/);
});

test("pgfplots axis model owns ranges, ticks, grid, plots, and labels", () => {
  const axis = createAxisModel({
    axisOptions: {
      xmin: 0,
      xmax: 5,
      ymin: 0,
      ymax: 5,
      grid: "major",
      xlabel: "$x$"
    },
    ranges: { xMin: 0, xMax: 5, yMin: 0, yMax: 5 },
    geometry: { origin: { x: 10, y: 20 }, width: 100, height: 50 },
    addplots: [{ type: "coordinates", options: { mark: "o" }, points: [{ x: 0, y: 2 }, { x: 5, y: 2 }] }]
  });

  assert.equal(axis.type, "Axis");
  assert.equal(axis.grid.x, true);
  assert.equal(axis.labels.x, "$x$");
  assert.deepEqual(axis.dataToCanvas.mapPoint({ x: 5, y: 5 }), { x: 110, y: 70 });
  assert.deepEqual(axisModelToSceneGraphPlan(axis), ["bounds", "grid", "axis-lines", "ticks", "plots", "labels"]);
});

test("pgfplots axis environment seam owns discovery and option merging", () => {
  const diagnostics = [];
  const calls = [];
  const dependencies = { marker: "axis dependencies" };
  const source = String.raw`\begin{tikzpicture}[scale=2,x=1cm]
\begin{semilogxaxis}[xmin=0,x=2cm]
\addplot {x};
\end{semilogxaxis}
\end{tikzpicture}`;
  const rendered = expandPgfplotsAxes(source, diagnostics, { runtime: true }, dependencies, (axisOptions, body, options, emittedDiagnostics, axisDependencies) => {
    calls.push({ axisOptions, body, options, emittedDiagnostics, axisDependencies });
    return "<axis/>";
  });

  assert.equal(rendered, String.raw`\begin{tikzpicture}[scale=2,x=1cm]
<axis/>
\end{tikzpicture}`);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].axisOptions.xmode, "log");
  assert.equal(calls[0].axisOptions.x, "2cm");
  assert.equal(calls[0].axisOptions.xmin, "0");
  assert.equal(calls[0].axisOptions.scale, undefined);
  assert.equal(calls[0].axisOptions["tikzkit pgfplots picture scale"], 2);
  assert.equal(calls[0].axisOptions["pgfplots explicit x unit"], true);
  assert.equal(calls[0].axisOptions["pgfplots explicit y unit"], false);
  assert.equal(calls[0].body.trim(), String.raw`\addplot {x};`);
  assert.deepEqual(calls[0].options, { runtime: true });
  assert.equal(calls[0].emittedDiagnostics, diagnostics);
  assert.equal(calls[0].axisDependencies, dependencies);
  assert.equal(findNextPgfplotsEnvironment(source, 0).name, "semilogxaxis");
  assert.deepEqual(findContainingTikzPictureOptions(source, source.indexOf(String.raw`\begin{semilogxaxis}`)), { scale: "2", x: "1cm" });
  assert.ok(PGFPLOTS_ENVIRONMENTS.some((environment) => environment.name === "ternaryaxis"));
});

test("pgfplots axis lowering sees tikzstyle aliases declared before the axis", () => {
  const calls = [];
  const source = String.raw`\begin{tikzpicture}
\tikzstyle{training}=[blue,dashed,thick,samples=7]
\begin{axis}[xmin=0,xmax=1,ymin=0,ymax=1]
\addplot[domain=0:1,training] {x};
\end{axis}
\end{tikzpicture}`;
  expandPgfplotsAxes(source, [], {}, {}, (_axisOptions, _body, options) => {
    calls.push(options);
    return "<axis/>";
  });

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].pgfplotsStyleDefinitions.training, {
    blue: true,
    dashed: true,
    thick: true,
    samples: "7"
  });
});

test("pgfplots axis x/y line middle lowers to arrowed middle axes without a box frame", () => {
  const source = String.raw`\documentclass[tikz]{standalone}
\usepackage{pgfplots}
\begin{document}
\begin{tikzpicture}
\begin{axis}[axis x line=middle,axis y line=middle,xmin=0,xmax=1,ymin=0,ymax=1]
\addplot[domain=0:1] {x};
\end{axis}
\end{tikzpicture}
\end{document}`;
  const parsed = parseTikz(source);
  const body = parsed.ast.pictures[0].body;

  assert.equal(parsed.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length, 0);
  assert.ok(!body.includes("axis frame"), "middle axes should not lower to a boxed axis frame");
  assert.ok(body.includes("axis line"), "middle axes should lower to explicit axis line commands");
  assert.ok(body.includes("-stealth"), "middle axes should use classic stealth arrowed axis lines");
});

test("pgfplots center axes use non-boxed default limits for automatic ticks", () => {
  const source = String.raw`
\begin{tikzpicture}
  \begin{axis}[domain=0:2.7,xlabel=$x$,smooth,thick,axis lines=center,legend pos=north west]
    \addplot[color=blue]{x*ln(x)};
    \addplot[color=red]{x-1};
    \legend{$x \, \ln(x)$,$x-1$}
  \end{axis}
\end{tikzpicture}`;

  const result = tikzToSvg(source, { mathRenderer: "svg-text" });
  const texts = result.ir.items.filter((item) => item.type === "textNode").map((item) => item.text);

  assert.deepEqual(result.diagnostics, []);
  assert.ok(texts.includes("0.5"), "native PGFPlots places half-step x ticks for this center-axis range");
  assert.ok(texts.includes("2.5"), "native PGFPlots keeps the last x tick inside the non-enlarged domain");
  assert.equal(texts.includes("3"), false, "non-boxed center axes should not auto-enlarge y limits enough to show tick 3");
});

test("pgfplots coordinate and addplot modules parse data without renderer knowledge", () => {
  assert.deepEqual(parsePgfplotsCoordinateList("(0,2) (5,2)"), [
    { x: 0, y: 2, raw: "(0,2)" },
    { x: 5, y: 2, raw: "(5,2)" }
  ]);

  const rowedPoints = parsePgfplotsCoordinateList(String.raw`(0,0,0) (0,1,0)

(1,0,2) (1,1,3) (1,2,0)`);
  assert.deepEqual(rowedPoints.rows.map((row) => row.length), [2, 3]);
  assert.deepEqual(rowedPoints.rows[1].map((point) => point.z), [2, 3, 0]);

  const plot = parseCoordinateAddplot(String.raw`\addplot[mark=o] coordinates {(0,2) (5,2)};`);

  assert.equal(plot.type, "Plot");
  assert.equal(plot.plotType, "coordinates");
  assert.equal(plot.options.mark, "o");
  assert.equal(plot.points.length, 2);
});

test("pgfplots addplot parser owns coordinate, table, function, and parametric plot statements", () => {
  const diagnostics = [];
  const plots = parseAddplots(
    String.raw`\addplot+[myplot] coordinates {(0,0) (1,1)} node[pos=.5] {mid};
\addplot3[point meta=\thisrow{meta}] table[x=t,y=v,z=w] {t v w meta
0 1 2 7
1 2 3 8};
\addplot[domain=0:1] ({x},{x^2}) -- (axis cs:1,0);
\addplot expression[red] {sin(x)};`,
    {
      pgfplotsStyleDefinitions: {
        myplot: { blue: true, mark: "o" }
      }
    },
    diagnostics
  );

  assert.equal(diagnostics.length, 0);
  assert.equal(plots.length, 4);
  assert.equal(plots[0].type, "coordinates");
  assert.equal(plots[0].options.blue, true);
  assert.equal(plots[0].options.mark, "o");
  assert.equal(plots[0].options["pgfplots plus"], true);
  assert.equal(plots[0].options["pgfplots explicit options"], true);
  assert.deepEqual(plots[0].points.map(({ x, y }) => ({ x, y })), [{ x: 0, y: 0 }, { x: 1, y: 1 }]);
  assert.deepEqual(plots[0].coordinateRows.map((row) => row.length), [2]);
  assert.deepEqual(plots[0].nodes, [{ options: { pos: ".5" }, text: "mid" }]);
  assert.equal(plots[1].source, "table");
  assert.equal(plots[1].is3d, true);
  assert.deepEqual(plots[1].points[0], {
    x: 0,
    y: 1,
    z: 2,
    meta: 7,
    raw: "(0,1,2)",
    columns: { t: "0", v: "1", w: "2", meta: "7" }
  });
  assert.equal(plots[2].type, "parametric");
  assert.equal(plots[2].xExpression, "x");
  assert.equal(plots[2].yExpression, "x^2");
  assert.deepEqual(plots[2].fillAnchor, { x: 1, y: 0 });
  assert.equal(plots[3].type, "function");
  assert.equal(plots[3].expression, "sin(x)");
  assert.equal(plots[3].options.red, true);
});

test("pgfplots addplot3 parametric tuples preserve z and lower through 3d projection", () => {
  const source = String.raw`\begin{tikzpicture}
\begin{axis}[view={335}{50},domain=-2:2,grid=major]
  \addplot3+[domain=0:2*pi,samples=40,samples y=0]
    ({sin(deg(x))},{cos(deg(x))},{x});
\end{axis}
\end{tikzpicture}`;
  const plots = parseAddplots(String.raw`\addplot3+[domain=0:2*pi,samples=40,samples y=0]
    ({sin(deg(x))},{cos(deg(x))},{x});`);

  assert.equal(plots.length, 1);
  assert.equal(plots[0].is3d, true);
  assert.equal(plots[0].xExpression, "sin(deg(x))");
  assert.equal(plots[0].yExpression, "cos(deg(x))");
  assert.equal(plots[0].zExpression, "x");
  const sampled = sampleParametricDataPoints(plots[0], {}, { pgfplotsSamples: 40 });
  assert.equal(sampled.length, 40);
  assert.ok(sampled.every((point) => Number.isFinite(point.z)));

  const result = tikzToSvg(source, { mathRenderer: "svg-text" });
  assert.deepEqual(result.diagnostics, []);
  assert.match(result.svg, /<path d="M [^"]+(?: L [^"]+){20,}" stroke="blue"/);
  assert.ok((result.svg.match(/stroke="rgb\(191 191 191\)"/g) || []).length >= 6, "expected projected 3d grid lines");
  assert.ok((result.svg.match(/fill="rgb\(0 0 204\)"/g) || []).length >= 35, "addplot3+ should preserve the default cycle mark");
});

test("pgfplots addplot3 coordinate plots lower through the 3d projection", () => {
  const plot = parseAddplots(String.raw`\addplot3[blue,thick] coordinates {(0,0,0) (1,1,1)};`)[0];
  const commands = renderAddplot(
    plot,
    {},
    { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 },
    {
      mapPoint: () => assert.fail("3d coordinate plots must not use the 2d mapper"),
      mapPoint3d: ({ x, y, z }) => ({ x: x + 2 * y, y: 3 * z })
    }
  );

  assert.deepEqual(commands, [String.raw`\draw[axis plot, blue, thick] (0,0) -- (3,3);`]);
});

test("pgfplots quiver normalizes namespaced scale arrows", () => {
  const sampled = sampleAxisQuiverPlot(
    {
      type: "function",
      is3d: true,
      expression: "0",
      options: {
        domain: "0:0",
        "y domain": "0:0",
        samples: "1",
        "/pgfplots/quiver": true,
        "quiver/u": "1",
        "quiver/v": "0",
        "quiver/w": "0",
        "quiver/scale arrows": "4"
      }
    },
    {},
    { xMin: 0, xMax: 0, yMin: 0, yMax: 0, zMin: 0, zMax: 1 },
    { mapPoint3d: (point) => ({ x: point.x, y: point.y }) }
  );

  assert.equal(sampled.samples.length, 1);
  assert.equal(sampled.samples[0].end.x - sampled.samples[0].start.x, 4);
});

test("pgfplots quiver surveys 3d vector starts and ends for axis ranges", () => {
  const ranges = computeAxisRanges(
    { domain: "0:1", "y domain": "0:0", samples: 2, enlargelimits: "false" },
    [
      {
        type: "function",
        is3d: true,
        expression: "-4",
        options: { quiver: "u={1}, v={0}, w={1}, scale arrows=2" }
      },
      { type: "function", is3d: true, expression: "0", options: { surf: true, samples: 2 } }
    ]
  );

  assert.deepEqual(ranges, { xMin: 0, xMax: 3, yMin: -1, yMax: 1, zMin: -4, zMax: 0 });
});

test("pgfplots quiver update limits=false keeps vector ends out of the survey", () => {
  const ranges = computeAxisRanges(
    { domain: "0:1", "y domain": "0:0", samples: 2, enlargelimits: "false" },
    [{
      type: "function",
      is3d: true,
      expression: "-4",
      options: { quiver: "u={1}, v={0}, w={1}, scale arrows=2, update limits=false" }
    }]
  );

  assert.deepEqual(ranges, { xMin: 0, xMax: 1, yMin: -1, yMax: 1, zMin: -5, zMax: -3 });
});

test("pgfplots 3d log axes discard zero samples and use decade ticks", () => {
  const axisOptions = {
    domain: "1.5:6",
    "y domain": "0:10^9",
    ymode: "log",
    samples: "46",
    view: "{10}{15}",
    "pgfplots 3d surface": true
  };
  const plot = {
    type: "function",
    is3d: true,
    expression: "x*x*y",
    options: { surf: true, samples: "46" }
  };
  const ranges = computeAxisRanges(axisOptions, [plot]);

  assert.ok(ranges.yMin > 2e7 && ranges.yMin < 2.3e7);
  // Native FPU survey ends just below the mathematical domain endpoint.
  assert.ok(Math.abs(ranges.yMax / 999944763.889 - 1) < 1e-6);
  const commands = renderAxis3DTicks(axisOptions, ranges, createAxisGeometry(axisOptions, ranges));
  const labels = commands.filter((command) => command.includes("axis tick label"));
  assert.ok(labels.some((command) => command.endsWith("{$10^{8}$};")));
  assert.ok(labels.some((command) => command.endsWith("{$10^{9}$};")));
  assert.equal(labels.some((command) => command.includes("200000000")), false);
});

test("pgfplots addplot parser samples supported raw gnuplot chi-squared plots inside foreach", () => {
  const plots = parseAddplots(String.raw`\foreach \k in {1,2} {%
    \addplot+[mark={}] gnuplot[raw gnuplot] {%
      isint(x) = (int(x)==x);
      log2 = 0.693147180559945;
      chisq(x,k)=k<=0||!isint(k)?1/0:x<=0?0.0:exp((0.5*k-1.0)*log(x)-0.5*x-lgamma(0.5*k)-k*0.5*log2);
      set xrange [1.00000e-5:8];
      set yrange [0.00000:0.500000];
      samples=5;
      plot chisq(x,\k)};
    \addlegendentryexpanded{$k = \k$}}`);

  assert.equal(plots.length, 2);
  assert.equal(plots[0].source, "gnuplot");
  assert.equal(plots[0].type, "coordinates");
  assert.equal(plots[0].options.mark, "none");
  assert.equal(plots[0].points.length >= 4, true);
  assert.equal(plots[1].points.length, 5);
  assert.equal(plots[1].points[0].x < 0.001, true);
  assert.equal(plots[0].points.at(-1).x, 8);
  assert.ok(plots[1].points.some((point) => point.y > 0.18 && point.y < 0.19), "k=2 pdf should sample near 0.184");
});

test("pgfplots raw gnuplot evaluates generic constants, functions, ranges, and radian trigonometry", () => {
  const diagnostics = [];
  const plots = parseAddplots(String.raw`\addplot[blue, very thick] gnuplot[raw gnuplot] {
    scale = 2;
    wave(t) = scale * sin(t);
    set xrange [0:pi];
    set yrange [-2:2];
    set samples 5;
    plot wave(x)
  };`, {}, diagnostics);

  assert.equal(diagnostics.length, 0, diagnostics.map((entry) => entry.message).join("; "));
  assert.equal(plots.length, 1);
  assert.equal(plots[0].points.length, 5);
  assert.equal(plots[0].points[0].x, 0);
  assert.equal(plots[0].points.at(-1).x, 3.141593);
  assert.ok(Math.abs(plots[0].points[2].y - 2) < 1e-6);
});

test("pgfplots raw gnuplot no longer depends on a chisq function name", () => {
  const diagnostics = [];
  const plots = parseAddplots(String.raw`\addplot gnuplot[raw gnuplot] {
    isint(t) = (int(t) == t);
    logtwo = 0.693147180559945;
    density(t, freedom) = freedom <= 0 || !isint(freedom) ? 1/0 : t <= 0 ? 0 : exp((0.5*freedom-1.0)*log(t)-0.5*t-lgamma(0.5*freedom)-freedom*0.5*logtwo);
    set xrange [0.00001:8];
    set yrange [0:0.5];
    samples = 5;
    plot density(x,2)
  };`, {}, diagnostics);

  assert.equal(diagnostics.length, 0, diagnostics.map((entry) => entry.message).join("; "));
  assert.equal(plots.length, 1);
  assert.equal(plots[0].points.length, 5);
  assert.ok(plots[0].points.some((point) => point.y > 0.18 && point.y < 0.19));
});

test("pgfplots addplot parser samples supported raw gnuplot chi-squared CDF plots", () => {
  const plots = parseAddplots(String.raw`\addplot+[mark={}] gnuplot[raw gnuplot] {%
    igamma2(a,x) = igamma(a,x)*gamma(a);
    chisq(x,k)=igamma2(k/2.0, x/2.0) / gamma(k/2.0);
    set xrange [0:4];
    set yrange [0:1.0];
    samples=3;
    plot chisq(x,2)};`);

  assert.equal(plots.length, 1);
  assert.equal(plots[0].source, "gnuplot");
  assert.deepEqual(plots[0].points.map((point) => point.x), [0, 2, 4]);
  assert.ok(plots[0].points[1].y > 0.63 && plots[0].points[1].y < 0.633, "k=2 CDF at x=2 should be about 0.632");
});

test("pgfplots legend parser supports expanded legend entries after foreach expansion", () => {
  assert.deepEqual(
    parseLegendEntries(String.raw`\foreach \k in {2,3} {%
  \addlegendentryexpanded{$k = \k$}}
\addlegendentry[forget plot]{$k = 4$}`),
    ["$k = 2$", "$k = 3$", "$k = 4$"]
  );
});

test("pgfplots cycle list declarations feed addplot cycle styles", () => {
  const cycleLists = collectPgfplotsCycleLists(String.raw`\pgfplotscreateplotcyclelist{mylist}{%
{yellow},
{neongreen, densely dashed},
{turquoise, dashed},
{blue,densely dotted}}`, new Map([["neongreen", "#00dd00"]]));
  const rendered = renderPgfplotsAxisAsTikz(
    { "cycle list name": "mylist", xmin: "0", xmax: "1", ymin: "0", ymax: "1" },
    String.raw`\addplot+[mark={}] coordinates {(0,0) (1,1)};
\addplot+[mark={}] coordinates {(0,1) (1,0)};`,
    { pgfplotsCycleLists: cycleLists },
    [],
    {
      parseAddplots,
      parseLegendEntries,
      parsePgfplotsDeclaredFunctions,
      optionValues: (value) => (Array.isArray(value) ? value : value ? [value] : []),
      preparePgfplotsAxisOptions: (axisOptions) => axisOptions,
      computeAxisRanges,
      isSurfacePlot,
      renderAddplot,
      renderAxis3DGrid: () => [],
      renderAxis3DBox: () => [],
      renderAxis3DTicks: () => [],
      renderAxisLabels3D: () => [],
      renderAxis3DColorbar: () => [],
      renderAxisOverlayStatements: () => [],
      renderTernaryAxisAsTikz: () => "",
      parsePgfplotsColormaps: () => ({})
    }
  );

  assert.match(rendered, /\\draw\[axis plot, yellow(?:,|\])/);
  assert.match(rendered, /\\draw\[axis plot, draw=#00dd00, densely dashed(?:,|\])/);
  assert.doesNotMatch(rendered, /axis mark/);
});

test("pgfplots lowers two-parameter addplot3 tuples into a surface grid", () => {
  const result = tikzToSvg(String.raw`\begin{tikzpicture}
    \begin{axis}[domain=0:2,y domain=0:2*pi,samples=3,xmin=-1.5,xmax=1.5,ymin=-1.5,ymax=1.5,zmin=0,zmax=2]
      \addplot3[surf,z buffer=sort] ({cos(deg(y))},{sin(deg(y))},{x});
    \end{axis}
  \end{tikzpicture}`);
  const surfaces = result.ir.items.filter((item) => item.type === "path" && item.subtype === "axis-surface");

  assert.equal(result.diagnostics.length, 0);
  assert.equal(surfaces.length, 8);
  assert.ok(surfaces.some((item) => item.style.fill && item.style.fill !== "none"));
});

test("pgfplots expands explicit arithmetic tick sequences", () => {
  assert.deepEqual(axisTickValues("{0, 2, ..., 24}", "x", []), [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]);
});

test("pgfplots uses the built-in viridis colormap for surfaces", () => {
  const result = tikzToSvg(String.raw`\begin{tikzpicture}
    \begin{axis}[domain=0:1,y domain=0:1,samples=2]
      \addplot3[surf,colormap name=viridis] {x+y};
    \end{axis}
  \end{tikzpicture}`);
  const fills = result.ir.items
    .filter((item) => item.type === "path" && item.subtype === "axis-surface")
    .map((item) => item.style.fill)
    .filter((fill) => fill && fill !== "none");

  assert.equal(result.diagnostics.length, 0);
  assert.ok(fills.length > 0);
  assert.ok(fills.every((fill) => /^rgb\(/.test(fill)));
  assert.ok(fills.some(fill => {
    const [r, g] = fill.match(/[\d.]+/g).map(Number);
    return r >= 30 && r < 50 && g >= 100 && g < 300;
  }));
});

test("pgfplots uses the native hot colormap for an implicit surface", () => {
  const ranges = { zMin: 0, zMax: 3 };

  // Native metrics.ltx UNIT hot probes include quantized invh=0.003.
  [[0,0,1], [1,.99901,0], [1,.498,0], [1,0,0]].forEach((expected, z) => {
    const actual = pgfplotsSurfaceColor(z, ranges).match(/[\d.]+/g).map(Number);
    expected.forEach((channel, i) => assert.ok(Math.abs(actual[i] - channel * 255) < .01));
  });
});

test("pgfplots 3d axis lines left renders three open axes instead of a box", () => {
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1, zMin: 0, zMax: 2 };
  const geometry = createAxisGeometry({ width: "6cm", height: "5cm", view: "{25}{30}" }, ranges);
  const commands = renderAxis3DBox({ "axis lines": "left" }, ranges, geometry);

  assert.equal(commands.length, 3);
  assert.ok(commands.every((command) => command.includes("-stealth")));
  assert.ok(commands.every((command) => !command.includes("cycle")));
  const [, xStart, xEnd] = commands[0].match(/\] (\([^)]*\)) -- (\([^)]*\));$/);
  const [, yStart] = commands[1].match(/\] (\([^)]*\)) -- (\([^)]*\));$/);
  const [, zStart] = commands[2].match(/\] (\([^)]*\)) -- (\([^)]*\));$/);
  assert.equal(yStart, xEnd, "the projected y axis should continue from the outward x-axis endpoint");
  assert.equal(zStart, xStart, "the projected z axis should share the outward x-axis origin");
});

test("pgfplots 3d axis lines left suppresses opposite-edge tick marks", () => {
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1, zMin: 0, zMax: 2 };
  const geometry = createAxisGeometry({ width: "6cm", height: "5cm", view: "{25}{30}" }, ranges);
  const tickOptions = { "axis lines": "left", xtick: "{-1,1}", ytick: "{-1,1}", ztick: "{0,2}" };
  const commands = renderAxis3DTicks(tickOptions, ranges, geometry);

  // Two transverse surfaces contribute x/z ticks; the upper x side of
  // the y edge is suppressed. Shared-corner marks are deduplicated.
  assert.equal(commands.filter((command) => command.startsWith(String.raw`\draw[axis tick,`)).length, 8);
  assert.equal(commands.filter((command) => command.includes("axis tick label")).length, 6);
});

test("pgfplots oblique tick labels use measured native near-ticklabel placement", () => {
  const ranges = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -50, zMax: 150 };
  const axisOptions = {
    "pgfplots 3d surface": true,
    "axis lines": "left",
    xtick: "{4}",
    ytick: "{-5}",
    ztick: "{}",
    xlabel: "$x$",
    ylabel: "$y$"
  };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const tickCommands = renderAxis3DTicks(axisOptions, ranges, geometry);
  const labelCommands = renderAxisLabels3D(axisOptions, ranges, geometry);

  const xTick = tickCommands.find((command) => command.endsWith("{4};"));
  const yTick = tickCommands.find((command) => command.endsWith("{\u22125};"));
  assert.ok(isTickLabel(xTick, { anchor: "center" }));
  assert.ok(isTickLabel(yTick, { anchor: "center" }));
  assert.match(xTick, /inner sep=\.3333em/);
  assert.match(yTick, /inner sep=\.3333em/);
  assert.doesNotMatch(xTick, /outer sep=0pt/);
  assert.doesNotMatch(yTick, /outer sep=0pt/);
  const labels = tikzToSvg(`\\begin{tikzpicture}${labelCommands.join("\n")}\\end{tikzpicture}`).ir.items;
  assert.equal(labels.filter(item => item.type === "textNode").length, 2);
  assert.ok(labelCommands.every(command => command.includes("anchor=center")));
  assert.ok(labels.filter(item => item.type === "textNode").every(item => item.style.preferNativeMath));
  // Physical locations, including both axes at the shared corner, are
  // measured against MacTeX in pgfplots-3d-label-metrics.test.js.
});

test("pgfplots top-view surface axes lower through 2D frame and ticks", () => {
  const rendered = renderPgfplotsAxisAsTikz(
    { view: "{0}{90}", xmin: "-2", xmax: "2", ymin: "-2", ymax: "2", "axis equal image": true },
    String.raw`\addplot3[surf,samples=2,shader=interp] {x+y};`,
    {},
    [],
    {
      parseAddplots,
      parseLegendEntries,
      parsePgfplotsDeclaredFunctions,
      optionValues: (value) => (Array.isArray(value) ? value : value ? [value] : []),
      preparePgfplotsAxisOptions: (axisOptions) => axisOptions,
      computeAxisRanges,
      isSurfacePlot,
      renderAddplot,
      renderAxis3DGrid,
      renderAxis3DBox,
      renderAxis3DBoxForeground,
      renderAxis3DTicks,
      renderAxisLabels3D,
      renderAxis3DColorbar,
      renderAxisOverlayStatements,
      renderTernaryAxisAsTikz: () => "",
      parsePgfplotsColormaps: () => ({})
    }
  );

  assert.match(rendered, /\\path\[[^\]]*axis surface raster image=/);
  assert.doesNotMatch(rendered, /axis surface image cell/);
  assert.doesNotMatch(rendered, /\\draw\[axis surface,/);
  assert.match(rendered, /\\draw\[axis frame,/);
  assert.doesNotMatch(rendered, /axis 3d grid|axis line, gray!70/);
  assert.doesNotMatch(rendered, /anchor=west, font=\\scriptsize\] at .* \{2\}/);
});

test("pgfplots surface layers keep grid below surfaces and axis annotations above", () => {
  const rendered = renderPgfplotsAxisAsTikz(
    {
      view: "{10}{65}",
      domain: "-1:1",
      "y domain": "-1:1",
      samples: "2",
      grid: "major",
      xlabel: "x",
      ylabel: "y",
      zlabel: "z",
      "3d box": "complete"
    },
    String.raw`\addplot3[surf] {x+y};
\node at (axis cs:0,0,0) {origin};`,
    {},
    [],
    {
      parseAddplots,
      parseLegendEntries,
      parsePgfplotsDeclaredFunctions,
      optionValues: (value) => (Array.isArray(value) ? value : value ? [value] : []),
      preparePgfplotsAxisOptions: (axisOptions) => axisOptions,
      computeAxisRanges,
      isSurfacePlot,
      renderAddplot,
      renderAxis3DGrid,
      renderAxis3DBox,
      renderAxis3DBoxForeground,
      renderAxis3DTicks,
      renderAxisLabels3D,
      renderAxis3DColorbar,
      renderAxisOverlayStatements,
      renderTernaryAxisAsTikz: () => "",
      parsePgfplotsColormaps: () => ({})
    }
  );

  const axisLineIndexes = [...rendered.matchAll(/\\draw\[axis line, black, line width=0\.4pt\]/g)].map((match) => match.index);
  const backgroundAxisLineIndex = axisLineIndexes[0];
  const foregroundAxisLineIndex = axisLineIndexes.at(-1);
  const tickIndex = rendered.indexOf(String.raw`\draw[axis tick, gray, line width=0.2pt]`);
  const gridIndex = rendered.indexOf(String.raw`\draw[axis 3d grid,`);
  // Internal viewport/quick-paint options may precede the semantic role.
  const surfaceIndex = rendered.search(/\\path\[[^\]]*axis surface fill,/);
  const surfaceMeshIndex = rendered.search(/\\draw\[[^\]]*axis surface mesh,/);
  const overlayIndex = rendered.indexOf(String.raw`{origin};`);
  const labelIndex = rendered.indexOf(String.raw`\node[axis label,`);

  assert.ok(backgroundAxisLineIndex >= 0);
  assert.ok(foregroundAxisLineIndex >= 0);
  assert.ok(tickIndex >= 0);
  assert.ok(gridIndex >= 0);
  assert.ok(surfaceIndex >= 0);
  assert.ok(surfaceMeshIndex >= 0);
  assert.ok(overlayIndex >= 0);
  assert.ok(labelIndex >= 0);
  assert.ok(gridIndex < tickIndex);
  assert.ok(tickIndex < backgroundAxisLineIndex);
  assert.ok(backgroundAxisLineIndex < surfaceIndex);
  assert.ok(surfaceIndex < surfaceMeshIndex);
  assert.ok(surfaceMeshIndex < overlayIndex);
  assert.ok(overlayIndex < labelIndex);
  assert.ok(labelIndex < foregroundAxisLineIndex);
});

test("pgfplots legend parser owns addlegendentry and legend list statements", () => {
  assert.deepEqual(
    parseLegendEntries(String.raw`\addlegendentry{$\sin x$}
\addlegendentry{cosine}
\legend{{$x,y$}, {z}, plain}`),
    ["$\\sin x$", "cosine", "$x,y$", "z", "plain"]
  );
});

test("pgfplots axis overlay lowering owns axis coordinate statement transforms", () => {
  const ranges = { xMin: 0, xMax: 10, yMin: -1, yMax: 1 };
  const geometry = {
    origin: { x: 5, y: 7 },
    width: 100,
    height: 50,
    mapPoint: ({ x, y }) => ({
      x: 5 + ((x - ranges.xMin) / (ranges.xMax - ranges.xMin)) * 100,
      y: 7 + ((y - ranges.yMin) / (ranges.yMax - ranges.yMin)) * 50
    })
  };

  assert.deepEqual(
    renderAxisOverlayStatements(
      String.raw`\node at (axis cs:5,0) {mid};
\draw (rel axis cs:.25,.75) -- (\pgfkeysvalueof{/pgfplots/xmin},2);
\draw (axis cs:5,0) -- ++(axis direction cs:2,.5);
\path[axis pin edge] (axis cs:12,2) -- (axis description cs:1,1);`,
      ranges,
      geometry
    ),
    [
      String.raw`\node [tikzkit clip rect={5,7,105,57}] at (55,32) {mid};`,
      String.raw`\draw [tikzkit clip rect={5,7,105,57}] (30,44.5) -- (5,82);`,
      String.raw`\draw [tikzkit clip rect={5,7,105,57}] (55,32) -- ++(20,12.5);`,
      String.raw`\path[tikzkit clip rect={5,7,105,57},axis pin edge] (125,82) -- (105,57);`
    ]
  );
});

test("pgfplots axis overlay lowering evaluates braced math coordinate components", () => {
  const ranges = { xMin: 0, xMax: 10, yMin: 0, yMax: 1 };
  const geometry = {
    origin: { x: 0, y: 0 },
    width: 100,
    height: 50,
    mapPoint: ({ x, y }) => ({ x: x * 10, y: y * 50 })
  };

  assert.deepEqual(
    renderAxisOverlayStatements(
      String.raw`\draw[<->] (axis cs:{8-sqrt(4)},{.2+.1}) -- (axis cs:{8+sqrt(4)},{.2+.1});`,
      ranges,
      geometry
    ),
    [String.raw`\draw[tikzkit clip rect={0,0,100,50},<->] (60,15) -- (100,15);`]
  );
});

test("pgfplots axis overlay lowering projects three-dimensional coordinate systems", () => {
  const ranges = { xMin: 0, xMax: 10, yMin: 0, yMax: 20, zMin: 0, zMax: 30 };
  const geometry = {
    is3d: true,
    origin: { x: 5, y: 7 },
    width: 100,
    height: 50,
    mapPoint3d: ({ x, y, z = 0 }) => ({ x: 5 + x + 2 * y, y: 7 + 3 * z }),
    mapNormalizedPoint3d: ({ x, y, z = 0 }) => ({ x: 5 + 100 * x + 20 * y, y: 7 + 50 * z }),
    mapAxisDirection3d: ({ x, y, z = 0 }) => ({ x: 100 * x + 20 * y, y: 50 * z })
  };

  assert.deepEqual(
    renderAxisOverlayStatements(
      String.raw`\node at (axis cs:1,2,3) {data};
\draw (rel axis cs:.25,.5,.75) -- (normalized axis cs:.5,.25,.1);
\draw (axis cs:1,2) -- ++(axis direction cs:2,4,6);`,
      ranges,
      geometry
    ),
    [
      String.raw`\node [tikzkit clip polygon={5,7;55,7;55,97;5,97}] at (10,16) {data};`,
      String.raw`\draw [tikzkit clip polygon={5,7;55,7;55,97;5,97}] (40,44.5) -- (60,12);`,
      String.raw`\draw [tikzkit clip polygon={5,7;55,7;55,97;5,97}] (10,7) -- ++(24,10);`
    ]
  );
});

test("pgfplots axis overlay lowering owns pgfextra pathellipse primitives", () => {
  const ranges = { xMin: 0, xMax: 10, yMin: -1, yMax: 1 };
  const geometry = {
    origin: { x: 5, y: 7 },
    width: 100,
    height: 50,
    mapPoint: ({ x, y }) => ({
      x: 5 + ((x - ranges.xMin) / (ranges.xMax - ranges.xMin)) * 100,
      y: 7 + ((y - ranges.yMin) / (ranges.yMax - ranges.yMin)) * 50
    })
  };

  assert.deepEqual(
    renderAxisOverlayStatements(
      String.raw`\draw[blue, thick] \pgfextra{
  \pgfpathellipse{\pgfplotspointaxisxy{5}{0}}
    {\pgfplotspointaxisdirectionxy{2}{0}}
    {\pgfplotspointaxisdirectionxy{0}{0.5}}
};`,
      ranges,
      geometry
    ),
    [String.raw`\draw[tikzkit clip rect={5,7,105,57},blue, thick] (55,32) ellipse (20 and 12.5);`]
  );
});

test("pgfplots axis direction vectors use enlarged transform ranges for overlays", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    xmin: "-1.5",
    xmax: "1.5",
    enlargelimits: "true"
  };
  const ranges = { xMin: -1.5, xMax: 1.5, yMin: 0, yMax: 2.475 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const width = parseDimension("195pt"), height = parseDimension("162pt");

  assert.deepEqual(
    renderAxisOverlayStatements(
      String.raw`\draw[blue, thick] \pgfextra{
  \pgfpathellipse{\pgfplotspointaxisxy{0}{1}}
    {\pgfplotspointaxisdirectionxy{0.87}{0}}
    {\pgfplotspointaxisdirectionxy{0}{0.87}}
};`,
      ranges,
      geometry
    ),
    [String.raw`\draw[tikzkit clip rect={0,0,${testNumber(width)},${testNumber(height)}},blue, thick] (${testNumber(width / 2)},${testNumber(height * 1.225 / 2.7)}) ellipse (${testNumber(width * .87 / 3.6)} and ${testNumber(height * .87 / 2.7)});`]
  );
});

test("pgfplots expression evaluator owns declared functions, trig mode, and endpoint sampling", () => {
  const declarations = parsePgfplotsDeclaredFunctions(String.raw`f(\x)=\x^2; g(\x,\y)=f(\x)+\y`);

  assert.equal(declarations.length, 2);
  assert.equal(evaluateAxisExpression("f(x)+g(x,2)", 3, { "pgfplots declared functions": declarations }), 20);
  const constantDeclarations = parsePgfplotsDeclaredFunctions(String.raw`mu=2; sigma=3; h(\x)=\x+mu+sigma`);
  assert.equal(evaluateAxisExpression("h(x)", 4, { "pgfplots declared functions": constantDeclarations }), 9);
  assert.equal(evaluateAxisExpression("50*sin(1/50)", 0, {}), 0.017);
  assert.equal(evaluateAxisExpression("sin(48.294)", 0, {}), 0.74652);
  assert.equal(
    evaluateAxisExpression("x*y*y/(x*x+y*y*y*y)", 0, {}, { y: 0 }),
    0,
    "PGF math leaves an isolated 0/0 surface sample at zero instead of opening a mesh hole"
  );
  assert.ok(Math.abs(evaluateAxisExpression("sin(x)", Math.PI / 2, { "trig format": "rad" }) - 1) < 1e-12);
  assert.ok(Math.abs(evaluateAxisExpression("sin((x*x)r)", Math.sqrt(Math.PI / 2), {}) - 1) < 1e-12);
  assert.equal(
    evaluateAxisExpressionAtSample("-x*ln(x)", 0, {}, { domain: { start: 0, end: 1 }, index: 0, samples: 11 }),
    0
  );
  assert.match(normalizeAxisExpression("sqrt(4)+deg(pi)", false), /Math\.sqrt/);
  assert.equal(pgfMathRuntimePrelude().atan2.fn(1, 0), 90);
});

test("pgfplots declared constants feed sampled 3d surface functions", () => {
  const declarations = parsePgfplotsDeclaredFunctions(String.raw`
    mu11=60;
    mu12=20;
    sigma11=5;
    sigma12=5;
    rho=0.8;
    bivar(\ma,\sa,\mb,\sb,\rho)=
      1/(2*pi*\sa*\sb*\rho) * exp(-((x-\ma)^2/\sa^2 + (y-\mb)^2/\sb^2 - (2*\rho*(x-\ma)*(y-\mb))/(\sa*\sb)))/(2*(1-\rho*\rho));
  `);
  const axisOptions = {
    domain: "40:90",
    "y domain": "0:60",
    samples: "4",
    "pgfplots declared functions": declarations,
    "pgfplots 3d surface": true
  };
  const ranges = { xMin: 40, xMax: 90, yMin: 0, yMax: 60, zMin: 0, zMax: 1 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisSurfacePlot(
    {
      type: "function",
      is3d: true,
      options: { surf: true },
      expression: "bivar(mu11,sigma11,mu12,sigma12,rho)"
    },
    axisOptions,
    ranges,
    geometry,
    {},
    0
  );

  assert.ok(commands.some((command) => command.includes("axis surface fill")), "expected declared constants to produce finite surface patches");
});

test("pgfplots range resolver owns domains, samples, ranges, and surface restrictions", () => {
  const domain = parseDomain("0:2*pi");
  assert.equal(domain.start, 0);
  assert.ok(Math.abs(domain.end - Math.PI * 2) < 1e-12);
  assert.equal(axisSamples("200", 80), 80);

  assert.deepEqual(
    computeAxisRanges({ domain: "0:1", samples: 5 }, [{ type: "function", options: {}, expression: "x^2" }]),
    { xMin: -0.1, xMax: 1.1, yMin: -0.1, yMax: 1.1, zMin: 0, zMax: 1 }
  );
  assert.deepEqual(
    computeAxisRanges(
      { domain: "-5:5", "y domain": "-5:5", samples: 2, enlargelimits: "false" },
      [{ type: "function", is3d: true, options: { surf: true }, expression: "x+y" }]
    ),
    { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -10, zMax: 10 }
  );
  const shallowSurfaceRanges = computeAxisRanges(
    { domain: "-5:5", "y domain": "-5:5", samples: 50, enlargelimits: "false" },
    [{ type: "function", is3d: true, options: { surf: true }, expression: "(x^2+y^2)*sin(1/(x^2+y^2))" }]
  );
  assert.ok(Math.abs(shallowSurfaceRanges.zMin - 0.0154574141) < 1e-6);
  assert.ok(Math.abs(shallowSurfaceRanges.zMax - 0.0175601749) < 1e-8);
  const legacySurfaceSamples = samplePgfplotsSurfaceDomain({ start: -5, end: 5 }, 50);
  assert.deepEqual(
    [legacySurfaceSamples[0], legacySurfaceSamples[1], legacySurfaceSamples[5], legacySurfaceSamples[24], legacySurfaceSamples[25], legacySurfaceSamples[49]],
    [-5, -4.79593, -3.97965, -0.10232, 0.10175, 4.99943]
  );
  const correctedSurfaceSamples = samplePgfplotsSurfaceDomain(
    { start: -5, end: 5 },
    50,
    {},
    { "pgfplots compat": "1.13" }
  );
  assert.equal(correctedSurfaceSamples[49], 4.99943);
  assert.deepEqual(
    computeAxisRanges(
      { xmin: "-1", xmax: "6", ymin: "-0.25", ymax: "2.25", enlargelimits: "true" },
      []
    ),
    { xMin: -1, xMax: 6, yMin: -0.25, yMax: 2.25, zMin: 0, zMax: 1 }
  );

  assert.deepEqual(
    sampleParametricDataPoints(
      { type: "parametric", options: { domain: "0:1", samples: 3 }, xExpression: "x", yExpression: "x^2" },
      {},
      {}
    ),
    [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.25 },
      { x: 1, y: 1 }
    ]
  );

  const zRestriction = parseZRestriction({ "restrict z to domain*": "0:1" }, {});
  assert.deepEqual(zRestriction, { start: 0, end: 1, clamp: true });
  assert.equal(restrictSurfaceZ(2, zRestriction), 1);
  assert.equal(isSurfacePlot({ is3d: true, options: { surf: true } }, {}), true);
});

test("pgfplots enlarged middle axes clip function plots to the final transformed limits", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    "enlarge x limits": "true",
    "enlarge y limits": "true",
    xmin: "0",
    xmax: "pi",
    ymin: "-1",
    ymax: "1"
  };
  const ranges = { xMin: 0, xMax: Math.PI, yMin: -1, yMax: 1, zMin: 0, zMax: 1 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAddplot(
    {
      type: "function",
      expression: "x",
      options: { domain: "-8:8", samples: "200", red: true }
    },
    axisOptions,
    ranges,
    geometry,
    {},
    0
  );
  const path = commands.find((command) => command.startsWith("\\draw[axis plot"));
  const points = [...String(path).matchAll(/\((-?[0-9.]+),(-?[0-9.]+)\)/g)].map((match) => ({
    x: Number(match[1]),
    y: Number(match[2])
  }));

  assert.ok(points.length > 2, `expected sampled path points in ${path}`);
  const enlargedLeft = geometry.mapPoint({ x: geometry.lineRanges.xMin, y: geometry.lineRanges.xMin });
  const enlargedTop = geometry.mapPoint({ x: geometry.lineRanges.yMax, y: geometry.lineRanges.yMax });
  assert.ok(Math.abs(points[0].x - enlargedLeft.x) < 1e-3, "plot should reach the enlarged left limit");
  assert.ok(
    Math.abs(points.at(-1).y - enlargedTop.y) < 1e-3,
    "plot should reach the enlarged upper limit"
  );
});

test("pgfplots range resolver keeps native middle-axis limits for x-square with circle", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/2d-x-square-with-circle.tex", "utf8");
  let observed = null;
  expandPgfplotsAxes(source, [], {}, {}, (axisOptions, body, options) => {
    const addplots = parseAddplots(body, options, []);
    observed = computeAxisRanges(axisOptions, addplots);
    return "";
  });

  assert.deepEqual(observed, { xMin: -1.5, xMax: 1.5, yMin: 0, yMax: 2.475, zMin: 0, zMax: 1 });
});

test("pgfplots ticks use half-step labels for compact x-square middle axis", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/2d-x-square-with-circle.tex", "utf8");
  let observed = null;
  expandPgfplotsAxes(source, [], {}, {}, (axisOptions, body, options) => {
    const addplots = parseAddplots(body, options, []);
    const ranges = computeAxisRanges(axisOptions, addplots);
    const geometry = createAxisGeometry(axisOptions, ranges);
    const tickCommands = renderAxisTicks(axisOptions, addplots, ranges, geometry);
    observed = {
      xLabels: tickCommands
        .filter((command) => command.includes("axis tick label") && command.includes("anchor=north"))
        .map((command) => command.match(/\{([^{}]*)\};$/)?.[1])
        .filter(Boolean),
      yLabels: tickCommands
        .filter((command) => command.includes("axis tick label") && command.includes("anchor=east"))
        .map((command) => command.match(/\{([^{}]*)\};$/)?.[1])
        .filter(Boolean)
    };
    return "";
  });

  assert.deepEqual(observed, {
    xLabels: ["−1.5", "−1", "−0.5", "0.5", "1", "1.5"],
    yLabels: ["0.5", "1", "1.5", "2"]
  });
});

test("pgfplots x-square major grid follows native y tick density", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/2d-x-square-with-circle.tex", "utf8");
  let observed = null;
  expandPgfplotsAxes(source, [], {}, {}, (axisOptions, body, options) => {
    const addplots = parseAddplots(body, options, []);
    const ranges = computeAxisRanges(axisOptions, addplots);
    const geometry = createAxisGeometry(axisOptions, ranges);
    const gridCommands = renderAxisGrid(axisOptions, addplots, ranges, geometry);
    observed = gridCommands
      .filter((command) => command.includes("] (0,") && command.includes(`-- (${testNumber(geometry.width)},`))
      .map((command) => Number(command.match(/\] \(0,([^)]+)\) --/)?.[1]))
      .filter(Number.isFinite);
    return "";
  });

  assert.deepEqual(observed, [.5, 1, 1.5, 2].map(y => Number(testNumber(parseDimension("162pt") * (y + .225) / 2.7))));
});

test("datavisualization school-book axes preserve only the native y-origin label", () => {
  const axisOptions = {
    width: "2cm",
    height: "2cm",
    "axis lines": "center",
    "datavis school book y origin label": true,
    xtick: "{0,1,2}",
    ytick: "{0,1,2}",
    "axis tick label font": String.raw`\footnotesize`,
    "major tick length": "2pt"
  };
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 2 };
  const commands = renderAxisTicks(axisOptions, [], ranges, createAxisGeometry(axisOptions, ranges));
  const originLabels = commands.filter((command) => command.endsWith("{0};"));

  assert.equal(originLabels.length, 1, `expected only the y-origin label, got ${originLabels.join("\\n")}`);
  assert.match(originLabels[0], /anchor=north east/);
  assert.match(originLabels[0], /at \(0,0\)/);
  assert.equal(
    commands.some((command) => command.startsWith(String.raw`\draw[axis tick`) && /\(0,0\)/.test(command)),
    false,
    "native school-book y origin has a label but no short tick line"
  );
});

test("pgfplots x-square skips out-of-range automatic terminal major ticks", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/2d-x-square-with-circle.tex", "utf8");
  let observed = null;
  expandPgfplotsAxes(source, [], {}, {}, (axisOptions, body, options) => {
    const addplots = parseAddplots(body, options, []);
    const ranges = computeAxisRanges(axisOptions, addplots);
    const geometry = createAxisGeometry(axisOptions, ranges);
    const originX = testNumber(parseDimension("195pt") / 2);
    observed = renderAxisTicks(axisOptions, addplots, ranges, geometry)
      .filter((command) => command.includes("\\draw[axis tick") && command.includes(`(${originX},`))
      .map((command) => Number(command.match(/\] \([^,]+,([^)]+)\)/)?.[1]))
      .filter(Number.isFinite);
    return "";
  });

  const tickY = y => Number(testNumber(parseDimension("162pt") * (y + .225) / 2.7));
  assert.ok(observed.includes(tickY(2)), `expected highest native y tick, got ${observed.join(", ")}`);
  assert.ok(!observed.includes(tickY(2.5)), `expected out-of-range terminal y tick to be skipped, got ${observed.join(", ")}`);
});

test("pgfplots automatic minor ticks are not emitted more than once", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/2d-x-square-with-circle.tex", "utf8");
  let minorTicks = [];
  expandPgfplotsAxes(source, [], {}, {}, (axisOptions, body, options) => {
    const addplots = parseAddplots(body, options, []);
    const ranges = computeAxisRanges(axisOptions, addplots);
    const geometry = createAxisGeometry(axisOptions, ranges);
    minorTicks = renderAxisTicks(axisOptions, addplots, ranges, geometry).filter((command) => command.includes("axis minor tick"));
    return "";
  });

  assert.equal(new Set(minorTicks).size, minorTicks.length, "automatic minor ticks should be unique");
});

test("pgfplots geometry separates tick/data ranges from enlarged middle-axis transform range", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/2d-x-square-with-circle.tex", "utf8");
  let observed = null;
  expandPgfplotsAxes(source, [], {}, {}, (axisOptions, body, options) => {
    const addplots = parseAddplots(body, options, []);
    const ranges = computeAxisRanges(axisOptions, addplots);
    const geometry = createAxisGeometry(axisOptions, ranges);
    observed = {
      ranges,
      transformRanges: geometry.transformRanges,
      xMinPoint: geometry.mapPoint({ x: ranges.xMin, y: 0 }),
      xMaxPoint: geometry.mapPoint({ x: ranges.xMax, y: 0 })
    };
    return "";
  });

  assert.deepEqual(observed.ranges, { xMin: -1.5, xMax: 1.5, yMin: 0, yMax: 2.475, zMin: 0, zMax: 1 });
  assert.deepEqual(observed.transformRanges, { xMin: -1.8, xMax: 1.8, yMin: -0.225, yMax: 2.475, zMin: 0, zMax: 1 });
  assert.ok(observed.xMinPoint.x > 0.57 && observed.xMinPoint.x < 0.58, `expected left tick inset, got ${observed.xMinPoint.x}`);
  assert.ok(observed.xMaxPoint.x > 6.28 && observed.xMaxPoint.x < 6.29, `expected right tick inset, got ${observed.xMaxPoint.x}`);
});

test("pgfplots x-square with circle preserves native canvas and enlarged minor ticks", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/2d-x-square-with-circle.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  // Local tikztosvg is 198.653bp x 170.529bp including 2 TeX pt on each
  // side. margin:0 removes that border; no fitted browser gutter is needed.
  assert.ok(Math.abs(size.width - (198.653 - 4 * 72 / 72.27)) < 0.06);
  assert.ok(Math.abs(size.height - (170.529 - 4 * 72 / 72.27)) < 0.06);
  assert.equal(result.ir.items.filter(item => item.subtype === "axis-minor-tick").length, 25);
  assert.doesNotMatch(result.svg, /<text[^>]*>\s*<\/text>/, "axis bounds must not depend on empty tick labels");
});

test("pgfplots x-square middle axis remains inside the emitted canvas", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/2d-x-square-with-circle.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const xAxisY = horizontalBlackAxisYDocumentPt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  const size = svgDocumentSizePt(result.svg);
  assert.ok(xAxisY > size.height * 0.85 && xAxisY < size.height * 0.92, `expected lower middle axis inside ${size.height}pt canvas, got ${xAxisY}pt`);
});

test("pgfplots surface lowering owns coordinate meshes and sampled surface patches", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 2 };
  const geometry = { mapPoint3d: ({ x, y }) => ({ x, y }) };

  assert.deepEqual(
    renderAxisSurfaceCoordinatePlot(
      {
        type: "coordinates",
        options: { surf: true, fill: "blue", opacity: 0.75 },
        points: [
          { x: 0, y: 0, z: 0 },
          { x: 1, y: 0, z: 1 },
          { x: 0, y: 1, z: 1 },
          { x: 1, y: 1, z: 2 }
        ]
      },
      {},
      ranges,
      geometry,
      0
    ),
    [
      String.raw`\path[axis surface fill, draw=none, fill=blue, opacity=0.75] (0,0) -- (1,0) -- (1,1) -- (0,1) -- cycle;`,
      String.raw`\draw[axis surface mesh, draw=rgb(0,0,204), fill=none, opacity=0.75, line width=0.4pt] (0,0) -- (1,0) -- (1,1) -- (0,1) -- cycle;`
    ]
  );

  const rowedPoints = parsePgfplotsCoordinateList(String.raw`(0,0,0) (0,1,1) (0,2,2)

(1,0,3) (1,1,4) (1,2,5)`);
  const rowedCommands = renderAxisSurfaceCoordinatePlot(
    {
      type: "coordinates",
      options: { surf: true, fill: "blue" },
      points: rowedPoints,
      coordinateRows: rowedPoints.rows
    },
    {},
    { xMin: 0, xMax: 1, yMin: 0, yMax: 2, zMin: 0, zMax: 5 },
    geometry,
    0
  );
  assert.match(
    rowedCommands[0],
    /\(0,0\) -- \(0,1\) -- \(1,1\) -- \(1,0\) -- cycle/,
    "surface coordinates should honor blank-line scanlines before unique-x/y shape inference"
  );

  const raggedPoints = parsePgfplotsCoordinateList(String.raw`(0,0,0) (0,1,1) (0,2,0)

(1,0,0) (1,1,2) (1,2,0) (2,0,0)`);
  const raggedCommands = renderAxisSurfaceCoordinatePlot(
    {
      type: "coordinates",
      options: { surf: true, fill: "blue", "z buffer": "none" },
      points: raggedPoints,
      coordinateRows: raggedPoints.rows
    },
    {},
    { xMin: 0, xMax: 2, yMin: 0, yMax: 2, zMin: 0, zMax: 2 },
    geometry,
    0
  );
  assert.ok(raggedCommands.length >= 2, "ragged coordinate scanlines should still produce surface patches");
  assert.match(
    raggedCommands[0],
    /\(0,0\) -- \(0,1\) -- \(1,1\) -- \(1,0\) -- cycle/,
    "ragged surface should connect adjacent row segments instead of falling back to flat point-pair strips"
  );

  const steppedCellPoints = parsePgfplotsCoordinateList(String.raw`(0,0,0) (0,0,2) (0,1,2) (0,1,0) (1,0,0)`);
  const steppedCellCommands = renderAxisSurfaceCoordinatePlot(
    {
      type: "coordinates",
      options: { surf: true, fill: "blue", "z buffer": "none" },
      points: steppedCellPoints,
      coordinateRows: steppedCellPoints.rows
    },
    {},
    { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 2 },
    { mapPoint3d: ({ x, y, z = 0 }) => ({ x, y: y - z }) },
    0
  );
  assert.ok(
    steppedCellCommands.some((command) => /\(0,-2\) -- \(1,-2\) -- \(1,-1\) -- \(0,-1\) -- cycle/.test(command)),
    `stepped surface rows should lower repeated-height intervals to cuboid top faces, got ${steppedCellCommands.join("\n")}`
  );

  const adjacentSteppedPoints = parsePgfplotsCoordinateList(
    String.raw`(0,0,0) (0,0,2) (0,1,2) (0,1,2) (0,2,2) (0,2,0) (1,0,0)`
  );
  const adjacentCommands = renderAxisSurfaceCoordinatePlot(
    {
      type: "coordinates",
      options: { surf: true, fill: "blue", "z buffer": "none" },
      points: adjacentSteppedPoints,
      coordinateRows: adjacentSteppedPoints.rows
    },
    {},
    { xMin: 0, xMax: 1, yMin: 0, yMax: 2, zMin: 0, zMax: 2 },
    { mapPoint3d: ({ x, y, z = 0 }) => ({ x, y: y - z }) },
    0
  );
  assert.ok(
    adjacentCommands.every((command) => !/\(0,1\) -- \(1,1\) -- \(1,-1\) -- \(0,-1\) -- cycle/.test(command)),
    `adjacent equal-height stepped cells should not emit the shared internal vertical face, got ${adjacentCommands.join("\n")}`
  );

  assert.deepEqual(
    renderAxisSurfaceCoordinatePlot(
      {
        type: "coordinates",
        options: { surf: true },
        points: [
          { x: 0, y: 0, z: 1 },
          { x: 1, y: 0, z: 1 },
          { x: 0, y: 1, z: 1 },
          { x: 1, y: 1, z: 1 }
        ]
      },
      {
        "colormap name": "whitered",
        "pgfplots colormaps": {
          whitered: [
            { position: 0, color: "white" },
            { position: 1, color: "orange!75!red" }
          ]
        }
      },
      { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 },
      geometry,
      0
    ),
    [
      String.raw`\path[axis surface fill, draw=none, fill=rgb(255 95.625 0), opacity=1] (0,0) -- (1,0) -- (1,1) -- (0,1) -- cycle;`,
      String.raw`\draw[axis surface mesh, draw=rgb(204,77,0), fill=none, opacity=1, line width=0.4pt] (0,0) -- (1,0) -- (1,1) -- (0,1) -- cycle;`
    ]
  );

  assert.deepEqual(
    renderAxisSurfacePlot(
      { type: "function", is3d: true, options: { surf: true, domain: "0:1", "y domain": "0:1", samples: 2, fill: "red" }, expression: "x+y" },
      {},
      ranges,
      geometry,
      {},
      0
    ),
    [
      String.raw`\path[axis surface fill, draw=none, fill=red, opacity=1] (0,0) -- (1,0) -- (1,1) -- (0,1) -- cycle;`,
      String.raw`\draw[axis surface mesh, draw=rgb(204,0,0), fill=none, opacity=1, line width=0.4pt] (0,0) -- (1,0) -- (1,1) -- (0,1) -- cycle;`
    ]
  );
});

test("pgfplots mesh lowers 3D function grids to unfilled cycle-colored wireframes", () => {
  const axisOptions = {
    domain: "0:1",
    "y domain": "0:1",
    samples: "2",
    mesh: true
  };
  const plot = {
    type: "function",
    is3d: true,
    options: {},
    expression: "y"
  };
  const ranges = computeAxisRanges(axisOptions, [plot]);
  const geometry = { mapPoint3d: ({ x, y }) => ({ x, y }) };
  const commands = renderAxisSurfacePlot(plot, axisOptions, ranges, geometry, {}, 0);

  assert.deepEqual(commands, [
    String.raw`\draw[axis surface mesh, draw=blue, fill=none, opacity=1, line width=0.4pt] (0,0) -- (1,0) -- (1,1) -- (0,1) -- cycle;`
  ]);
  assert.ok(commands.every((command) => !command.includes("axis surface fill")));

  const explicitColorCommands = renderAxisSurfacePlot(
    { ...plot, options: { draw: "red", "very thick": true } },
    axisOptions,
    ranges,
    geometry,
    {},
    0
  );
  assert.match(explicitColorCommands[0], /draw=red, fill=none/);
  assert.match(explicitColorCommands[0], /line width=1\.2pt/);

  const meshInterpCommands = renderAxisSurfacePlot(
    { ...plot, options: { mesh: true, shader: "interp" } },
    { ...axisOptions, mesh: undefined },
    ranges,
    geometry,
    {},
    0
  );
  assert.match(meshInterpCommands[0], /line width=0\.4pt/);
  assert.ok(meshInterpCommands.every((command) => !command.includes("axis surface fill")));

  const styledMeshCommands = renderAxisSurfacePlot(
    { ...plot, options: { mesh: true, dashed: true, "line cap": "round", "line join": "round" } },
    { ...axisOptions, mesh: undefined },
    ranges,
    geometry,
    {},
    0
  );
  assert.match(styledMeshCommands[0], /line width=0\.4pt, dashed, line cap=round, line join=round/);
});

test("pgfplots faceted surface patch paint order alternates fill and mesh for each ordered patch", () => {
  const commands = renderAxisSurfacePlot(
    {
      type: "function",
      is3d: true,
      options: { surf: true, fill: "red", domain: "0:2", "y domain": "0:1", samples: 3, "samples y": 2, "z buffer": "none" },
      expression: "x+y"
    },
    {},
    { xMin: 0, xMax: 2, yMin: 0, yMax: 1, zMin: 0, zMax: 3 },
    { mapPoint3d: ({ x, y }) => ({ x, y }) },
    {},
    0
  );

  assert.deepEqual(
    commands.map((command) => (command.startsWith(String.raw`\path[axis surface fill`) ? "fill" : "mesh")),
    ["fill", "mesh", "fill", "mesh"]
  );
  assert.equal(commands[0].slice(commands[0].indexOf("] ") + 2), commands[1].slice(commands[1].indexOf("] ") + 2));
  assert.equal(commands[2].slice(commands[2].indexOf("] ") + 2), commands[3].slice(commands[3].indexOf("] ") + 2));
});

test("pgfplots faceted surface patch paint order preserves default and sorted first patches", () => {
  const axisOptions = {
    "pgfplots 3d surface": true,
    view: "{10}{65}",
    samples: "3",
    domain: "-1:1",
    "y domain": "-1:1"
  };
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1, zMin: -1, zMax: 1 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const defaultCommands = renderAxisSurfacePlot(
    { type: "function", is3d: true, options: { surf: true }, expression: "x*y" },
    axisOptions,
    ranges,
    geometry,
    {},
    0
  );
  const sortedCommands = renderAxisSurfacePlot(
    { type: "function", is3d: true, options: { surf: true, "z buffer": "sort" }, expression: "x*y" },
    axisOptions,
    ranges,
    geometry,
    {},
    0
  );

  assert.ok(defaultCommands[0].includes(projectedPatch(geometry, [[-1,0,0], [0,0,0], [0,1,0], [-1,1,-1]])));
  assert.ok(sortedCommands[0].includes(projectedPatch(geometry, [[-1,-1,1], [0,-1,0], [0,0,0], [-1,0,0]])));
  assert.deepEqual(
    defaultCommands.slice(0, 2).map((command) => (command.startsWith(String.raw`\path[axis surface fill`) ? "fill" : "mesh")),
    ["fill", "mesh"]
  );
  assert.deepEqual(
    sortedCommands.slice(0, 2).map((command) => (command.startsWith(String.raw`\path[axis surface fill`) ? "fill" : "mesh")),
    ["fill", "mesh"]
  );
});

test("pgfplots faceted surface patch paint order omits mesh commands for interpolated patches", () => {
  const commands = renderAxisSurfacePlot(
    {
      type: "function",
      is3d: true,
      options: { surf: true, shader: "interp", fill: "red", domain: "0:2", "y domain": "0:1", samples: 3, "samples y": 2 },
      expression: "x+y"
    },
    {},
    { xMin: 0, xMax: 2, yMin: 0, yMax: 1, zMin: 0, zMax: 3 },
    { mapPoint3d: ({ x, y }) => ({ x, y }) },
    {},
    0
  );

  assert.deepEqual(commands.map((command) => command.startsWith(String.raw`\path[axis surface fill`)), [true, true]);
  assert.ok(commands.every((command) => !command.includes("axis surface mesh")));
});

test("pgfplots surface patch paint order pairs stepped coordinate cuboid faces", () => {
  const points = parsePgfplotsCoordinateList(String.raw`(0,0,0) (0,0,2) (0,1,2) (0,1,0) (1,0,0)`);
  const commands = renderAxisSurfaceCoordinatePlot(
    {
      type: "coordinates",
      options: { surf: true, fill: "blue", "z buffer": "none" },
      points,
      coordinateRows: points.rows
    },
    {},
    { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 2 },
    { mapPoint3d: ({ x, y, z = 0 }) => ({ x, y: y - z }) },
    0
  );

  assert.ok(commands.length >= 6, `expected cuboid top and side faces, got ${commands.join("\\n")}`);
  for (let index = 0; index < commands.length; index += 2) {
    assert.ok(commands[index].startsWith(String.raw`\path[axis surface fill`));
    assert.ok(commands[index + 1].startsWith(String.raw`\draw[axis surface mesh`));
    assert.equal(commands[index].slice(commands[index].indexOf("] ") + 2), commands[index + 1].slice(commands[index + 1].indexOf("] ") + 2));
  }
});

test("pgfplots stepped Manhattan cuboids paint distant light faces before foreground peaks", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/3d-manhattan-bar-plot.tex", "utf8");
  const body = parseTikz(source).ast.pictures[0].body;
  const fills = body.split("\n").filter((line) => line.includes("axis surface fill"));

  assert.ok(fills.length >= 20);
  // Native CUBOID wb probe: z=1 in [0,6] maps to (.83217,.83217,1).
  assert.match(fills[0], /fill=rgb\(212\.20335 212\.20335 255\)/);
  assert.ok(fills.findIndex((line) => /fill=(?:blue|rgb\(0 0 255\))[,\]]/.test(line)) > 0, "the tallest foreground top should be painted after distant light faces");
});

test("pgfplots shader interp surfaces suppress mesh strokes", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 2 };
  const geometry = { mapPoint3d: ({ x, y }) => ({ x, y }) };

  assert.deepEqual(
    renderAxisSurfacePlot(
      {
        type: "function",
        is3d: true,
        options: { surf: true, shader: "interp", domain: "0:1", "y domain": "0:1", samples: 2, fill: "red" },
        expression: "x+y"
      },
      {},
      ranges,
      geometry,
      {},
      0
    ),
    [String.raw`\path[axis surface fill, draw=none, fill=red, opacity=1] (0,0) -- (1,0) -- (1,1) -- (0,1) -- cycle;`]
  );
});

test("pgfplots surf colormap uses actual point meta range instead of rounded colorbar tick range", () => {
  const ranges = {
    xMin: 0,
    xMax: 1,
    yMin: 0,
    yMax: 1,
    zMin: 0.015479949354,
    zMax: 0.01744910212
  };
  const geometry = { mapPoint3d: ({ x, y }) => ({ x, y }) };
  const commands = renderAxisSurfacePlot(
    {
      type: "function",
      is3d: true,
      options: { surf: true, domain: "0:1", "y domain": "0:1", samples: 2 },
      expression: "0.016830743029434353"
    },
    {
      "colormap name": "whitered",
      "pgfplots colormaps": {
        whitered: [
          { position: 0, color: "white" },
          { position: 1, color: "orange!75!red" }
        ]
      }
    },
    ranges,
    geometry,
    {},
    0
  );

  const rgb = commands[0].match(/fill=rgb\(([^)]+)\)/)[1].split(" ").map(Number);
  // Native NARROW wr probe uses these exact data bounds, not rounded ticks.
  [1, .56822, .30917].map(value => value * 255).forEach((expected, i) =>
    assert.ok(Math.abs(rgb[i] - expected) < 1e-6));
});

test("pgfplots surface point meta colors sampled surfaces independently from z values", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const geometry = { mapPoint3d: ({ x, y }) => ({ x, y }) };
  const commands = renderAxisSurfacePlot(
    {
      type: "function",
      is3d: true,
      options: {
        surf: true,
        domain: "0:1",
        "y domain": "0:1",
        samples: 3,
        "point meta": "x",
        colormap: "{blackwhite}{color(0cm)=(black); color(1cm)=(white)}"
      },
      expression: "1"
    },
    {},
    ranges,
    geometry,
    {},
    0
  );
  const fillColors = commands
    .filter((command) => command.startsWith(String.raw`\path[axis surface fill`))
    .map((command) => command.match(/fill=(.*?), opacity=/)?.[1])
    .filter(Boolean);

  // Native UNIT bw probes at 1/4 and 3/4; the z values remain constant.
  assert.ok(fillColors.includes("rgb(64.20135 64.20135 64.20135)"), `expected point meta to drive black-white colormap, got ${fillColors.join(", ")}`);
  assert.ok(fillColors.includes("rgb(192.60405 192.60405 192.60405)"), `expected point meta to drive black-white colormap, got ${fillColors.join(", ")}`);
});

test("pgfplots top-view shader interp surfaces lower to one raster image primitive", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 2 };
  const geometry = { mapPoint3d: ({ x, y }) => ({ x, y }) };

  const commands = renderAxisSurfacePlot(
    {
      type: "function",
      is3d: true,
      options: { surf: true, shader: "interp", domain: "0:1", "y domain": "0:1", samples: 2, fill: "red" },
      expression: "x+y"
    },
    { view: "{0}{90}" },
    ranges,
    geometry,
    {},
    0
  );

  assert.equal(commands.length, 1);
  assert.match(commands[0], /^\\path\[axis surface raster image=[A-Za-z0-9_-]+, draw=none\] \(0,0\) rectangle \(1,1\);$/);
  assert.doesNotMatch(commands[0], /axis surface image cell/);
});

test("pgfplots top-view shader interp raster is supersampled instead of crisp cell-sized blocks", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 2 };
  const geometry = { mapPoint3d: ({ x, y }) => ({ x, y }) };

  const commands = renderAxisSurfacePlot(
    {
      type: "function",
      is3d: true,
      options: { surf: true, shader: "interp", domain: "0:1", "y domain": "0:1", samples: 2 },
      expression: "x+y"
    },
    { view: "{0}{90}" },
    ranges,
    geometry,
    { pgfplotsSurfaceRasterScale: 4 },
    0
  );
  const raster = decodeAxisSurfaceRasterCommand(commands[0]);

  assert.equal(raster.payload.imageRendering, "auto");
  assert.equal(raster.png.width, 8);
  assert.equal(raster.png.height, 8);
  assert.ok(raster.payload.href.startsWith("data:image/png;base64,"));
});

test("pgfplots top-view shader interp defaults to native-like dense raster sampling", () => {
  const ranges = { xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: -1, zMax: 1 };
  const geometry = { mapPoint3d: ({ x, y }) => ({ x, y }) };

  const commands = renderAxisSurfacePlot(
    {
      type: "function",
      is3d: true,
      options: { surf: true, shader: "interp", domain: "-2:2", "y domain": "-2:2", samples: 50 },
      expression: "x/exp(x^2+y^2)"
    },
    { view: "{0}{90}" },
    ranges,
    geometry,
    {},
    0
  );
  const raster = decodeAxisSurfaceRasterCommand(commands[0]);

  assert.equal(raster.png.width, 300);
  assert.equal(raster.png.height, 300);
});

test("pgfplots top-view shader interp raster interpolates vertex colors instead of interpolated z values", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 2 };
  const geometry = { mapPoint3d: ({ x, y }) => ({ x, y }) };

  const commands = renderAxisSurfacePlot(
    {
      type: "function",
      is3d: true,
      options: { surf: true, shader: "interp", domain: "0:1", "y domain": "0:1", samples: 2, "colormap name": "blackredwhite" },
      expression: "x+y"
    },
    {
      view: "{0}{90}",
      "pgfplots colormaps": {
        blackredwhite: [
          { position: 0, color: "black" },
          { position: 0.5, color: "red" },
          { position: 1, color: "white" }
        ]
      }
    },
    ranges,
    geometry,
    { pgfplotsSurfaceRasterScale: 2 },
    0
  );
  const raster = decodeAxisSurfaceRasterCommand(commands[0]);

  assert.deepEqual(pngPixel(raster.png, 1, 1), [198, 57, 57, 255]);
  assert.notDeepEqual(pngPixel(raster.png, 1, 1), [255, 0, 0, 255]);
});

test("pgfplots surface z ordering follows the 3D view direction", () => {
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const geometry = { mapPoint3d: ({ x, y }) => ({ x, y }) };
  const commands = renderAxisSurfaceCoordinatePlot(
    {
      type: "coordinates",
      options: { surf: true, "mesh/rows": "2", fill: "orange" },
      points: [
        { x: 0, y: 0, z: 0 },
        { x: 1, y: 0, z: 0 },
        { x: 2, y: 0, z: 0 },
        { x: 0, y: 1, z: 0 },
        { x: 1, y: 1, z: 0 },
        { x: 2, y: 1, z: 0 }
      ]
    },
    { view: "{90}{30}" },
    ranges,
    geometry,
    0
  );

  const fillCommands = commands.filter((command) => command.includes("axis surface fill"));
  const meshCommands = commands.filter((command) => command.includes("axis surface mesh"));

  assert.equal(commands.length, 4);
  assert.equal(fillCommands.length, 2);
  assert.equal(meshCommands.length, 2);
  assert.ok(commands[0].includes("axis surface fill"));
  assert.ok(commands[1].includes("axis surface mesh"));
  assert.ok(commands[2].includes("axis surface fill"));
  assert.ok(commands[3].includes("axis surface mesh"));
  assert.ok(
    fillCommands[0].includes("(1,0) -- (2,0) -- (2,1) -- (1,1) -- cycle"),
    `expected the positive-x patch to be filled first for view={90}{30}, got ${fillCommands[0]}`
  );
});

test("pgfplotsset colormap declarations feed surface colors", () => {
  const svg = tikzToSvg(String.raw`
\pgfplotsset{
  colormap={bluegreenred}{
    color(0cm)=(blue);
    color(0.5cm)=(green);
    color(1cm)=(red)
  }
}
\begin{tikzpicture}
  \begin{axis}[domain=-1:1, y domain=0:1, xmin=-1, xmax=1, ymin=0, ymax=1]
    \addplot3[surf, shader=interp, samples=2, colormap name=bluegreenred] {x};
  \end{axis}
\end{tikzpicture}`).svg;

  // Native UNIT bgr .5 is (0,.99945,.00055), not an exact green knot.
  assert.match(svg, /fill="rgb\(0 254\.85975 0\.14025\)"/);
  assert.doesNotMatch(svg, /fill="rgb\(163,\s*169,\s*158\)"/);
});

test("pgfplots surface draw color does not replace mapped faces or faceted mesh colors", () => {
  const axisOptions = {
    domain: "-2:2",
    "y domain": "-2:2",
    samples: "4",
    "colormap name": "whitered",
    "pgfplots colormaps": {
      whitered: [
        { position: 0, color: "white" },
        { position: 1, color: "orange!75!red" }
      ]
    }
  };
  const plot = {
    type: "function",
    is3d: true,
    options: { surf: true, draw: "black" },
    expression: "x^2-y^2"
  };
  const ranges = computeAxisRanges(axisOptions, [plot]);
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisSurfacePlot(plot, axisOptions, ranges, geometry, {}, 0);
  const fillColors = new Set(
    commands
      .filter((command) => command.startsWith(String.raw`\path[axis surface fill`))
      .map((command) => command.match(/fill=(.*?), opacity=/)?.[1])
      .filter(Boolean)
  );
  const meshCommands = commands.filter((command) => command.startsWith(String.raw`\draw[axis surface mesh`));
  const meshColors = new Set(
    meshCommands
      .map((command) => command.match(/draw=(.*?), fill=none/)?.[1])
      .filter(Boolean)
  );

  assert.ok(fillColors.size > 1, `expected mapped face colors, got ${[...fillColors].join(", ")}`);
  assert.ok(!fillColors.has("black"), "draw=black must not replace surface face colors");
  assert.ok(meshCommands.length > 0, "expected a faceted mesh layer");
  assert.ok(meshColors.size > 1, `expected mapped faceted colors, got ${[...meshColors].join(", ")}`);
  assert.ok(!meshColors.has("black"), "draw=black must not replace the default mapped faceted color");
});

test("pgfplots shallow surface colormap preserves fractional color variation", () => {
  const axisOptions = {
    domain: "-5:5",
    "y domain": "-5:5",
    samples: "50",
    enlargelimits: "false",
    view: "{65}{65}",
    width: "15cm",
    "pgfplots 3d surface": true,
    "colormap name": "whitered",
    "pgfplots colormaps": {
      whitered: [
        { position: 0, color: "white" },
        { position: 1, color: "orange!75!red" }
      ]
    }
  };
  const plot = {
    type: "function",
    is3d: true,
    options: { surf: true },
    expression: "(x^2+y^2)*sin(1/(x^2+y^2))"
  };
  const ranges = computeAxisRanges(axisOptions, [plot]);
  const geometry = createAxisGeometry(axisOptions, ranges);
  const fillColors = new Set(
    renderAxisSurfacePlot(plot, axisOptions, ranges, geometry, {}, 0)
      .filter((command) => command.startsWith(String.raw`\path[axis surface fill`))
      .map((command) => command.match(/fill=(.*?), opacity=/)?.[1])
      .filter(Boolean)
  );
  const overSaturatedFaces = renderAxisSurfacePlot(plot, axisOptions, ranges, geometry, {}, 0)
    .filter((command) => command.startsWith(String.raw`\path[axis surface fill`))
    .map((command) => command.match(/fill=(.*?), opacity=/)?.[1])
    .filter((color) => /^rgb\(255\s+96\./.test(String(color))).length;

  assert.ok(fillColors.size > 100, `expected native-like fractional surface color variation, got ${fillColors.size} colors`);
  assert.ok(
    overSaturatedFaces / (50 - 1) ** 2 < 0.1,
    `expected point meta range to avoid clipping most faces to the max color stop, got ${overSaturatedFaces}`
  );
});

test("pgfplots axis inline colormap option feeds surface colors", () => {
  const svg = tikzToSvg(String.raw`
\begin{tikzpicture}
  \begin{axis}[
    xmin=0,xmax=1,ymin=0,ymax=1,zmin=0,zmax=6,
    view={120}{35},
    point meta min=0,point meta max=6,
    colormap={pos}{color(0cm)=(white); color(6cm)=(blue)}
  ]
    \addplot3[surf,mesh/cols=2,mark=none] coordinates {(0,0,6) (1,0,6) (0,1,6) (1,1,6)};
  \end{axis}
\end{tikzpicture}`).svg;

  assert.match(svg, /fill="blue"|fill="rgb\(0(?:,\s*|\s+)0(?:,\s*|\s+)255\)"/);
  assert.doesNotMatch(svg, /fill="rgb\(240,\s*45,\s*20\)"/);
});

test("pgfplots top-view shader surfaces normalize colormap per plot when point meta rel=per plot", () => {
  const commands = renderAxisSurfacePlot(
    {
      type: "function",
      is3d: true,
      options: {
        surf: true,
        shader: "interp",
        samples: 2,
        domain: "0:1",
        "y domain": "0:1",
        "colormap name": "blackwhite"
      },
      expression: "x",
      nodes: []
    },
    {
      view: "{0}{90}",
      "point meta rel": "per plot",
      "pgfplots colormaps": {
        blackwhite: [
          { position: 0, color: "black" },
          { position: 1, color: "white" }
        ]
      }
    },
    { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 10 },
    { mapPoint3d: ({ x, y }) => ({ x, y }) },
    {},
    0
  );
  const { png } = decodeAxisSurfaceRasterCommand(commands[0]);

  assert.deepEqual(pngPixel(png, png.width - 1, 0), [255, 255, 255, 255]);
  assert.notDeepEqual(pngPixel(png, png.width - 1, 0), [26, 26, 26, 255]);
});

test("pgfplots top-view shader surface keeps quiver as anti-aliased vector arrows", () => {
  const result = tikzToSvg(String.raw`
\pgfplotsset{
  colormap={blackwhite}{
    color(0cm)=(black);
    color(1cm)=(white)
  }
}
\begin{tikzpicture}
\begin{axis}[domain=-1:1, y domain=-1:1, xmin=-1, xmax=1, ymin=-1, ymax=1, view={0}{90}, axis equal image, point meta rel=per plot]
  \addplot3[surf, samples=8, shader=interp, colormap name=blackwhite] {x};
  \addplot3[blue,
    point meta={abs(x)},
    quiver={
      u={1},
      v={0},
      scale arrows=0.25,
      every arrow/.append style={-{Latex[scale length={max(0.01,\pgfplotspointmetatransformed/1000)}]}}
    },
    samples=5] {x};
\end{axis}
\end{tikzpicture}`, { mathRenderer: "svg-text" });
  const png = decodeFirstRasterImageFromSvg(result.svg);

  assert.deepEqual(result.diagnostics, []);
  assert.equal((result.svg.match(/<image\b/g) || []).length, 1);
  assert.equal(countBlueRasterPixels(png), 0, "surface raster should not bake in jagged quiver arrows");
  assert.equal((result.svg.match(/<path class="tikz-arrow-tip/g) || []).length, 25, "expected quiver arrows to stay as SVG arrow tips");
});

test("pgfplots quiver addplot3 lowers vector samples to arrow paths", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const geometry = { mapPoint: (point) => point, mapPoint3d: ({ x, y }) => ({ x, y }) };

  const commands = renderAddplot(
    {
      type: "function",
      is3d: true,
      options: {
        blue: true,
        domain: "0:1",
        "y domain": "0:0",
        samples: 2,
        quiver: "u={1}, v={0}, scale arrows=0.3"
      },
      expression: "0",
      nodes: []
    },
    {},
    ranges,
    geometry,
    {},
    0
  );

  assert.deepEqual(commands, [
    String.raw`\draw[axis quiver, blue] (0,0) -- (0.3,0);`,
    String.raw`\draw[axis quiver, blue] (1,0) -- (1.3,0);`
  ]);

  const latexTipCommands = renderAddplot(
    {
      type: "function",
      is3d: true,
      options: {
        blue: true,
        domain: "0:0",
        "y domain": "0:0",
        samples: 2,
        quiver: String.raw`u={1}, v={0}, scale arrows=0.3, every arrow/.append style={-{Latex[scale length={max(0.01,\pgfplotspointmetatransformed/1000)}]}}`
      },
      expression: "0",
      nodes: []
    },
    {},
    ranges,
    geometry,
    {},
    0
  );

  // Native default metadata is 1000. Preserve the arrow expression so the
  // shared arrows.meta implementation derives dimensions from line width.
  assert.deepEqual(latexTipCommands, [String.raw`\draw[axis quiver, blue, -{Latex[scale length={max(0.01,1000/1000)}]}] (0,0) -- (0.3,0);`]);
  const resolved = tikzToSvg(`\\begin{tikzpicture}${latexTipCommands.join("\n")}\\end{tikzpicture}`);
  const tip = resolved.ir.items.find(item => item.type === "path").style.markerEnd;
  assert.equal(tip.kind, "latex");
  assert.equal(tip.lengthScale ?? 1, 1);
  assert.ok(!tip.customLength && !tip.customWidth);
});

test("pgfplots quiver Latex scale length follows point meta transformation", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 2 };
  const geometry = { mapPoint: (point) => point, mapPoint3d: ({ x, y }) => ({ x, y }) };

  const commands = renderAddplot(
    {
      type: "function",
      is3d: true,
      options: {
        blue: true,
        domain: "0:1",
        "y domain": "0:0",
        samples: 2,
        "point meta": "x",
        quiver: String.raw`u={x}, v={0}, scale arrows=0.3, every arrow/.append style={-{Latex[scale length={max(0.01,\pgfplotspointmetatransformed/1000)}]}}`
      },
      expression: "0",
      nodes: []
    },
    { "point meta rel": "per plot" },
    ranges,
    geometry,
    {},
    0
  );

  assert.deepEqual(commands, [
    String.raw`\draw[axis quiver, blue, -{Latex[scale length={max(0.01,0/1000)}]}] (0,0) -- (0,0);`,
    String.raw`\draw[axis quiver, blue, -{Latex[scale length={max(0.01,1000/1000)}]}] (1,0) -- (1.3,0);`
  ]);
});

test("pgfplots addplot lowering owns coordinate, function, and parametric plot primitives", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const geometry = { mapPoint: (point) => ({ x: point.x, y: point.y }), mapPoint3d: (point) => point };

  assert.deepEqual(
    renderAddplot(
      {
        type: "coordinates",
        options: { blue: true, "name path": "curve" },
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 1 }
        ],
        nodes: []
      },
      {},
      ranges,
      geometry,
      {},
      0
    ),
    [String.raw`\draw[axis plot, blue, name path=curve] (0,0) -- (1,1);`]
  );

  assert.deepEqual(
    renderAddplot(
      { type: "function", options: { domain: "0:1", samples: 2 }, expression: "x^2", nodes: [] },
      {},
      ranges,
      geometry,
      {},
      0
    ),
    [String.raw`\draw[axis plot, blue] (0,0) -- (1,1);`]
  );

  assert.deepEqual(
    renderAddplot(
      { type: "parametric", options: { domain: "0:1", samples: 2, red: true }, xExpression: "x", yExpression: "x", nodes: [] },
      {},
      ranges,
      geometry,
      {},
      0
    ),
    [String.raw`\draw[axis plot, red] (0,0) -- (1,1);`]
  );
});

test("pgfplots 3d axis lowering owns frame, ticks, and labels", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const geometry = {
    mapPoint3d: ({ x, y, z }) => ({ x: x + y * 0.1, y: z + y * 0.2 })
  };

  const background = renderAxis3DBox({}, ranges, geometry);
  assert.equal(background.length, 9);
  assert.ok(background.includes(String.raw`\draw[axis line, black, line width=0.4pt] (0,0) -- (1,0);`));
  assert.ok(background.includes(String.raw`\draw[axis line, black, line width=0.4pt] (0.1,0.2) -- (1.1,0.2);`));
  assert.ok(background.includes(String.raw`\draw[axis line, black, line width=0.4pt] (1.1,0.2) -- (1.1,1.2);`));
  assert.deepEqual(renderAxis3DBoxForeground({}, ranges, geometry), []);
  assert.deepEqual(renderAxis3DBoxForeground({ "3d box": "complete" }, ranges, geometry), [
    String.raw`\draw[axis line, black, line width=0.4pt] (0,1) -- (1,1);`,
    String.raw`\draw[axis line, black, line width=0.4pt] (1,1) -- (1.1,1.2);`,
    String.raw`\draw[axis line, black, line width=0.4pt] (1,0) -- (1,1);`
  ]);

  const tickCommands = renderAxis3DTicks({ xtick: "{0,1}", ytick: "{0,1}", ztick: "{0,1}" }, ranges, geometry);
  assert.ok(tickCommands.includes(String.raw`\draw[axis tick, gray, line width=0.2pt] (0,0) -- (0,0.15);`));
  assert.ok(tickCommands.some((command) => command.includes("axis tick label") && command.endsWith("{1};")));

  const labels = renderAxisLabels3D({ xlabel: "$x$", ylabel: "$y$", zlabel: "$z$", title: "Surface" }, ranges, geometry);
  assert.equal(labels.length, 4);
  for (const [index, text] of ["$x$", "$y$", "$z$"].entries()) {
    assert.ok(labels[index].endsWith(`{${text}};`));
    assert.match(labels[index], /tikzkit tex node anchors[^\]]*anchor=center/);
  }
  assert.match(labels[2], /rotate=90/);
  const ptPerCm = 72.27 / 2.54;
  const top = 1.2 * ptPerCm;
  assert.match(labels[3], /tikzkit tex node anchors/);
  assertLabelAnchor(labels, "Surface", "south", [0.55 * ptPerCm, top + 6]);
  const shifted = renderAxisLabels3D({
    title: "Shifted", "every axis title shift": "3pt", "title style": "xshift=2pt,yshift=1pt"
  }, ranges, geometry);
  assertLabelAnchor(shifted, "Shifted", "south", [0.55 * ptPerCm + 2, top + 4]);
});

test("pgfplots background 3d ticks exclude the three foreground box edges", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const axisOptions = { view: "{65}{65}", xtick: "{0.5}", ytick: "{0.5}", ztick: "{0.5}" };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxis3DTicks(axisOptions, ranges, geometry).filter((command) => command.startsWith(String.raw`\draw`));
  const foregroundStarts = [
    geometry.mapPoint3d({ x: 0.5, y: 0, z: 1 }),
    geometry.mapPoint3d({ x: 1, y: 0.5, z: 1 }),
    geometry.mapPoint3d({ x: 1, y: 0, z: 0.5 })
  ].map((point) => `(${Number(point.x.toFixed(3))},${Number(point.y.toFixed(3))})`);

  assert.equal(commands.length, 18, "each of nine visible edges has two transverse tick directions");
  for (const point of foregroundStarts) {
    assert.equal(commands.some((command) => command.includes(`] ${point} --`)), false, `unexpected foreground tick at ${point}`);
  }
});

test("pgfplots 3d major grid lowers bottom and back grid planes", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const geometry = {
    mapPoint3d: ({ x, y, z }) => ({ x: x + y * 0.1, y: z + y * 0.2 })
  };
  const commands = renderAxis3DGrid(
    { grid: "major", xtick: "{0,1}", ytick: "{0,1}", ztick: "{0,1}", "axis grid color": "gray!30" },
    ranges,
    geometry
  );

  assert.ok(commands.includes(String.raw`\draw[axis 3d grid, gray!30, line width=0.4pt] (0,0) -- (0.1,0.2);`));
  assert.ok(commands.includes(String.raw`\draw[axis 3d grid, gray!30, line width=0.4pt] (0.1,0.2) -- (1.1,0.2);`));
  assert.ok(commands.includes(String.raw`\draw[axis 3d grid, gray!30, line width=0.4pt] (0.1,1.2) -- (1.1,1.2);`));
  assert.ok(commands.includes(String.raw`\draw[axis 3d grid, gray!30, line width=0.4pt] (0.1,0.2) -- (0.1,1.2);`));
});

test("pgfplots 3d grid=both derives boundary minor grids and ticks", () => {
  const ranges = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -50, zMax: 150 };
  const geometry = {
    mapPoint3d: ({ x, y, z }) => ({ x: x + y * 0.1, y: z + y * 0.2 })
  };
  const axisOptions = {
    grid: "both",
    "minor tick num": "1",
    xtick: "{-4,-2,0,2,4}",
    ytick: "{-4,-2,0,2,4}",
    ztick: "{0,100}",
    "axis grid color": "gray!30"
  };
  const gridCommands = renderAxis3DGrid(axisOptions, ranges, geometry);
  const tickCommands = renderAxis3DTicks(axisOptions, ranges, geometry);

  assert.ok(gridCommands.includes(String.raw`\draw[axis 3d grid, gray!30, line width=0.4pt] (-5.5,-51) -- (-4.5,-49);`));
  assert.ok(gridCommands.includes(String.raw`\draw[axis 3d grid, gray!30, line width=0.4pt] (-3.5,-51) -- (-2.5,-49);`));
  assert.ok(gridCommands.includes(String.raw`\draw[axis 3d grid, gray!30, line width=0.4pt] (-4.5,151) -- (5.5,151);`));
  assert.ok(tickCommands.some((command) => command.includes("axis minor tick")));
  assert.ok(tickCommands.every((command) => !command.includes("axis minor tick label")));
  assert.equal(new Set(gridCommands).size, gridCommands.length);
});

test("pgfplots 3d automatic major ticks scale with axis size", () => {
  const ranges = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -5, zMax: 5 };
  const geometry = {
    width: 15,
    height: 10,
    mapPoint3d: ({ x, y }) => ({ x, y })
  };

  const commands = renderAxis3DTicks({}, ranges, geometry);

  assert.ok(commands.some((command) => command.includes("axis tick label") && command.endsWith("{\u22124};")));
  assert.ok(commands.some((command) => command.includes("axis tick label") && command.endsWith("{4};")));
});

test("pgfplots 3d automatic major ticks use projected axis length", () => {
  const ranges = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -5, zMax: 5 };
  const geometry = {
    width: 15,
    height: 15,
    mapPoint3d: ({ x, y, z }) => ({ x: x + y * 0.2, y: y * 0.7 + z * 0.25 })
  };

  const commands = renderAxis3DTicks({}, ranges, geometry);
  const tickLabels = commands.filter((command) => command.includes("axis tick label"));

  assert.ok(tickLabels.some((command) => command.endsWith("{\u22124};")));
  assert.ok(tickLabels.some((command) => command.endsWith("{4};")));
  assert.ok(tickLabels.some((command) => command.endsWith("{\u22123};")));
  assert.ok(tickLabels.some((command) => command.endsWith("{3};")));
});

test("pgfplots 3d automatic ticks use the native 35pt maximum spacing", () => {
  const ranges = { xMin: 40, xMax: 90, yMin: 0, yMax: 60, zMin: 0, zMax: 0.01 };
  const geometry = createAxisGeometry(
    { width: "15cm", view: "{-15}{70}", "pgfplots 3d surface": true },
    ranges
  );
  const commands = renderAxis3DTicks({}, ranges, geometry);

  assert.ok(commands.some((command) => command.includes("axis tick label") && command.endsWith("{45};")));
  assert.ok(commands.some((command) => command.includes("axis tick label") && command.endsWith("{85};")));
});

test("pgfplots compact 3d axes inherit the native three-tick minimum", () => {
  const axisOptions = { width: "6cm", scale: "0.5", view: "{155}{45}", "pgfplots 3d surface": true };
  const ranges = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -125, zMax: 150 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxis3DTicks(axisOptions, ranges, geometry);
  const labels = commands.filter((command) => command.includes("axis tick label"));

  assert.ok(labels.some((command) => command.endsWith("{\u22125};")));
  assert.ok(labels.some((command) => command.endsWith("{5};")));
  assert.ok(!labels.some((command) => command.endsWith("{-4};")));
  assert.ok(!labels.some((command) => command.endsWith("{4};")));
});

test("pgfplots compact 3d z ticks keep native-like signed major labels", () => {
  const ranges = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -124.992, zMax: 150 };
  const geometry = createAxisGeometry(
    { width: "6cm", view: "{155}{45}", "pgfplots 3d surface": true },
    ranges
  );
  const commands = renderAxis3DTicks({ view: "{155}{45}" }, ranges, geometry);
  const zLabels = commands
    .filter((command) => command.includes("axis tick label"))
    .map((command) => command.match(/\{([^{}]+)\};$/)?.[1])
    .filter(Boolean)
    .slice(-3);

  assert.deepEqual(zLabels, ["\u2212100", "0", "100"]);
});

test("pgfplots compact 3d z ticks use scaled tick labels for small positive ranges", () => {
  const ranges = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: 0.0155, zMax: 0.0175 };
  const geometry = createAxisGeometry(
    { width: "15cm", view: "{65}{65}", "pgfplots 3d surface": true },
    ranges
  );
  const commands = renderAxis3DTicks({ ztick: "{0.016,0.017}" }, ranges, geometry);
  const zLabels = commands
    .filter((command) => command.includes("axis tick label"))
    .map((command) => command.match(/\{([^{}]+)\};$/)?.[1])
    .filter(Boolean)
    .slice(-2);

  assert.deepEqual(zLabels, ["1.6", "1.7"]);
  assert.ok(commands.some((command) => command.includes(String.raw`10^{-2}`)));
});

test("pgfplots 3d scaled z tick multiplier extends beyond the upper tick edge", () => {
  const options = { width: "15cm", view: "{10}{15}", enlargelimits: "false", ymode: "log",
    domain: "1.5:6", "y domain": "0:1e9", samples: 46, "pgfplots 3d surface": true };
  const ranges = computeAxisRanges(options,
    [{ is3d: true, type: "function", expression: "x*x*y", options: { surf: true } }]);
  const commands = renderAxis3DTicks(options, ranges, createAxisGeometry(options, ranges));
  const multiplier = commands.find((command) => command.includes("axis tick scale label"));
  const point = multiplier?.match(/at \(([-0-9.]+),([-0-9.]+)\)/);

  assert.ok(point, `expected scaled z multiplier node in ${multiplier}`);
  // Named zscale center from pgfplots-log-surface-metrics.tex. The center
  // is offset from the edge by both the hbox anchor and -0.3em.
  assertNativeDimension(Number(point[1]), -8.06972);
  assertNativeDimension(Number(point[2]), 303.40273);
  assert.match(multiplier, /tikzkit native math.*anchor=center.*inner sep=0pt/);
  assert.match(multiplier, /\\cdot 10\^\{10\}/);
});

test("pgfplots boxed 3d axes draw unlabeled ticks along visible box-edge runs", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const geometry = {
    mapPoint3d: ({ x, y, z }) => ({ x: x + y * 0.25, y: z + y * 0.2 })
  };
  const commands = renderAxis3DTicks({ xtick: "{0.5}", ytick: "{0.5}", ztick: "{0.5}" }, ranges, geometry);
  const ticks = commands.filter((command) => command.startsWith(String.raw`\draw[axis tick`));
  const labels = commands.filter((command) => command.includes("axis tick label"));

  assert.equal(ticks.length, 18, "PGF visits both adjacent coordinate planes");
  assert.equal(labels.length, 3);
  assert.ok(ticks.includes(String.raw`\draw[axis tick, gray, line width=0.2pt] (0.75,0.2) -- (0.75,0.35);`));
});

test("pgfplots compact 3d automatic z ticks do not label beyond the z range", () => {
  const ranges = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: 0.01545, zMax: 0.01795 };
  const geometry = createAxisGeometry(
    { width: "15cm", view: "{65}{65}", "pgfplots 3d surface": true },
    ranges
  );
  const commands = renderAxis3DTicks({ view: "{65}{65}" }, ranges, geometry);
  const zLabels = commands
    .filter((command) => command.includes("axis tick label"))
    .map((command) => command.match(/\{([^{}]+)\};$/)?.[1])
    .filter(Boolean)
    .slice(-2);

  assert.deepEqual(zLabels, ["1.6", "1.7"]);
});

test("pgfplots 3d grid and ticks choose view-dependent projected hull edges", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const geometry = {
    mapPoint3d: ({ x, y, z }) => ({ x: -100 * x + 10 * y + z, y: -100 * x - 10 * y + z })
  };

  const gridCommands = renderAxis3DGrid(
    { view: "{155}{45}", grid: "major", xtick: "{0}", ytick: "{0}", ztick: "{0}", "axis grid color": "gray!30" },
    ranges,
    geometry
  );

  assert.ok(gridCommands.includes(String.raw`\draw[axis 3d grid, gray!30, line width=0.4pt] (0,0) -- (10,-10);`));
  assert.ok(gridCommands.includes(String.raw`\draw[axis 3d grid, gray!30, line width=0.4pt] (0,0) -- (1,1);`));
  assert.ok(gridCommands.includes(String.raw`\draw[axis 3d grid, gray!30, line width=0.4pt] (0,0) -- (-100,-100);`));

  const tickCommands = renderAxis3DTicks({ xtick: "{0}", ytick: "{0}", ztick: "{0}" }, ranges, geometry);
  const diagonalTick = .15 / Math.SQRT2;
  assert.ok(tickCommands.includes(String.raw`\draw[axis tick, gray, line width=0.2pt] (10,-10) -- (${testNumber(10 - diagonalTick)},${testNumber(-10 + diagonalTick)});`));
  assert.ok(tickCommands.includes(String.raw`\draw[axis tick, gray, line width=0.2pt] (-100,-100) -- (${testNumber(-100 + diagonalTick)},${testNumber(-100 + diagonalTick)});`));
  assert.ok(tickCommands.includes(String.raw`\draw[axis tick, gray, line width=0.2pt] (-100,-100) -- (${testNumber(-100 + diagonalTick)},${testNumber(-100 - diagonalTick)});`));
});

test("pgfplots 3d annotations share view-aware projected edge normals", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const projections = {
    left: ({ x, z }) => ({ x: -2 * x - z, y: -10 * x + z }),
    right: ({ x, z }) => ({ x: -2 * x - z, y: 10 * x + z })
  };
  const dot = (a, b) => a.x * b.x + a.y * b.y;
  const normalize = (vector) => {
    const length = Math.hypot(vector.x, vector.y);
    return length > 1e-9 ? { x: vector.x / length, y: vector.y / length } : null;
  };
  const boxCenter = (mapPoint3d) => {
    const corners = [];
    for (const x of [ranges.xMin, ranges.xMax]) {
      for (const y of [ranges.yMin, ranges.yMax]) {
        for (const z of [ranges.zMin, ranges.zMax]) corners.push(mapPoint3d({ x, y, z }));
      }
    }
    return corners.reduce((center, point) => ({ x: center.x + point.x / corners.length, y: center.y + point.y / corners.length }), { x: 0, y: 0 });
  };
  const zEdgeLayout = (mapPoint3d) => {
    const edge = [
      [ranges.xMin, ranges.yMin],
      [ranges.xMin, ranges.yMax],
      [ranges.xMax, ranges.yMin],
      [ranges.xMax, ranges.yMax]
    ]
      .map(([x, y]) => {
        const from = mapPoint3d({ x, y, z: ranges.zMin });
        const to = mapPoint3d({ x, y, z: ranges.zMax });
        return { from, to, midpoint: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } };
      })
      .reduce((best, candidate) => (candidate.midpoint.x < best.midpoint.x ? candidate : best));
    const tangent = normalize({ x: edge.to.x - edge.from.x, y: edge.to.y - edge.from.y });
    const outward = { x: edge.midpoint.x - boxCenter(mapPoint3d).x, y: edge.midpoint.y - boxCenter(mapPoint3d).y };
    let normal = tangent ? { x: -tangent.y, y: tangent.x } : normalize(outward) || { x: -1, y: 0 };
    if (tangent && dot(normal, outward) < 0) normal = { x: -normal.x, y: -normal.y };
    return { ...edge, normal, anchor: Math.abs(normal.x) >= Math.abs(normal.y) ? (normal.x >= 0 ? "west" : "east") : normal.y >= 0 ? "south" : "north" };
  };
  const parsePoint = (command) => {
    const match = command.match(/at \(([-0-9.]+),([-0-9.]+)\)|-- \(([-0-9.]+),([-0-9.]+)\);$/);
    assert.ok(match, `expected point in ${command}`);
    return { x: Number(match[1] ?? match[3]), y: Number(match[2] ?? match[4]) };
  };
  const parseAnnotations = (mapPoint3d) => {
    const tickCommands = renderAxis3DTicks({ xtick: "{}", ytick: "{}", ztick: "{0}", zlabel: "$z$" }, ranges, { mapPoint3d });
    const labelCommands = renderAxisLabels3D({ zlabel: "$z$" }, ranges, { mapPoint3d });
    const tick = tickCommands.filter((command) => command.startsWith(String.raw`\draw[axis tick`) && command.includes("--")).at(0);
    const tickLabel = tickCommands.filter((command) => command.includes("axis tick label") && command.endsWith("{0};")).at(-1);
    const label = labelCommands.find((command) => command.includes("rotate=90"));
    const tickMatch = tick.match(/\(([-0-9.]+),([-0-9.]+)\) -- \(([-0-9.]+),([-0-9.]+)\);$/);
    assert.ok(tickMatch, `expected z tick endpoints in ${tick}`);
    return {
      baseX: Number(tickMatch[1]),
      baseY: Number(tickMatch[2]),
      tickX: Number(tickMatch[3]),
      tickY: Number(tickMatch[4]),
      tickLabel: parsePoint(tickLabel),
      tickAnchor: tickLabel.match(/anchor=([^,\]]+)/)?.[1],
      label: parsePoint(label),
      labelAnchor: label.match(/anchor=([^,\]]+)/)?.[1]
    };
  };
  const left = parseAnnotations(projections.left);
  const right = parseAnnotations(projections.right);

  for (const [annotations, mapPoint3d] of [[left, projections.left], [right, projections.right]]) {
    const layout = zEdgeLayout(mapPoint3d);
    const tickDistance = dot({ x: annotations.tickX - annotations.baseX, y: annotations.tickY - annotations.baseY }, layout.normal);
    const labelDistance = dot({ x: annotations.tickLabel.x - annotations.baseX, y: annotations.tickLabel.y - annotations.baseY }, layout.normal);
    const axisLabelDistance = dot({ x: annotations.label.x - layout.midpoint.x, y: annotations.label.y - layout.midpoint.y }, layout.normal);
    assert.ok(tickDistance < 0);
    assert.ok(labelDistance > 0, `expected label clearance ${labelDistance} to remain outside the frame`);
    assert.equal(annotations.tickAnchor, "center", "native near-ticklabel anchor is lowered to a measured center");
    assert.ok(axisLabelDistance > 0);
    assert.equal(annotations.labelAnchor, "center");
  }
});

test("pgfplots 3d annotations handle degenerate projected edges", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const parsePoint = (command) => {
    const match = command.match(/at \(([-0-9.]+),([-0-9.]+)\)/);
    assert.ok(match, `expected node point in ${command}`);
    return { x: Number(match[1]), y: Number(match[2]) };
  };
  const parseZAnnotations = (mapPoint3d) => {
    const commands = renderAxis3DTicks({ xtick: "{}", ytick: "{}", ztick: "{0}" }, ranges, { mapPoint3d });
    const tick = commands.filter((command) => command.startsWith(String.raw`\draw[axis tick`) && command.includes("--")).at(0);
    const label = commands.filter((command) => command.includes("axis tick label") && command.endsWith("{0};")).at(-1);
    const match = tick.match(/\(([-0-9.]+),([-0-9.]+)\) -- \(([-0-9.]+),([-0-9.]+)\);$/);
    assert.ok(match, `expected z tick endpoints in ${tick}`);
    return {
      base: { x: Number(match[1]), y: Number(match[2]) },
      tick: { x: Number(match[3]), y: Number(match[4]) },
      label: parsePoint(label),
      anchor: label.match(/anchor=([^,\]]+)/)?.[1]
    };
  };
  const outward = parseZAnnotations(({ x, y }) => ({ x, y }));
  const collapsed = parseZAnnotations(() => ({ x: 1, y: 2 }));

  assert.ok(Number.isFinite(outward.tick.x) && Number.isFinite(outward.tick.y));
  assert.ok(outward.tick.x > outward.base.x);
  assert.equal(outward.tick.y, outward.base.y, "collapsed z retains the projected x/y tick directions");
  assert.ok(outward.label.x < outward.base.x && outward.label.y < outward.base.y);
  assert.equal(outward.anchor, "center");

  assert.ok(Number.isFinite(collapsed.tick.x) && Number.isFinite(collapsed.tick.y));
  assert.ok(collapsed.tick.x > collapsed.base.x);
  assert.ok(collapsed.label.x < collapsed.base.x);
  assert.equal(collapsed.anchor, "center");
});

test("pgfplots 3d colorbar lowers colormap state to right-side primitives", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: -100, zMax: 100 };
  const geometry = {
    mapPoint3d: ({ x, y, z }) => ({ x: x + y * 0.1, y: (z + 100) / 200 + y * 0.2 })
  };
  const commands = renderAxis3DColorbar(
    {
      colorbar: true,
      "colormap name": "whitered",
      "pgfplots colormaps": {
        whitered: [
          { position: 0, color: "white" },
          { position: 1, color: "orange!75!red" }
        ]
      },
      "colorbar style": "{at={(-0.1,0)}, anchor=south west, height=0.25*\\pgfkeysvalueof{/pgfplots/parent axis height}, title={$f(x,y)$}, ytick={-100,0,100}}"
    },
    ranges,
    geometry
  );

  const colorBands = commands.filter((command) => command.includes("axis colorbar") && command.includes("draw=none"));
  assert.equal(colorBands.length, 1);
  assert.match(colorBands[0], /shading=axis/);
  assert.match(colorBands[0], /tikzkit axis stops=\{0\/rgb\(255 255 255\).+1\/rgb\(255 95\.625 0\)\}/);
  assert.ok(commands.some((command) => command.includes("axis colorbar frame")));
  assert.ok(commands.some((command) => command.includes("(-0.11,0) -- (0.39,0)")));
  assert.ok(commands.some((command) => command.includes(String.raw`\node[axis colorbar title`) && command.endsWith("{$f(x,y)$};")));
  assert.ok(commands.some((command) => command.includes(String.raw`\node[axis colorbar title`) && !command.includes("font=\\scriptsize")));
  assert.ok(commands.some((command) => command.endsWith("{\u2212100};")));
  assert.ok(commands.some((command) => command.endsWith("{100};")));
});

test("pgfplots 3d titles sit above the projected box rather than its top-face midpoint", () => {
  const ranges = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -25, zMax: 25 };
  const geometry = createAxisGeometry(
    { "pgfplots 3d surface": true },
    ranges
  );
  const commands = renderAxisLabels3D(
    { title: "Projected title" },
    ranges,
    geometry
  );
  const title = commands.find((command) => command.includes("Projected title"));
  const topCorner = geometry.mapPoint3d({ x: ranges.xMin, y: ranges.yMax, z: ranges.zMax });
  const topFaceMidpoint = geometry.mapPoint3d({ x: 0, y: 0, z: ranges.zMax });

  assert.ok(title);
  const coordinates = title.match(/at \(([-+]?\d*\.?\d+),([-+]?\d*\.?\d+)\)/);
  assert.ok(coordinates);
  assert.ok(Number(coordinates[2]) > topCorner.y, "title must clear the projected top edge");
  assert.ok(Number(coordinates[2]) > topFaceMidpoint.y, "title must not overlap the top face");
});

test("pgfplots 3d colorbar uses scaled tick labels for small positive ranges", () => {
  const ranges = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: 0.0155, zMax: 0.0175 };
  const geometry = createAxisGeometry(
    { width: "15cm", view: "{65}{65}", "pgfplots 3d surface": true },
    ranges
  );
  const commands = renderAxis3DColorbar(
    {
      colorbar: true,
      "colorbar style": "{at={(-0.1,0)}, anchor=south west, title={$f(x,y)$}, ytick={0.016,0.017}}"
    },
    ranges,
    geometry
  );

  assert.ok(commands.some((command) => command.endsWith("{1.6};")));
  assert.ok(commands.some((command) => command.endsWith("{1.7};")));
  assert.ok(commands.some((command) => command.includes(String.raw`10^{-2}`)));
  assert.equal(commands.some((command) => command.endsWith("{0.016};")), false);
});

test("pgfplots horizontal colorbars use the parent width and bottom tick labels", () => {
  const ranges = { xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: -1, zMax: 1 };
  const geometry = createAxisGeometry(
    { width: "10cm", height: "7cm", view: "{335}{50}", "pgfplots 3d surface": true },
    ranges
  );
  const commands = renderAxis3DColorbar(
    {
      "colorbar horizontal": true,
      "colorbar style": "{xtick={-1,0,1},title={$f(x,y)$}}"
    },
    ranges,
    geometry
  );
  const fills = commands.filter((command) => command.includes("axis colorbar") && command.includes("draw=none"));
  const tickLines = commands.filter((command) => command.includes("axis colorbar tick,"));
  const tickLabels = commands.filter((command) => command.includes("axis colorbar tick label"));

  assert.equal(fills.length, 1);
  assert.match(fills[0], /shading angle=270/);
  assert.equal(tickLines.length, 6);
  assert.ok(tickLines.every((command) => {
    const points = [...command.matchAll(/\(([-+\d.]+),([-+\d.]+)\)/g)].map((match) => ({ x: Number(match[1]), y: Number(match[2]) }));
    return points.length === 2 && points[0].x === points[1].x &&
      Math.abs(Math.abs(points[1].y - points[0].y) - .15) < .001;
  }));
  assert.ok(tickLabels.every((command) => command.includes("anchor=north")));

  const rendered = tikzToSvg(readFileSync("test/fixtures/examples/pgfplots/colorbar-orientations/flowchart.tex", "utf8"));
  const gradient = rendered.svg.match(/<linearGradient[^>]+x1="0%"[^>]+x2="100%"[^>]*>([\s\S]*?)<\/linearGradient>/);
  assert.ok(gradient, "horizontal colorbar should lower to one left-to-right SVG gradient");
  assert.equal((gradient[1].match(/<stop\b/g) || []).length, 17);
});

test("pgfplots left colorbars place ticks and labels on the outer left edge", () => {
  const ranges = { xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: -1, zMax: 1 };
  const geometry = createAxisGeometry(
    { width: "10cm", height: "7cm", view: "{335}{50}", "pgfplots 3d surface": true },
    ranges
  );
  const commands = renderAxis3DColorbar(
    { "colorbar left": true, "colorbar style": "{ytick={-1,0,1}}" },
    ranges,
    geometry
  );
  const tickLines = commands.filter((command) => command.includes("axis colorbar tick,"));
  const tickLabels = commands.filter((command) => command.includes("axis colorbar tick label"));

  assert.equal(tickLines.length, 6);
  assert.ok(tickLines.every((command) => {
    const points = [...command.matchAll(/\(([-+\d.]+),([-+\d.]+)\)/g)].map((match) => ({ x: Number(match[1]), y: Number(match[2]) }));
    return points.length === 2 && points[0].y === points[1].y &&
      Math.abs(Math.abs(points[1].x - points[0].x) - .15) < .001;
  }));
  assert.ok(tickLabels.every((command) => command.includes("anchor=east")));
});

test("pgfplots 3d colorbar defaults anchor outside the parent description bounds", () => {
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1, zMin: -1, zMax: 1 };
  const rectangle = (command) => [...command.matchAll(/\(([-+\d.]+),([-+\d.]+)\)/g)]
    .map((match) => ({ x: Number(match[1]), y: Number(match[2]) }));
  const render = (axisOptions) => {
    const options = { ...axisOptions, width: "8cm", height: "6cm", "pgfplots 3d surface": true };
    const geometry = createAxisGeometry(options, ranges);
    const parent = axis3DParentBounds(options, ranges, geometry);
    const fill = renderAxis3DColorbar(options, ranges, geometry)
      .find((command) => command.includes("axis colorbar") && command.includes("draw=none"));
    return { geometry, parent, points: rectangle(fill) };
  };

  const left = render({
    view: "{335}{35}",
    xlabel: "$x$",
    ylabel: "$y$",
    zlabel: "$xy$",
    title: "Bilinear surface",
    "colorbar left": true
  });
  const right = render({
    view: "{55}{35}",
    xlabel: "$x$",
    ylabel: "$y$",
    zlabel: "$T$",
    title: "Temperature field",
    "colorbar right": true
  });
  const horizontal = render({
    view: "{45}{30}",
    xlabel: "Stage",
    ylabel: "Queue",
    zlabel: "Load",
    title: "Workflow load",
    "colorbar horizontal": true
  });

  // pgfplots-3d-bounds-metrics.tex measures the native description anchors.
  assertNativeDimension(left.parent.minX, -33.80322);
  assert.ok(Math.abs(Math.max(...left.points.map((point) => point.x)) - (left.parent.minX - 0.3)) < 0.001);
  assert.ok(right.parent.maxX > right.geometry.width + 0.3 - 0.001);
  assertNativeDimension(right.parent.maxX, 193.09420);
  assert.ok(Math.abs(Math.min(...right.points.map((point) => point.x)) - (right.parent.maxX + 0.3)) < 0.001);
  assert.ok(horizontal.parent.minY < -0.7, `expected lower labels in the parent bound, got ${horizontal.parent.minY}`);
  assertNativeDimension(horizontal.parent.minY, -21.91855);
  assert.ok(Math.abs(Math.max(...horizontal.points.map((point) => point.y)) - (horizontal.parent.minY - 0.3)) < 0.001);
});

test("pgfplots 3d colorbar automatic ticks use native-like dense scaled labels", () => {
  const ranges = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: 0.01545, zMax: 0.01795 };
  const geometry = createAxisGeometry(
    { width: "15cm", view: "{65}{65}", "pgfplots 3d surface": true },
    ranges
  );
  const commands = renderAxis3DColorbar(
    {
      colorbar: true,
      "colorbar style": "{at={(-0.1,0)}, anchor=south west, title={$f(x,y)$}}"
    },
    ranges,
    geometry
  );
  const tickLabels = commands
    .filter((command) => command.includes("axis colorbar tick label"))
    .map((command) => command.match(/\{([^{}]+)\};$/)?.[1])
    .filter(Boolean);

  assert.deepEqual(tickLabels, ["1.55", "1.6", "1.65", "1.7", "1.75"]);
  assert.equal(tickLabels.includes("1.8"), false);
});

test("pgfplots colorbar derives default ticks from its own rendered axis height", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/color-blind-friendly-mesh-colormap.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const colorbarLabels = result.ir.items
    .filter((item) => item.type === "textNode" && Number(item.x) < -0.5)
    .map((item) => item.text)
    .filter((text) => ["\u221220", "\u221210", "0", "10", "20"].includes(text));

  // The local PGFPlots colorbar is an independent vertical axis. Its 35pt
  // spacing and generic try-min-ticks=4 select a 20-unit step here.
  assert.deepEqual(colorbarLabels, ["\u221220", "0", "20"]);
});

test("pgfplots short 3d colorbars reduce automatic tick density to their rendered height", () => {
  const ranges = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -125, zMax: 150 };
  const geometry = createAxisGeometry(
    { width: "6cm", view: "{155}{45}", "pgfplots 3d surface": true },
    ranges
  );
  const commands = renderAxis3DColorbar(
    {
      colorbar: true,
      "colorbar style": "{height=0.25*\\pgfkeysvalueof{/pgfplots/parent axis height}}"
    },
    ranges,
    geometry
  );
  const tickLabels = commands.filter((command) => command.includes("axis colorbar tick label"));

  assert.equal(tickLabels.length, 3);
  assert.ok(tickLabels.some((command) => command.endsWith("{\u2212100};")));
  assert.ok(tickLabels.some((command) => command.endsWith("{0};")));
  assert.ok(tickLabels.some((command) => command.endsWith("{100};")));
});

test("pgfplots tall quarter-height colorbars keep native five-tick density", () => {
  const ranges = { xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: -0.5, zMax: 0.5 };
  const geometry = createAxisGeometry(
    { width: "15cm", view: "{335}{50}", "pgfplots 3d surface": true },
    ranges
  );
  const commands = renderAxis3DColorbar(
    {
      colorbar: true,
      "colorbar style": "{height=0.25*\\pgfkeysvalueof{/pgfplots/parent axis height}}"
    },
    ranges,
    geometry
  );
  const tickLabels = commands
    .filter((command) => command.includes("axis colorbar tick label"))
    .map((command) => command.match(/\{([^{}]+)\};$/)?.[1])
    .filter(Boolean);

  assert.deepEqual(tickLabels, ["\u22120.4", "\u22120.2", "0", "0.2", "0.4"]);
});

test("pgfplots colorbar keeps rounded endpoints just outside sampled surface extrema", () => {
  const ranges = { xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: -3.99737, zMax: 3.99737 };
  const geometry = createAxisGeometry(
    { width: "15cm", view: "{340}{25}", "pgfplots 3d surface": true },
    ranges
  );
  const commands = renderAxis3DColorbar(
    {
      colorbar: true,
      "colorbar style": "{height=0.25*\\pgfkeysvalueof{/pgfplots/parent axis height}}"
    },
    ranges,
    geometry
  );
  const tickLabels = commands
    .filter((command) => command.includes("axis colorbar tick label"))
    .map((command) => command.match(/\{([^{}]+)\};$/)?.[1])
    .filter(Boolean);

  assert.deepEqual(tickLabels, ["\u22124", "\u22122", "0", "2", "4"]);
});

test("pgfplots labels inherit the enclosing uniform tikz picture scale", () => {
  const source = String.raw`\begin{tikzpicture}[scale=0.5]
\begin{axis}[xmin=-1,xmax=1,ymin=-1,ymax=1,xlabel={$x$}]
\addplot {x};
\end{axis}
\end{tikzpicture}`;
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });

  assert.equal(result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length, 0);
  assert.match(result.svg, /font-size="17\.57[0-9]+"/);
  assert.doesNotMatch(result.svg, /font-size="35\.14598"/);
  assert.match(result.svg, /stroke-width="0\.702919607/);
});

test("pgfplots picture scale transforms 3D surface geometry exactly once", () => {
  const axis = String.raw`\begin{axis}[width=6cm,view={155}{45},domain=-5:5,y domain=-5:5,samples=9]
\addplot3[surf] {y*y-x*x*x};
\end{axis}`;
  const render = (pictureOptions = "") => tikzToSvg(
    String.raw`\begin{tikzpicture}${pictureOptions}
${axis}
\end{tikzpicture}`,
    { margin: 0, mathRenderer: "svg-text" }
  );
  const frameBounds = (result) => {
    const frame = result.ir.items.find((item) => item.subtype === "axis-frame");
    assert.ok(frame, "expected lowered 3D axis bounds");
    const points = frame.commands.filter((command) => Number.isFinite(command.x) && Number.isFinite(command.y));
    return {
      minX: Math.min(...points.map((point) => point.x)),
      maxX: Math.max(...points.map((point) => point.x)),
      minY: Math.min(...points.map((point) => point.y)),
      maxY: Math.max(...points.map((point) => point.y))
    };
  };

  const base = frameBounds(render());
  const scaled = frameBounds(render("[scale=0.5]"));

  assert.equal(scaled.minX, base.minX * 0.5);
  assert.equal(scaled.maxX, base.maxX * 0.5);
  assert.equal(scaled.minY, base.minY * 0.5);
  assert.equal(scaled.maxY, base.maxY * 0.5);
});

test("pgfplots transform, ticks, and grid are isolated semantics", () => {
  const ranges = { xMin: 0, xMax: 10, yMin: -1, yMax: 1 };
  const transform = createDataToCanvasTransform({
    ranges,
    geometry: { origin: { x: 1, y: 2 }, width: 20, height: 10 }
  });

  assert.deepEqual(transformDataToCanvas({ x: 5, y: 0 }, transform), { x: 11, y: 7 });
  assert.deepEqual(createAxisTickModel({ "xtick distance": 5 }, ranges).x.values, [0, 5, 10]);
  assert.equal(createAxisGridModel({ "y grid": true }).y, true);
});

test("pgfplots data, relative, and direction coordinates honor reversed axes", () => {
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 1 };
  const transform = createDataToCanvasTransform({
    ranges,
    geometry: { origin: { x: 1, y: 2 }, width: 20, height: 10 },
    axisOptions: { "x dir": "reverse", "y dir": "reverse" }
  });

  assert.deepEqual(transform.mapPoint({ x: 0, y: 0 }), { x: 21, y: 12 });
  assert.deepEqual(transform.mapPoint({ x: 2, y: 1 }), { x: 1, y: 2 });

  const geometry = createAxisGeometry(
    { "scale only axis": true, width: "2cm", height: "1cm", "x dir": "reverse", "y dir": "reverse" },
    ranges
  );
  assert.deepEqual(
    renderAxisOverlayStatements(
      String.raw`\node at (rel axis cs:0,.25) {relative};
\node at (axis description cs:0,.25) {description};
\draw (axis cs:0,0) -- ++(axis direction cs:1,.5);`,
      ranges,
      geometry
    ),
    [
      String.raw`\node [tikzkit clip rect={0,0,2,1}] at (0,0.25) {relative};`,
      String.raw`\node [tikzkit clip rect={0,0,2,1}] at (0,0.25) {description};`,
      String.raw`\draw [tikzkit clip rect={0,0,2,1}] (2,1) -- ++(-1,-0.5);`
    ]
  );

  const noRelativeReversal = createAxisGeometry(
    {
      "scale only axis": true,
      width: "2cm",
      height: "1cm",
      "x dir": "reverse",
      "y dir": "reverse",
      "allow reversal of rel axis cs": "false"
    },
    ranges
  );
  assert.deepEqual(
    renderAxisOverlayStatements(
      String.raw`\node at (rel axis cs:0,.25) {relative};
\node at (normalized axis cs:0,.25) {normalized};`,
      ranges,
      noRelativeReversal
    ),
    [
      String.raw`\node [tikzkit clip rect={0,0,2,1}] at (2,0.75) {relative};`,
      String.raw`\node [tikzkit clip rect={0,0,2,1}] at (2,0.75) {normalized};`
    ]
  );
});

test("pgfplots grid lowering emits TikZ draw primitives from axis geometry", () => {
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 1 };
  const geometry = createAxisGeometry({ "scale only axis": true, width: "2cm", height: "1cm" }, ranges);
  const commands = renderAxisGrid({ grid: "major", "axis grid color": "gray!30" }, [], ranges, geometry);

  // Native probe: small-box in pgfplots-tick-planning-metrics.tex. PGF's
  // default minimum is four candidate ticks even on a 2cm by 1cm axis.
  assert.deepEqual(commands, [
    String.raw`\draw[axis grid, gray!30, line width=0.4pt] (0,0) -- (0,1);`,
    String.raw`\draw[axis grid, gray!30, line width=0.4pt] (0.5,0) -- (0.5,1);`,
    String.raw`\draw[axis grid, gray!30, line width=0.4pt] (1,0) -- (1,1);`,
    String.raw`\draw[axis grid, gray!30, line width=0.4pt] (1.5,0) -- (1.5,1);`,
    String.raw`\draw[axis grid, gray!30, line width=0.4pt] (2,0) -- (2,1);`,
    String.raw`\draw[axis grid, gray!30, line width=0.4pt] (0,0) -- (2,0);`,
    String.raw`\draw[axis grid, gray!30, line width=0.4pt] (0,0.2) -- (2,0.2);`,
    String.raw`\draw[axis grid, gray!30, line width=0.4pt] (0,0.4) -- (2,0.4);`,
    String.raw`\draw[axis grid, gray!30, line width=0.4pt] (0,0.6) -- (2,0.6);`,
    String.raw`\draw[axis grid, gray!30, line width=0.4pt] (0,0.8) -- (2,0.8);`,
    String.raw`\draw[axis grid, gray!30, line width=0.4pt] (0,1) -- (2,1);`
  ]);
});

test("pgfplots default major grid style follows TeX Live every axis grid", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const twoDimensionalGeometry = createAxisGeometry({ "scale only axis": true, width: "1cm", height: "1cm" }, ranges);
  const threeDimensionalGeometry = {
    mapPoint3d: ({ x, y, z }) => ({ x: x + y, y: z })
  };

  assert.equal(
    renderAxisGrid({ grid: "major", xtick: "{0}", ytick: "{}" }, [], ranges, twoDimensionalGeometry)[0],
    String.raw`\draw[axis grid, black!25, line width=0.4pt] (0,0) -- (0,1);`
  );
  assert.equal(
    renderAxis3DGrid({ grid: "major", xtick: "{0}", ytick: "{}", ztick: "{}" }, ranges, threeDimensionalGeometry)[0],
    String.raw`\draw[axis 3d grid, black!25, line width=0.4pt] (0,0) -- (1,0);`
  );
});

test("pgfplots wide major grid follows axis major tick spacing instead of dense integer grid", () => {
  const ranges = { xMin: 0, xMax: 104, yMin: 0, yMax: 0.98 };
  const axisOptions = { grid: "major", "axis lines": "middle", width: "14cm", height: "8cm" };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const gridCommands = renderAxisGrid(axisOptions, [], ranges, geometry);
  const tickCommands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const tickLabels = tickCommands
    .filter((command) => command.includes("axis tick label"))
    .map((command) => command.match(/\{([^{}]+)\};$/)?.[1])
    .filter(Boolean);

  assert.ok(gridCommands.length <= 18, `expected major-grid count near native tick count, got ${gridCommands.length}`);
  assert.ok(!gridCommands.some((command) => command.includes("(0.354,0)")), "major grid should not use dense 3-unit spacing");
  assert.ok(tickLabels.includes("10"), `expected native-like 10-unit x tick label, got ${tickLabels.join(",")}`);
});

test("pgfplots axis line lowering emits bounds, box, middle lines, and clean axes", () => {
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  const geometry = createAxisGeometry({ "scale only axis": true, width: "2cm", height: "2cm" }, ranges);

  assert.equal(
    // This primitive serializes caller-provided bounds. Native picture
    // extents are measured separately in pgfplots-native-seams.test.js.
    renderAxisBounds({ ...geometry, margin: { left: 0.3, bottom: 0.32, right: 0.207, top: 0.225 } }),
    String.raw`\draw[axis bounds, draw=none, fill=none] (-0.3,-0.32) -- (2.207,-0.32) -- (2.207,2.225) -- (-0.3,2.225) -- cycle;`
  );
  assert.equal(
    renderAxisBox({ "axis lines": "box", "axis frame color": "gray" }, geometry),
    String.raw`\draw[axis frame, gray, line width=0.4pt] (0,0) -- (0,2) -- (2,2) -- (2,0) -- cycle;`
  );
  assert.deepEqual(renderAxisLines({ "axis lines": "middle" }, ranges, geometry), [
    String.raw`\draw[axis line, black, line width=0.4pt, -stealth] (0,1) -- (2,1);`,
    String.raw`\draw[axis line, black, line width=0.4pt, -stealth] (1,0) -- (1,2);`
  ]);
  assert.deepEqual(renderDatavisualizationCleanAxes({ "datavis clean padding": "0.1cm" }, ranges, geometry), [
    String.raw`\draw[axis clean line, black!50, line width=0.12pt] (0,-0.1) -- (2,-0.1);`,
    String.raw`\draw[axis clean line, black!50, line width=0.12pt] (-0.1,0) -- (-0.1,2);`,
    String.raw`\draw[axis clean boundary, black!25, line width=0.12pt, line cap=rect] (0,0) -- (2,0);`,
    String.raw`\draw[axis clean boundary, black!25, line width=0.12pt, line cap=rect] (0,2) -- (2,2);`,
    String.raw`\draw[axis clean boundary, black!25, line width=0.12pt, line cap=rect] (0,0) -- (0,2);`,
    String.raw`\draw[axis clean boundary, black!25, line width=0.12pt, line cap=rect] (2,0) -- (2,2);`
  ]);
});

test("pgfplots axis lines apply accumulating global and axis-specific styles", () => {
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  const geometry = {
    lineRanges: ranges,
    mapPoint: ({ x, y }) => ({ x, y })
  };

  assert.deepEqual(
    renderAxisLines(
      {
        "axis lines": "middle",
        "axis line style": [String.raw`very thick,shorten <=-0.5\pgflinewidth`, "very thick"],
        "x axis line style": "red",
        "y axis line style": "blue"
      },
      ranges,
      geometry
    ),
    [
      String.raw`\draw[axis line, black, line width=0.4pt, very thick,shorten <=-0.5\pgflinewidth, very thick, red, -stealth] (-1,0) -- (1,0);`,
      String.raw`\draw[axis line, black, line width=0.4pt, very thick,shorten <=-0.5\pgflinewidth, very thick, blue, -stealth] (0,-1) -- (0,1);`
    ]
  );
});

test("pgfplots non-boxed axis lines use native open-axis height reservation", () => {
  const geometry = createAxisGeometry(
    { "axis lines": "left", width: "8cm", height: "7cm" },
    { xMin: 0, xMax: 2, yMin: 0, yMax: 5 }
  );

  assert.ok(Math.abs(geometry.height - (7 - parseDimension("45pt", {}))) < 1e-9);
});

test("pgfplots explicit middle axes without enlargelimits use native 45pt plot-box reserve", () => {
  const geometry = createAxisGeometry(
    { "axis x line": "middle", "axis y line": "middle", width: "14cm", height: "8cm" },
    { xMin: 5, xMax: 100, yMin: 0, yMax: 350 }
  );
  const expectedReserve = parseDimension("45pt", {});

  assert.ok(Math.abs(geometry.width - (14 - expectedReserve)) < 0.02, `expected width near native 45pt reserve, got ${geometry.width}cm`);
  assert.ok(Math.abs(geometry.height - (8 - expectedReserve)) < 0.02, `expected height near native 45pt reserve, got ${geometry.height}cm`);
});

test("pgfplots default boxed axis does not inflate the SVG bbox beyond tikztosvg baseline", () => {
  const source = String.raw`\documentclass[tikz]{standalone}
\usepackage{pgfplots}
\pgfplotsset{compat=newest}
\begin{document}
\begin{tikzpicture}
  \begin{axis}[xmin=0,xmax=5,ymin=0,ymax=5]
    \addplot[mark=none] coordinates {(0,2) (5,2)};
  \end{axis}
\end{tikzpicture}
\end{document}`;
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.ok(size.width >= 211.5 && size.width <= 212.3, `expected width close to tikztosvg 211.9pt, got ${size.width}pt`);
  assert.ok(size.height >= 180.8 && size.height <= 181.6, `expected height close to tikztosvg 181.18pt, got ${size.height}pt`);
});

test("pgfplots default middle axes preserve tikztosvg plot-area scale", () => {
  const geometry = createAxisGeometry(
    { "axis x line": "middle", "axis y line": "middle" },
    { xMin: -2, xMax: 2, yMin: -2, yMax: 2 }
  );

  assert.ok(geometry.width >= 6.8 && geometry.width <= 6.86, `expected native plot width near 6.83cm, got ${geometry.width}cm`);
  assert.ok(geometry.height >= 5.64 && geometry.height <= 5.7, `expected native plot height near 5.67cm, got ${geometry.height}cm`);
});

test("pgfplots fixture axis-middle-lines keeps native bbox close to tikztosvg", () => {
  const source = readFileSync("test/fixtures/examples/pgfplots/axis-middle-lines.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.ok(size.width >= 209.3 && size.width <= 210.2, `expected width close to tikztosvg 209.76pt, got ${size.width}pt`);
  assert.ok(size.height >= 174.4 && size.height <= 175.3, `expected height close to tikztosvg 174.87pt, got ${size.height}pt`);
});

test("pgfplots compact non-enlarged middle axes use integer tick density", () => {
  const source = readFileSync("test/fixtures/examples/pgfplots/axis-middle-lines.tex", "utf8");
  let observed = null;
  expandPgfplotsAxes(source, [], {}, {}, (axisOptions, body, options) => {
    const addplots = parseAddplots(body, options, []);
    const ranges = computeAxisRanges(axisOptions, addplots);
    const geometry = createAxisGeometry(axisOptions, ranges);
    const commands = renderAxisTicks(axisOptions, addplots, ranges, geometry);
    observed = {
      xLabels: commands
        .filter((command) => isTickLabel(command, { anchor: "north" }))
        .map((command) => command.match(/\{([^{}]*)\};$/)?.[1])
        .filter(Boolean),
      yLabels: commands
        .filter((command) => isTickLabel(command, { anchor: "east" }))
        .map((command) => command.match(/\{([^{}]*)\};$/)?.[1])
        .filter(Boolean)
    };
    return "";
  });

  assert.deepEqual(observed, {
    xLabels: ["−2", "−1", "1", "2"],
    yLabels: ["−2", "−1", "1", "2"]
  });
});

test("pgfplots compact middle x tick count floor requires an enlarged x transform", () => {
  const axisOptions = { "axis x line": "middle", "axis y line": "middle" };
  const unchangedGeometry = {
    width: 5.5,
    transformRanges: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 }
  };
  const enlargedGeometry = {
    ...unchangedGeometry,
    transformRanges: { xMin: -2.4, xMax: 2.4, yMin: -2, yMax: 2 }
  };
  const roundoffOnlyGeometry = {
    ...unchangedGeometry,
    transformRanges: { xMin: -2 - 1e-12, xMax: 2 + 1e-12, yMin: -2, yMax: 2 }
  };

  assert.equal(axisAutoMajorTickCountForOptions(axisOptions, "x", -2, 2, unchangedGeometry, 7), 5);
  assert.equal(axisAutoMajorTickCountForOptions(axisOptions, "x", -2, 2, roundoffOnlyGeometry, 7), 5);
  assert.equal(axisAutoMajorTickCountForOptions(axisOptions, "x", -2, 2, enlargedGeometry, 7), 7);
});

test("pgfplots compact middle x tick floor never activates for a zero raw span", () => {
  const axisOptions = { "axis x line": "middle", "axis y line": "middle" };
  const geometry = {
    width: 5.5,
    transformRanges: { xMin: 1.9, xMax: 2.1, yMin: -2, yMax: 2 }
  };

  assert.equal(axisAutoMajorTickCountForOptions(axisOptions, "x", 2, 2, geometry, 7), 5);
});

test("pgfplots compact middle x enlargement detection uses the span-relative tolerance boundary", () => {
  const axisOptions = { "axis x line": "middle", "axis y line": "middle" };
  const belowToleranceGeometry = {
    width: 5.5,
    transformRanges: { xMin: -3.9e-6, xMax: 4, yMin: -2, yMax: 2 }
  };
  const aboveToleranceGeometry = {
    width: 5.5,
    transformRanges: { xMin: -4.1e-6, xMax: 4, yMin: -2, yMax: 2 }
  };

  assert.equal(axisAutoMajorTickCountForOptions(axisOptions, "x", 0, 4, belowToleranceGeometry, 7), 5);
  assert.equal(axisAutoMajorTickCountForOptions(axisOptions, "x", 0, 4, aboveToleranceGeometry, 7), 7);
});

test("pgfplots compact middle x enlargement detection accepts either expanded endpoint", () => {
  const axisOptions = { "axis x line": "middle", "axis y line": "middle" };
  const lowerOnlyGeometry = {
    width: 5.5,
    transformRanges: { xMin: -0.4, xMax: 4, yMin: -2, yMax: 2 }
  };
  const upperOnlyGeometry = {
    width: 5.5,
    transformRanges: { xMin: 0, xMax: 4.4, yMin: -2, yMax: 2 }
  };

  assert.equal(axisAutoMajorTickCountForOptions(axisOptions, "x", 0, 4, lowerOnlyGeometry, 7), 7);
  assert.equal(axisAutoMajorTickCountForOptions(axisOptions, "x", 0, 4, upperOnlyGeometry, 7), 7);
});

test("pgfplots compact middle x enlargement detection is independent of coordinate origin", () => {
  const axisOptions = { "axis x line": "middle", "axis y line": "middle" };
  const rawMin = 1e9;
  const rawMax = rawMin + 4;
  const ulpNoise = Number.EPSILON * rawMax * 2;
  const genuinelyEnlargedGeometry = {
    width: 5.5,
    transformRanges: { xMin: rawMin - 0.4, xMax: rawMax + 0.4 }
  };
  const roundoffOnlyGeometry = {
    width: 5.5,
    transformRanges: { xMin: rawMin - ulpNoise, xMax: rawMax + ulpNoise }
  };

  assert.equal(axisAutoMajorTickCountForOptions(axisOptions, "x", rawMin, rawMax, genuinelyEnlargedGeometry, 7), 7);
  assert.equal(axisAutoMajorTickCountForOptions(axisOptions, "x", rawMin, rawMax, roundoffOnlyGeometry, 7), 5);
});

test("pgfplots compact middle x enlargement detection follows tiny interval span", () => {
  const axisOptions = { "axis x line": "middle", "axis y line": "middle" };
  const rawMin = 0;
  const rawMax = 1e-15;
  const geometry = {
    width: 5.5,
    transformRanges: { xMin: -1e-16, xMax: 1.1e-15 }
  };

  assert.equal(axisAutoMajorTickCountForOptions(axisOptions, "x", rawMin, rawMax, geometry, 7), 7);
});

test("pgfplots compact middle x enlargement detection ignores a large coordinate origin", () => {
  const axisOptions = { "axis x line": "middle", "axis y line": "middle" };
  const rawMin = 1e15;
  const rawMax = rawMin + 4;
  const geometry = {
    width: 5.5,
    transformRanges: { xMin: rawMin - 0.4, xMax: rawMax + 0.4 }
  };

  assert.equal(axisAutoMajorTickCountForOptions(axisOptions, "x", rawMin, rawMax, geometry, 7), 7);
});

test("pgfplots y-only enlargement does not activate the compact middle x tick floor", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    "enlarge y limits": "true"
  };
  const geometry = {
    width: 5.5,
    transformRanges: { xMin: -2, xMax: 2, yMin: -2.4, yMax: 2.4 }
  };

  assert.equal(axisAutoMajorTickCountForOptions(axisOptions, "x", -2, 2, geometry, 7), 5);
});

test("pgfplots compact middle major grid follows corrected automatic tick density", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    grid: "major",
    xmin: "-2",
    xmax: "2",
    ymin: "-2",
    ymax: "2"
  };
  const ranges = { xMin: -2, xMax: 2, yMin: -2, yMax: 2 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const tickCommands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const gridCommands = renderAxisGrid(axisOptions, [], ranges, geometry);
  const xLabelValues = tickCommands
    .filter((command) => isTickLabel(command, { anchor: "north" }))
    .map((command) => command.match(/\{([^{}]*)\};$/)?.[1])
    .filter(Boolean);
  const expectedXGridCoordinates = [-2, -1, 1, 2].map((x) => testNumber(geometry.mapPoint({ x, y: 0 }).x));
  const xGridCoordinates = gridCommands
    .filter((command) => command.endsWith(`,${testNumber(geometry.height)});`))
    .map((command) => command.match(/\] \(([^,]+),0\) --/)?.[1])
    .filter(Boolean);

  assert.deepEqual(xLabelValues, ["−2", "−1", "1", "2"]);
  assert.deepEqual(xGridCoordinates, expectedXGridCoordinates);
});

test("pgfplots hides explicit ticks obscured by crossing middle axes unless disabled", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    xmin: "0",
    xmax: "24",
    ymin: "0",
    ymax: "24",
    xtick: "{0,2,...,24}",
    ytick: "{0,2,...,24}",
    "tick align": "outside"
  };
  const ranges = { xMin: 0, xMax: 24, yMin: 0, yMax: 24 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const xLabels = commands.filter((command) => isTickLabel(command, { anchor: "north" }));
  const yLabels = commands.filter((command) => isTickLabel(command, { anchor: "east" }));

  assert.equal(xLabels.some((command) => /\{0\};$/.test(command)), false);
  assert.equal(yLabels.some((command) => /\{0\};$/.test(command)), false);
  assert.equal(xLabels.some((command) => /\{2\};$/.test(command)), true);
  assert.equal(yLabels.some((command) => /\{2\};$/.test(command)), true);

  const framedGeometry = createAxisGeometry(
    { ...axisOptions, width: "8cm", height: "8cm", enlargelimits: "false" },
    ranges
  );
  assert.ok(
    framedGeometry.margin.left >= 0.73 && framedGeometry.margin.left <= 0.75,
    `expected the left frame reserve to follow the widest two-digit y tick, got ${framedGeometry.margin.left}cm`
  );
  assert.ok(
    framedGeometry.margin.right >= 0.28 && framedGeometry.margin.right <= 0.3,
    `expected the right frame reserve to follow the final x tick label, got ${framedGeometry.margin.right}cm`
  );

  const visibleOptions = {
    ...axisOptions,
    "hide obscured x ticks": "false",
    "hide obscured y ticks": "false"
  };
  const visibleCommands = renderAxisTicks(visibleOptions, [], ranges, createAxisGeometry(visibleOptions, ranges));
  assert.equal(visibleCommands.filter((command) => isTickLabel(command, { anchor: "north" })).some((command) => /\{0\};$/.test(command)), true);
  assert.equal(visibleCommands.filter((command) => isTickLabel(command, { anchor: "east" })).some((command) => /\{0\};$/.test(command)), true);
});

test("pgfplots dst-start fixture matches native boundary ticks and document width", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/dst-start.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);
  const tickLabels = result.ir.items
    .filter((item) => item.type === "textNode" && /^\d+$/.test(String(item.text || "")))
    .map((item) => String(item.text || ""));

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.ok(size.width >= 210.8 && size.width <= 211.5, `expected width close to tikztosvg 211.29pt, got ${size.width}pt`);
  assert.ok(size.height >= 204.8 && size.height <= 206.2, `expected height close to tikztosvg 205.98pt, got ${size.height}pt`);
  assert.equal(tickLabels.includes("0"), false, "crossing axes should obscure the explicit origin ticks");
  assert.ok(tickLabels.includes("2") && tickLabels.includes("24"), `expected visible 2..24 tick labels, got ${tickLabels.join(",")}`);
});

test("pgfplots automatic major ticks honor the native 35pt maximum spacing", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    grid: "major",
    width: "11.5cm",
    height: "6.5cm",
    xmin: "-105.5",
    xmax: "105.5",
    ymin: "-120.5",
    ymax: "105.5"
  };
  const ranges = { xMin: -105.5, xMax: 105.5, yMin: -120.5, yMax: 105.5 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const tickCommands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const xLabelValues = tickCommands
    .filter((command) => isTickLabel(command, { anchor: "north" }))
    .map((command) => command.match(/\{([^{}]*)\};$/)?.[1])
    .filter(Boolean);

  assert.deepEqual(xLabelValues, ["−100", "−80", "−60", "−40", "−20", "20", "40", "60", "80", "100"]);
});

test("pgfplots split middle axes keep native default bbox close to tikztosvg", () => {
  const source = String.raw`\documentclass[varwidth=true, border=2pt]{standalone}
\usepackage{pgfplots}
\usepackage{tikz}
\begin{document}
\begin{tikzpicture}
  \begin{axis}[
    axis x line=middle,
    axis y line=middle,
    grid=major,
    grid style={dashed, gray!30},
    xmin=-1,
    xmax=6,
    ymin=-0.25,
    ymax=2.25,
    xlabel=$x$,
    ylabel=$y$,
    tick align=outside,
    minor tick num=-3,
    enlargelimits=true]
    \addplot[domain=0:1, red, thick,samples=20] {0.5*x*x};
    \addplot[domain=1:2, green, thick,samples=20] {x-0.5};
    \addplot[domain=2:3, blue, thick,samples=100] {-0.5*(x-2)*(x-2)+x-0.5};
    \addplot[domain=3:5, purple, thick,samples=20] {5-x};
    \addplot[domain=5:7, orange, thick,samples=3] {0};
    \addplot[domain=-3:0, orange, thick,samples=3] {0};
  \end{axis}
\end{tikzpicture}
\end{document}`;
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.ok(size.width >= 194.0 && size.width <= 195.6, `expected width close to tikztosvg 194.68pt, got ${size.width}pt`);
  assert.ok(size.height >= 161.4 && size.height <= 162.2, `expected height close to tikztosvg 161.79pt, got ${size.height}pt`);
});

test("pgfplots explicit middle-axis width keeps chi-squared corpus bbox near tikztosvg", () => {
  const source = readFileSync("test/fixtures/implementation-examples/latex-examples-master/2d-chi-squared-pdf.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.ok(size.width >= 408.6 && size.width <= 410.3, `expected width close to tikztosvg 409.11pt, got ${size.width}pt`);
  // Browser SVG text metrics leave up to one raster row more descent than
  // tikztosvg's glyph-outline bbox for this title/tick combination.
  assert.ok(size.height >= 233.7 && size.height <= 235.2, `expected height close to tikztosvg 234.24pt, got ${size.height}pt`);
});

test("pgfplots explicit enlarged middle axes preserve the native 45pt inner plot reserve", () => {
  const geometry = createAxisGeometry(
    {
      width: "16cm",
      height: "9cm",
      "axis x line": "middle",
      "axis y line": "middle",
      enlargelimits: "true"
    },
    { xMin: -0.8, xMax: 8.8, yMin: -0.1, yMax: 1.1 }
  );
  const reserve = parseDimension("45pt", {});
  const margin = parseDimension("0.2pt", {});

  assert.ok(Math.abs(geometry.width - (16 - reserve)) < 1e-9);
  assert.ok(Math.abs(geometry.height - (9 - reserve)) < 1e-9);
  assert.deepEqual(geometry.margin, { left: margin, right: margin, top: margin, bottom: margin });
});

test("pgfplots restricted zero-bound middle axes preserve symmetric enlarge reserves", () => {
  const geometry = createAxisGeometry(
    {
      width: "16cm",
      height: "9cm",
      "axis x line": "middle",
      "axis y line": "middle",
      enlargelimits: "true",
      domain: "0.01:8",
      "restrict y to domain": "0:0.5"
    },
    { xMin: 0, xMax: 8, yMin: 0, yMax: 0.5 }
  );

  assert.deepEqual(geometry.transformRanges, {
    xMin: -0.789,
    xMax: 8.799,
    yMin: -0.05,
    yMax: 0.55,
    zMin: 0,
    zMax: 1
  });
});

test("pgfplots enlarged restricted middle axes choose chi-squared unit ticks from the transform range", () => {
  const axisOptions = {
    width: "16cm",
    height: "9cm",
    "axis x line": "middle",
    "axis y line": "middle",
    enlargelimits: "true",
    domain: "0.01:8",
    "restrict y to domain": "0:0.5"
  };
  const ranges = { xMin: 0, xMax: 8, yMin: 0, yMax: 0.5 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const labels = renderAxisTicks(axisOptions, [], ranges, geometry)
    .filter((command) => command.includes("axis tick label") && command.includes("anchor=north"));

  assert.ok(labels.some((command) => command.endsWith("{1};")), labels.join("\n"));
  assert.ok(labels.some((command) => command.endsWith("{8};")), labels.join("\n"));
  assert.ok(!labels.some((command) => command.endsWith("{0.5};")), labels.join("\n"));
});

test("pgfplots restricted zero-bound middle y axis uses the enlarged transform extent", () => {
  const axisOptions = {
    width: "16cm",
    height: "9cm",
    "axis x line": "middle",
    "axis y line": "middle",
    enlargelimits: "true",
    domain: "0.01:8",
    "restrict y to domain": "0:0.5"
  };
  const ranges = { xMin: 0, xMax: 8, yMin: 0, yMax: 0.5 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const lines = renderAxisLines(axisOptions, ranges, geometry);

  // The 45pt description reserve changes the axis length, but arrow paint
  // must not add another 0.2pt to the data-space endpoint (PGFPlots 5146-5163).
  const expectedY = testNumber(9 - parseDimension("45pt"));
  // Enlarge the data interval [.01, 8] by 10% on either side, then locate zero.
  const pad = (8 - .01) * .1;
  const expectedX = testNumber((16 - 45 * 2.54 / 72.27) * (pad - .01) / (8 - .01 + 2 * pad));
  assert.ok(lines.some((line) => line.includes(`(${expectedX},0) -- (${expectedX},${expectedY})`)), lines.join("\n"));
});

test("pgfplots light bulb fixture keeps its long y-label and legend inside the node-driven crop", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/2d-light-bulb.tex", "utf8");
  const fragment = source.split("\\begin{document}")[1].split("\\end{document}")[0];
  const options = { margin: 0, mathRenderer: "svg-text" };
  const result = tikzToSvg(fragment, options);
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.ok(Math.abs(size.width - 397.813) < 0.01, `expected a 397.813bp picture, got ${size.width}bp`);
  // MacTeX boxes two spaces after the body's color declarations outside the
  // picture. Removing the class border does not discard those spaces.
  const unbordered = svgDocumentSizePt(tikzToSvg(source, options).svg);
  const original = svgDocumentSizePt(tikzToSvg(source, { mathRenderer: "svg-text" }).svg);
  assert.ok(Math.abs(unbordered.width - 404.455) < 0.01);
  assert.ok(Math.abs(original.width - 408.440) < 0.01);
  assert.ok(Math.abs(original.height - 209.967) < 0.01);
  // A later tick align=outside must survive the inferred axis-lines alias.
  // Fresh pdflatex/tikztosvg measures 209.967bp including the 2pt border;
  // removing that border leaves 205.98bp, not the old centered-tick crop.
  assert.ok(Math.abs(size.height - 205.98) < 0.4, `expected native outside-tick height near 205.98pt, got ${size.height}pt`);
});

test("pgfplots explicit plain labels use physical CM boxes without width fitting", () => {
  const axisOptions = {
    width: "14cm",
    height: "8cm",
    "axis x line": "middle",
    "axis y line": "middle",
    xlabel: "Energy savings",
    ylabel: String.raw`Amortization time\\in h`,
    "y label style": "at={(-0.1,1.0)}"
  };
  const ranges = { xMin: 5, xMax: 100, yMin: 0, yMax: 350 };
  const commands = renderAxisLabels(axisOptions, ranges, createAxisGeometry(axisOptions, ranges));

  for (const command of commands) {
    const node = parseStatements(command)[0];
    assert.equal(node.options["tikzkit text width scale"], "1");
    assert.equal(node.options["tikzkit anchor text width scale"], undefined);
    assert.equal(node.options["tikzkit layout bbox"], true);
  }
});

test("pgfplots activation-functions fixture keeps explicit middle-axis bbox close to tikztosvg", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/activation-functions.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.ok(size.width >= 431.3 && size.width <= 432.6, `expected width close to tikztosvg 431.95pt, got ${size.width}pt`);
  assert.ok(size.height >= 194.8 && size.height <= 196.1, `expected height close to tikztosvg 195.41pt, got ${size.height}pt`);
});

test("pgfplots tickless middle axes keep only the native arrow paint bbox", () => {
  const source = readFileSync("test/fixtures/pgfplots-middle-axis-empty-ticks.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  // Local tikztosvg: 270.97pt x 56.57pt. The small tolerance is only for SVG
  // stroke/raster bounds, not a generic axis-label reserve.
  assert.ok(size.width >= 270.5 && size.width <= 271.2, `expected tickless middle-axis width close to 270.97pt, got ${size.width}pt`);
  assert.ok(size.height >= 56.3 && size.height <= 56.9, `expected tickless middle-axis height close to 56.57pt, got ${size.height}pt`);
});

test("pgfplots linear-functions omits unused middle-axis boundary reserves", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/linear-functions.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.ok(size.width >= 181.7 && size.width <= 183.1, `expected width close to tikztosvg 182.33pt, got ${size.width}pt`);
  assert.ok(size.height >= 181.7 && size.height <= 183.1, `expected height close to tikztosvg 182.34pt, got ${size.height}pt`);
});

test("pgfplots activation-functions keeps x and y labels attached to middle-axis tips", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/activation-functions.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const textNodes = result.ir.items.filter((item) => item.type === "textNode");
  const xLabel = textNodes.find((item) => item.text === "x");
  const yLabel = textNodes.find((item) => item.text === "y");

  assert.ok(xLabel, "expected xlabel node");
  assert.ok(yLabel, "expected ylabel node");
  assert.equal(xLabel.font?.sizePt, 10);
  assert.equal(yLabel.font?.sizePt, 10);
  assert.equal(xLabel.font?.family, "serif");
  assert.equal(yLabel.font?.family, "serif");
  assert.equal(xLabel.style?.textWidthScale, 1);
  assert.equal(yLabel.style?.textWidthScale, 1);
  assert.equal(xLabel.style?.textWidthScaleExplicit, true);
  assert.equal(yLabel.style?.textWidthScaleExplicit, true);
  assert.match(result.svg, /<text[^>]*>x<\/text>/);
  assert.match(result.svg, /<text[^>]*>y<\/text>/);
  // Local pgfplots-plain-label-metrics.tex, including TeX height/depth and
  // outer sep. PGF's fixed-point intersection anchors differ by up to .08pt
  // from exact endpoints; the independent browser gate is .35px at 3x.
  const texPtPerCm = 72.27 / 2.54;
  for (const [actual, expected] of [[xLabel.x, 404.14671], [xLabel.y, 66.57121],
    [yLabel.x, 211.34058], [yLabel.y, 176.00124]]) {
    assert.ok(Math.abs(actual * texPtPerCm - expected) < 0.1,
      `axis label center ${actual * texPtPerCm}pt differs from MacTeX ${expected}pt`);
  }
  assert.match(result.svg, /data-text-layout="cm-tex-box"/);
});

test("pgfplots activation-functions preserves the left edge of every legend formula in final IR and SVG", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/activation-functions.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0 });
  const rows = result.ir.items.filter(
    (item) => item.type === "textNode" && /\\varphi_[1-5]/.test(String(item.text || ""))
  );

  assert.equal(rows.length, 5);
  assert.ok(rows.every((row) => row.svgTextAnchor === "start"));
  assert.ok(rows.every((row) => Math.abs(row.svgTextX - rows[0].svgTextX) < 1e-9));

  const legendXs = nativeMathGroups(result.svg).filter(group => group.text.startsWith("φ")).map(group => group.x);
  assert.equal(legendXs.length, 5);
  assert.ok(legendXs.every((x) => Math.abs(x - legendXs[0]) < 1e-9));
});

test("pgfplots bias-variance keeps plain legend rows left aligned in final IR", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/bias-variance.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0 });
  const rows = result.ir.items.filter(
    (item) => item.type === "textNode" && ["training error", "validation"].includes(String(item.text || ""))
  );

  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => row.svgTextAnchor === "start"));
  assert.ok(rows.every((row) => Math.abs(row.svgTextX - rows[0].svgTextX) < 1e-9));
});

test("pgfplots trigonometric middle-axis bbox stays tight when y tick labels do not touch bounds", () => {
  const source = String.raw`\documentclass[varwidth=false, border=2pt]{standalone}
\usepackage{pgfplots}
\usepackage{tikz}
\begin{document}
\begin{tikzpicture}
  \begin{axis}[
    axis x line=middle,
    axis y line=middle,
    grid=major,
    width=16cm,
    height=8cm,
    grid style={dashed, gray!30},
    xmin=0,
    xmax=7,
    ymin=-1.1,
    ymax=1.1,
    xlabel=$x$,
    ylabel=$y$,
    xtick={0,pi/2,pi,1.5*pi,2*pi},
    xticklabels={0,$\frac{\pi}{2}$,$\pi$,$\frac{3 \cdot \pi}{2}$,$2 \pi$},
    legend cell align=left,
    legend pos=south east,
    legend style={draw=none},
    tick align=outside,
    enlargelimits=false]
    \addplot[domain=0:7, red, ultra thick,samples=200] {sin(deg(x))};
    \addplot[domain=0:7, blue, ultra thick,dotted,samples=200] {cos(deg(x))};
    \legend{$\sin(x)$, $\cos(x)$}
  \end{axis}
\end{tikzpicture}
\end{document}`;
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.ok(size.width >= 439.7 && size.width <= 441.2, `expected width close to tikztosvg 440.48pt, got ${size.width}pt`);
  assert.ok(size.height >= 181.6 && size.height <= 183.1, `expected height close to tikztosvg 182.34pt, got ${size.height}pt`);
});

test("pgfplots middle y auto ticks stay sparse for short positive ranges", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    grid: "major",
    "grid style": "dashed, gray!30",
    xmin: "-1",
    xmax: "6",
    ymin: "-0.25",
    ymax: "2.25",
    xlabel: "$x$",
    ylabel: "$y$",
    "tick align": "outside",
    "minor tick num": "-3",
    enlargelimits: "true"
  };
  const ranges = { xMin: -1, xMax: 6, yMin: -0.25, yMax: 2.25 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const yLabels = commands
    .filter((command) => isTickLabel(command, { anchor: "east" }))
    .map((command) => command.match(/\{([^{}]*)\};$/)?.[1])
    .filter(Boolean);
  const gridCommands = renderAxisGrid(axisOptions, [], ranges, geometry);
  const yGridLines = gridCommands.filter((command) => command.includes("] (0,") && command.includes(`-- (${testNumber(geometry.width)},`));
  const originY = testNumber(geometry.mapPoint({ x: 0, y: 0 }).y);

  assert.deepEqual(yLabels, ["1", "2"]);
  assert.equal(yGridLines.length, 2);
  assert.ok(!gridCommands.includes(String.raw`\draw[axis grid, black!25, line width=0.4pt, dashed, gray!30] (0,${originY}) -- (${testNumber(geometry.width)},${originY});`));
});

test("pgfplots middle y auto ticks keep fractional density for restricted pdf ranges", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    grid: "major",
    "grid style": "dashed, gray!30",
    width: "16cm",
    height: "9cm",
    "tick align": "outside",
    enlargelimits: "true"
  };
  const ranges = { xMin: -0.798999, xMax: 8.799, yMin: -0.05, yMax: 0.55 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const yLabels = commands
    .filter((command) => isTickLabel(command, { anchor: "east" }))
    .map((command) => command.match(/\{([^{}]*)\};$/)?.[1])
    .filter(Boolean);
  const gridCommands = renderAxisGrid(axisOptions, [], ranges, geometry);
  const yGridLines = gridCommands.filter((command) => /\] \(0,[^)]+\) -- \([0-9.]+,[^)]+\);$/.test(command));

  assert.deepEqual(yLabels, ["0.1", "0.2", "0.3", "0.4", "0.5"]);
  assert.equal(yGridLines.length, 5);
});

test("pgfplots tick distance normalization follows native nearest 1/2/5 thresholds", () => {
  assert.deepEqual(majorTickValues(0, 350, 6), [0, 50, 100, 150, 200, 250, 300, 350]);
});

test("pgfplots middle x auto ticks keep native horizontal spacing for wide numeric ranges", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    xmin: "-1",
    xmax: "6",
    ymin: "-0.25",
    ymax: "2.25"
  };
  const ranges = { xMin: -1, xMax: 6, yMin: -0.25, yMax: 2.25 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const xLabels = commands
    .filter((command) => isTickLabel(command, { anchor: "north" }))
    .map((command) => command.match(/\{([^{}]*)\};$/)?.[1])
    .filter(Boolean);

  // The native sparse-range probe uses unit x ticks, not two-unit ticks.
  assert.deepEqual(xLabels, ["−1", "1", "2", "3", "4", "5", "6"]);
});

test("pgfplots middle y auto ticks keep native half-step labels for activation ranges", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    width: "16cm",
    height: "8cm",
    ymin: "-1",
    ymax: "2",
    enlargelimits: "false",
    "y tick label style": "/pgf/number format/fixed,/pgf/number format/fixed zerofill,/pgf/number format/precision=1"
  };
  const ranges = { xMin: -2, xMax: 2, yMin: -1, yMax: 2 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const yLabels = commands
    .filter((command) => isTickLabel(command, { anchor: "east" }))
    .map((command) => command.match(/\{([^{}]*)\};$/)?.[1])
    .filter(Boolean);

  assert.ok(yLabels.includes("−0.5"), `expected native half-step y label −0.5, got ${yLabels.join(",")}`);
  assert.ok(yLabels.includes("0.5"), `expected native half-step y label 0.5, got ${yLabels.join(",")}`);
  assert.ok(yLabels.includes("1.5"), `expected native half-step y label 1.5, got ${yLabels.join(",")}`);
});

test("pgfplots middle axis auto major grid omits origin grid lines", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    grid: "major",
    "grid style": "dashed, gray!30",
    xmin: "-1",
    xmax: "6",
    ymin: "-0.25",
    ymax: "2.25"
  };
  const ranges = { xMin: -1, xMax: 6, yMin: -0.25, yMax: 2.25 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const gridCommands = renderAxisGrid(axisOptions, [], ranges, geometry);
  const xGridLines = gridCommands.filter((command) => command.includes(",0) -- (") && command.endsWith(`,${testNumber(geometry.height)});`));
  const yGridLines = gridCommands.filter((command) => command.includes("] (0,") && command.includes(`-- (${testNumber(geometry.width)},`));
  const origin = geometry.mapPoint({ x: 0, y: 0 });

  assert.equal(xGridLines.length, 7);
  assert.equal(yGridLines.length, 4);
  assert.ok(!gridCommands.includes(String.raw`\draw[axis grid, black!25, line width=0.4pt, dashed, gray!30] (${testNumber(origin.x)},0) -- (${testNumber(origin.x)},${testNumber(geometry.height)});`));
  assert.ok(!gridCommands.includes(String.raw`\draw[axis grid, black!25, line width=0.4pt, dashed, gray!30] (0,${testNumber(origin.y)}) -- (${testNumber(geometry.width)},${testNumber(origin.y)});`));
});

test("pgfplots minor tick num derives native-like automatic minor tick marks", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    xmin: "-1",
    xmax: "6",
    ymin: "-0.25",
    ymax: "2.25",
    "minor tick num": "-3"
  };
  const ranges = { xMin: -1, xMax: 6, yMin: -0.25, yMax: 2.25 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const minorTicks = commands.filter((command) => command.includes("axis minor tick"));
  // Native default plot dimensions are (240 - 45)pt by (207 - 45)pt;
  // derive the positions from that oracle, not the former fitted cm reserves.
  const width = parseDimension("195pt", {});
  const height = parseDimension("162pt", {});

  assert.ok(minorTicks.length >= 10, `expected automatic minor ticks from minor tick num, got ${minorTicks.length}`);
  assert.ok(minorTicks.includes(String.raw`\draw[axis minor tick, gray, line width=0.2pt] (${testNumber(width * 2 / 7)},${testNumber(height / 10 - 0.05)}) -- (${testNumber(width * 2 / 7)},${testNumber(height / 10 + 0.05)});`));
  assert.ok(minorTicks.includes(String.raw`\draw[axis minor tick, gray, line width=0.2pt] (${testNumber(width / 7 - 0.05)},${testNumber(height * 0.3)}) -- (${testNumber(width / 7 + 0.05)},${testNumber(height * 0.3)});`));
});

test("pgfplots middle axis ticks use native gray thin tick style", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    xmin: "-1",
    xmax: "6",
    ymin: "-0.25",
    ymax: "2.25",
    "minor tick num": "-3"
  };
  const ranges = { xMin: -1, xMax: 6, yMin: -0.25, yMax: 2.25 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);

  const width = parseDimension("195pt", {});
  const height = parseDimension("162pt", {});
  assert.ok(commands.includes(String.raw`\draw[axis tick, gray, line width=0.2pt] (${testNumber(width * 3 / 7)},${testNumber(height / 10 - 0.075)}) -- (${testNumber(width * 3 / 7)},${testNumber(height / 10 + 0.075)});`));
  assert.ok(commands.includes(String.raw`\draw[axis minor tick, gray, line width=0.2pt] (${testNumber(width * 2 / 7)},${testNumber(height / 10 - 0.05)}) -- (${testNumber(width * 2 / 7)},${testNumber(height / 10 + 0.05)});`));
});

test("pgfplots middle y axis label sits close to the axis tip without expanding bbox", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    xmin: "-1",
    xmax: "6",
    ymin: "-0.25",
    ymax: "2.25",
    xlabel: "$x$",
    ylabel: "$y$"
  };
  const ranges = { xMin: -1, xMax: 6, yMin: -0.25, yMax: 2.25 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisLabels(axisOptions, ranges, geometry);

  // MacTeX metrics.tex: 195pt x 162pt plot, origin at 1/7 of its width.
  assertLabelAnchor(commands, "$y$", "north west", [195 / 7, 162]);
});

test("pgfplots enlarged middle-axis labels use final transformed axis endpoints", () => {
  const partedAxisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    xmin: "-1",
    xmax: "6",
    ymin: "-0.25",
    ymax: "2.25",
    xlabel: "$x$",
    ylabel: "$y$",
    enlargelimits: "true"
  };
  const partedRanges = { xMin: -1, xMax: 6, yMin: -0.25, yMax: 2.25 };
  const partedGeometry = createAxisGeometry(partedAxisOptions, partedRanges);
  const partedCommands = renderAxisLabels(partedAxisOptions, partedRanges, partedGeometry);

  assert.deepEqual(partedGeometry.transformRanges, {
    xMin: -1.7,
    xMax: 6.7,
    yMin: -0.5,
    yMax: 2.5,
    zMin: 0,
    zMax: 1
  });
  // Native endpoint anchors use the final enlarged range and the 195/162pt
  // plot box, not text-center offsets or an extra allowance for arrow tips.
  assertLabelAnchor(partedCommands, "$x$", "south east", [195, 162 / 6]);
  assertLabelAnchor(partedCommands, "$y$", "north west", [195 * 1.7 / 8.4, 162]);

  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    xmin: "-1.5",
    xmax: "1.5",
    xlabel: "$x$",
    ylabel: "$y$",
    enlargelimits: "true"
  };
  const ranges = { xMin: -1.5, xMax: 1.5, yMin: 0, yMax: 2.475 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisLabels(axisOptions, ranges, geometry);

  assertLabelAnchor(commands, "$x$", "south east", [195, 162 / 12]);
  assertLabelAnchor(commands, "$y$", "north west", [195 / 2, 162]);

  const positiveAxisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    xmin: "1",
    xmax: "2",
    ymin: "3",
    ymax: "4",
    xlabel: "$x$",
    ylabel: "$y$",
    enlargelimits: "true"
  };
  const positiveRanges = { xMin: 1, xMax: 2, yMin: 3, yMax: 4 };
  const positiveGeometry = createAxisGeometry(positiveAxisOptions, positiveRanges);
  const positiveAxisLines = renderAxisLines(positiveAxisOptions, positiveRanges, positiveGeometry);
  const positiveCommands = renderAxisLabels(positiveAxisOptions, positiveRanges, positiveGeometry);

  assert.deepEqual(positiveGeometry.transformRanges, {
    xMin: 0.9,
    xMax: 2.1,
    yMin: 2.9,
    yMax: 4.1,
    zMin: 0,
    zMax: 1
  });
  assert.equal(positiveAxisLines.length, 2);
  assert.ok(positiveAxisLines.every(command => command.includes("(0,0)")));
  assertLabelAnchor(positiveCommands, "$x$", "south east", [195, 0]);
  assertLabelAnchor(positiveCommands, "$y$", "north west", [0, 162]);

  const styled = renderAxisLabels(
    { ...axisOptions, "xlabel style": "at={(0.25,0.75)},anchor=west" },
    ranges,
    geometry
  );
  assertLabelAnchor(styled, "$x$", "west", [195 * 0.25, 162 * 0.75]);

  const withoutTransformRanges = renderAxisLabels(
    { "axis x line": "middle", "axis y line": "middle", xlabel: "$x$", ylabel: "$y$" },
    { xMin: 0, xMax: 2, yMin: 0, yMax: 1 },
    {
      ...createAxisGeometry(
        { "scale only axis": true, width: "2cm", height: "1cm" },
        { xMin: 0, xMax: 2, yMin: 0, yMax: 1 }
      ),
      transformRanges: undefined
    }
  );
  assert.ok(withoutTransformRanges.some((command) => command.includes("{$x$};")));
  assert.ok(withoutTransformRanges.some((command) => command.includes("{$y$};")));
});

test("pgfplots axis label style at uses axis description coordinates", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    width: "14cm",
    height: "8cm",
    xmin: "5",
    xmax: "100",
    ymin: "0",
    ymax: "350",
    ylabel: String.raw`Amortization time\\in h`,
    "y label style": "at={(-0.1,1.0)}"
  };
  const ranges = { xMin: 5, xMax: 100, yMin: 0, yMax: 350 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisLabels(axisOptions, ranges, geometry);

  const [node] = parseStatements(commands.join("\n"));
  assert.equal(node.options.anchor, "north west");
  assert.equal(node.at, `${testNumber(-.1 * (14 - parseDimension("45pt")))},${testNumber(8 - parseDimension("45pt"))}`);
  assert.equal(node.text, "Amortization time in h");
});

test("pgfplots axis description cs label styles position and rotate bias-variance labels", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    width: "8cm",
    height: "8cm",
    xmin: "0",
    xmax: "2",
    ymin: "0",
    ymax: "2",
    ticks: "none",
    xlabel: "error",
    ylabel: "model complexity",
    "x label style": "at={(axis description cs:0.5,-0.05)},anchor=north",
    "y label style": "at={(axis description cs:-0.05,0.5)},anchor=south,rotate=90"
  };
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 2 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisLabels(axisOptions, ranges, geometry);
  const expectedPlotSize = 8 - parseDimension("45.68pt", {});
  const x = testNumber(geometry.origin.x + geometry.width * 0.5);
  const below = testNumber(geometry.origin.y - geometry.height * 0.05);
  const left = testNumber(geometry.origin.x - geometry.width * 0.05);
  const y = testNumber(geometry.origin.y + geometry.height * 0.5);

  assert.ok(Math.abs(geometry.width - expectedPlotSize) < 0.02, `expected native 45.68pt x reserve, got ${geometry.width}cm`);
  assert.ok(Math.abs(geometry.height - expectedPlotSize) < 0.02, `expected native 45.68pt y reserve, got ${geometry.height}cm`);

  assert.ok(
    commands.some((command) => command.includes(`anchor=north`) && command.includes(`at (${x},${below}) {error};`)),
    `expected x label at the horizontal center below the axis, got ${commands.join("\n")}`
  );
  assert.ok(
    commands.every((command) => parseStatements(command)[0].options["tikzkit text width scale"] === "1"),
    `expected physical native CM text boxes, got ${commands.join("\n")}`
  );
  assert.ok(
    commands.some(
      (command) =>
        command.includes("anchor=south") &&
        command.includes("rotate=90") &&
        command.includes(`at (${left},${y}) {model complexity};`)
    ),
    `expected rotated y label at the vertical center left of the axis, got ${commands.join("\n")}`
  );
});

test("pgfplots accepts braced rotation values from inherited label styles", () => {
  const axisOptions = {
    width: "8cm",
    height: "8cm",
    xmin: "0",
    xmax: "2",
    ymin: "0",
    ymax: "2",
    ylabel: "$f(x)$",
    "y label style": "at={(axis description cs:0,0.5)},anchor=south,rotate={90}"
  };
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 2 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisLabels(axisOptions, ranges, geometry);

  assert.ok(
    commands.some((command) => command.includes("anchor=south") && command.includes("rotate=180")),
    `expected braced rotation to append to the boxed ylabel's default 90 degrees, got ${commands.join("\n")}`
  );
});

test("pgfplots explicit axis-description labels own their native node bbox", () => {
  const axisOptions = {
    "axis lines": "middle",
    width: "13.5cm",
    height: "8.625cm",
    xmin: "0",
    xmax: "125",
    ymin: "0",
    ymax: "0.045",
    xtick: "{40,70,80}",
    ytick: "empty",
    xlabel: "$x$",
    ylabel: "$f(x)$",
    "x label style": "at={(axis description cs:0.5,0)},anchor=north,font=\\boldmath\\Large",
    "y label style": "at={(axis description cs:0,0.5)},anchor=south,rotate=90,font=\\boldmath\\Large"
  };
  const ranges = { xMin: 0, xMax: 125, yMin: 0, yMax: 0.045 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const labels = renderAxisLabels(axisOptions, ranges, geometry);
  const ticks = renderAxisTicks(axisOptions, [], ranges, geometry);

  assert.deepEqual(geometry.margin, { left: 0, right: 0, top: 0, bottom: 0 });
  assert.ok(labels.every((command) => command.includes("tikzkit layout bbox")), labels.join("\n"));
  assert.ok(
    ticks.filter((command) => command.includes("axis tick label")).every((command) => command.includes("tikzkit layout bbox")),
    ticks.join("\n")
  );
});

test("pgfplots axis labels degrade TeX line breaks to spaces unless alignment is requested", () => {
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    width: "14cm",
    height: "8cm",
    xmin: "5",
    xmax: "100",
    ymin: "0",
    ymax: "350",
    ylabel: String.raw`Amortization time\\in h`,
    "y label style": "at={(-0.1,1.0)}"
  };
  const ranges = { xMin: 5, xMax: 100, yMin: 0, yMax: 350 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisLabels(axisOptions, ranges, geometry);

  assert.equal(parseStatements(commands[0])[0].text, "Amortization time in h");
  const aligned = renderAxisLabels({ ...axisOptions, "y label style": "at={(-0.1,1.0)},align=center" }, ranges, geometry);
  assert.equal(parseStatements(aligned[0])[0].text, axisOptions.ylabel);
});

test("pgfplots tick lowering emits TikZ tick and label primitives from axis geometry", () => {
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 1 };
  const geometry = createAxisGeometry({ "scale only axis": true, width: "2cm", height: "1cm" }, ranges);
  const commands = renderAxisTicks({ xtick: "{0,2}", ytick: "{0,1}", "axis tick label font": "\\scriptsize" }, [], ranges, geometry);

  assert.ok(commands.some((command) => command === String.raw`\draw[axis tick, gray, line width=0.2pt] (0,0) -- (0,0.15);`));
  assert.ok(commands.some((command) => command === String.raw`\draw[axis tick, gray, line width=0.2pt] (2,0) -- (2,0.15);`));
  assert.ok(commands.some((command) => isTickLabel(command, { anchor: "north", font: String.raw`\scriptsize` }) && command.endsWith("{0};")));
  assert.ok(commands.some((command) => isTickLabel(command, { anchor: "east", font: String.raw`\scriptsize` }) && command.endsWith("{1};")));
  assert.deepEqual(renderAxisTicks({ ticks: "none" }, [], ranges, geometry), []);
});

test("pgfplots axis-level font is inherited by tick, label, and legend roles", () => {
  const axisOptions = {
    font: String.raw`\sansmath\sffamily`,
    xlabel: "n",
    ylabel: "m",
    xtick: "{0,1}",
    ytick: "{0,1}"
  };
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const labels = renderAxisLabels(axisOptions, ranges, geometry);
  const ticks = renderAxisTicks(axisOptions, [], ranges, geometry);

  assert.ok(labels.every((command) => command.includes(String.raw`font=\normalsize\sansmath\sffamily`)), labels.join("\n"));
  assert.ok(
    ticks.filter((command) => command.includes("axis tick label")).every((command) => command.includes(String.raw`font=\normalsize\sansmath\sffamily`)),
    ticks.join("\n")
  );
  assert.equal(legendFontOption(axisOptions), String.raw`font=\normalsize\sansmath\sffamily`);
});

test("pgfplots box ticklabel pos places labels on the requested upper sides", () => {
  const axisOptions = {
    "scale only axis": true,
    width: "2cm",
    height: "1cm",
    xtick: "{1}",
    ytick: "{0.5}",
    xticklabels: "{X}",
    yticklabels: "{Y}",
    "xticklabel pos": "top",
    "yticklabel pos": "right"
  };
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 1 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const xLabel = commands.find((command) => command.endsWith("{X};"));
  const yLabel = commands.find((command) => command.endsWith("{Y};"));
  const pointFromCommand = (command) => {
    const match = String(command || "").match(/\bat\s+\(([-\d.]+),([-\d.]+)\)/);
    return match ? { x: Number(match[1]), y: Number(match[2]) } : { x: NaN, y: NaN };
  };
  const top = geometry.mapPoint({ x: 1, y: ranges.yMax });
  const right = geometry.mapPoint({ x: ranges.xMax, y: 0.5 });
  const xPoint = pointFromCommand(xLabel);
  const yPoint = pointFromCommand(yLabel);

  assert.match(xLabel, /anchor=south/);
  assert.match(yLabel, /anchor=west/);
  assert.ok(xPoint.y >= top.y, `expected top tick label on or above y=${top.y}, got ${xLabel}`);
  assert.ok(Math.abs(yPoint.x - right.x) < 1e-6, `expected right tick label anchored on x=${right.x}, got ${yLabel}`);
});

test("pgfplots rotated box ticks use the native near-ticklabel normal alignment", () => {
  const axisOptions = {
    "scale only axis": true,
    width: "4cm",
    height: "2cm",
    xtick: "{1}",
    xticklabels: "{1946}",
    "x tick label style": "rotate=45,align=center"
  };
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 1 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const command = renderAxisTicks(axisOptions, [], ranges, geometry).find((item) => item.endsWith("{1946};"));

  assert.match(command, /anchor=near xticklabel/);
  const result = tikzToSvg(String.raw`\begin{tikzpicture}
    \node[anchor=near xticklabel,rotate=45] at (1,0) {1946};
  \end{tikzpicture}`);
  const label = result.ir.items.find((item) => item.type === "textNode" && item.text === "1946");
  assert.equal(label.x, 1);
  assert.ok(label.y < -0.35, `expected the rotated node boundary below its anchor, got y=${label.y}`);
});

test("pgfplots implicit middle-axis tick align centers major and minor ticks and label points", () => {
  const axisOptions = {
    "axis lines": "middle",
    width: "4cm",
    height: "4cm",
    xtick: "{1}",
    ytick: "{1}",
    xticklabels: "{X}",
    yticklabels: "{Y}",
    "x minor tick values": "{-0.5}",
    "y minor tick values": "{-0.5}"
  };
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const xBase = geometry.mapPoint({ x: 1, y: 0 });
  const yBase = geometry.mapPoint({ x: 0, y: 1 });
  const xMinorBase = geometry.mapPoint({ x: -0.5, y: 0 });
  const yMinorBase = geometry.mapPoint({ x: 0, y: -0.5 });

  assert.ok(commands.includes(String.raw`\draw[axis tick, gray, line width=0.2pt] (${testNumber(xBase.x)},${testNumber(xBase.y - 0.075)}) -- (${testNumber(xBase.x)},${testNumber(xBase.y + 0.075)});`));
  assert.ok(commands.includes(String.raw`\draw[axis tick, gray, line width=0.2pt] (${testNumber(yBase.x - 0.075)},${testNumber(yBase.y)}) -- (${testNumber(yBase.x + 0.075)},${testNumber(yBase.y)});`));
  assert.ok(commands.includes(String.raw`\draw[axis minor tick, gray, line width=0.2pt] (${testNumber(xMinorBase.x)},${testNumber(xMinorBase.y - 0.05)}) -- (${testNumber(xMinorBase.x)},${testNumber(xMinorBase.y + 0.05)});`));
  assert.ok(commands.includes(String.raw`\draw[axis minor tick, gray, line width=0.2pt] (${testNumber(yMinorBase.x - 0.05)},${testNumber(yMinorBase.y)}) -- (${testNumber(yMinorBase.x + 0.05)},${testNumber(yMinorBase.y)});`));

  const xLabel = commands.find((command) => command.endsWith("{X};"));
  const yLabel = commands.find((command) => command.endsWith("{Y};"));
  assert.ok(xLabel?.includes(`at (${testNumber(xBase.x)},${testNumber(xBase.y - 0.075)})`), xLabel);
  assert.ok(yLabel?.includes(`at (${testNumber(yBase.x - 0.075)},${testNumber(yBase.y)})`), yLabel);
  assert.match(xLabel, /font=\\normalsize/);
  assert.match(yLabel, /font=\\normalsize/);
  assert.doesNotMatch(xLabel, /inner sep=/);
  assert.doesNotMatch(yLabel, /inner sep=/);
});

test("pgfplots axis-lines style respects PGFKeys order when it resets tick alignment", () => {
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  const beforeAxisLines = {
    width: "4cm",
    height: "4cm",
    xtick: "{1}",
    xticklabels: "{X}",
    "tick align": "inside",
    "axis lines": "middle"
  };
  const afterAxisLines = {
    width: "4cm",
    height: "4cm",
    xtick: "{1}",
    xticklabels: "{X}",
    "axis lines": "middle",
    "tick align": "inside"
  };
  const centeredGeometry = createAxisGeometry(beforeAxisLines, ranges);
  const insideGeometry = createAxisGeometry(afterAxisLines, ranges);
  const centeredBase = centeredGeometry.mapPoint({ x: 1, y: 0 });
  const insideBase = insideGeometry.mapPoint({ x: 1, y: 0 });
  const centered = renderAxisTicks(beforeAxisLines, [], ranges, centeredGeometry);
  const inside = renderAxisTicks(afterAxisLines, [], ranges, insideGeometry);

  assert.ok(centered.includes(String.raw`\draw[axis tick, gray, line width=0.2pt] (${testNumber(centeredBase.x)},${testNumber(centeredBase.y - 0.075)}) -- (${testNumber(centeredBase.x)},${testNumber(centeredBase.y + 0.075)});`));
  assert.ok(inside.includes(String.raw`\draw[axis tick, gray, line width=0.2pt] (${testNumber(insideBase.x)},${testNumber(insideBase.y)}) -- (${testNumber(insideBase.x)},${testNumber(insideBase.y + 0.15)});`));
});

test("pgfplots native middle tick-label defaults do not widen boxed axes", () => {
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  const middleOptions = { "axis lines": "middle", width: "4cm", height: "4cm", xtick: "{1}", xticklabels: "{middle}" };
  const boxedOptions = { width: "4cm", height: "4cm", xtick: "{1}", xticklabels: "{boxed}" };
  const middleLabel = renderAxisTicks(middleOptions, [], ranges, createAxisGeometry(middleOptions, ranges)).find((command) =>
    command.endsWith("{middle};")
  );
  const boxedLabel = renderAxisTicks(boxedOptions, [], ranges, createAxisGeometry(boxedOptions, ranges)).find((command) =>
    command.endsWith("{boxed};")
  );

  assert.match(middleLabel, /font=\\normalsize/);
  assert.doesNotMatch(middleLabel, /inner sep=/);
  assert.match(boxedLabel, /font=\\normalsize/);
  assert.doesNotMatch(boxedLabel, /inner sep=/);
});

test("pgfplots named profiles apply native tick roles and explicit styles win", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1 };
  const geometry = createAxisGeometry({ width: "4cm", height: "3cm" }, ranges);
  const labelFor = (axisOptions, suffix) =>
    renderAxisTicks(
      { ...axisOptions, xtick: "{0}", ytick: "{1}", xticklabels: `{${suffix}X}`, yticklabels: `{${suffix}Y}` },
      [],
      ranges,
      geometry
    );

  assert.match(labelFor({ small: true }, "small").find((command) => command.endsWith("{smallX};")), /font=\\footnotesize/);
  assert.match(labelFor({ footnotesize: true }, "foot").find((command) => command.endsWith("{footX};")), /font=\\footnotesize/);
  assert.match(labelFor({ tiny: true }, "tiny").find((command) => command.endsWith("{tinyX};")), /font=\\tiny/);

  const explicit = labelFor(
    {
      small: true,
      "tick label style": String.raw`font=\large`,
      "x tick label style": String.raw`font=\tiny`
    },
    "explicit"
  );
  assert.match(explicit.find((command) => command.endsWith("{explicitX};")), /font=\\tiny/);
  assert.match(explicit.find((command) => command.endsWith("{explicitY};")), /font=\\large/);
});

test("pgfplots named profiles apply native 2d label and title roles", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1 };
  const geometry = createAxisGeometry({ width: "4cm", height: "3cm" }, ranges);
  const commands = renderAxisLabels(
    {
      footnotesize: true,
      xlabel: "$x$",
      ylabel: "$y$",
      title: "Title",
      "x label style": String.raw`font=\large`
    },
    ranges,
    geometry
  );

  assert.match(commands.find((command) => command.endsWith("{$x$};")), /font=\\large/);
  assert.match(commands.find((command) => command.endsWith("{$y$};")), /font=\\small/);
  assert.match(commands.find((command) => command.endsWith("{Title};")), /font=\\small/);
});

test("pgfplots title styles append native yshift and visual node options", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1 };
  const geometry = {
    origin: { x: 0, y: 0 },
    width: 4,
    height: 3,
    mapPoint: ({ x, y }) => ({ x: x * 4, y: y * 3 }),
    mapAxisDescriptionPoint: ({ x, y }) => ({ x: x * 4, y: y * 3 })
  };
  const command = renderAxisLabels(
    { title: "Title", "title style": String.raw`font=\bfseries,align=center,yshift=10pt` },
    ranges,
    geometry
  )[0];

  assert.match(command, /font=[^,]*\\bfseries/);
  assert.match(command, /align=center/);
  assert.match(command, /anchor=south/);
  assert.ok(command.includes(`at (2,${testNumber(3 + parseDimension("16pt"))})`));
});

test("pgfplots titles use the final enlarged transform box instead of the surveyed data edge", () => {
  const geometry = {
    origin: { x: 0, y: 0 },
    width: 4,
    height: 3,
    transformRanges: { xMin: -0.1, xMax: 1.1, yMin: -0.1, yMax: 1.1 },
    mapPoint: ({ x, y }) => ({ x, y }),
    mapAxisDescriptionPoint: ({ x, y }) => ({ x, y })
  };
  const command = renderAxisLabels({ title: "Title" }, { xMin: 0, xMax: 1, yMin: 0, yMax: 1 }, geometry)[0];

  assert.ok(command.includes(`at (0.5,${testNumber(1.1 + parseDimension("6pt"))})`));
});

test("pgfplots standard box axes subtract the native 45pt reserve on both dimensions", () => {
  const ranges = { xMin: 2012, xMax: 2023, yMin: 0, yMax: 20 };
  const geometry = createAxisGeometry({ width: "14cm", height: "9cm" }, ranges);

  assert.ok(Math.abs(geometry.width - (14 - parseDimension("45pt", {}))) < 1e-9);
  assert.ok(Math.abs(geometry.height - (9 - parseDimension("45pt", {}))) < 1e-9);
});

test("pgfplots no-align footnotesize ticks ignore line breaks as native TikZ does", () => {
  const result = tikzToSvg(String.raw`\begin{tikzpicture}
    \begin{axis}[
      xmin=0,xmax=1,ymin=0,ymax=1,
      xtick={0},xticklabels={2012\\2956},
      tick label style={font=\footnotesize}
    ]
    \end{axis}
  \end{tikzpicture}`);
  const index = result.ir.items.findIndex(item => item.type === "textNode" && item.text === "20122956");
  const tickBox = result.ir.items[index - 1];

  assert.ok(tickBox);
  assert.equal(tickBox.subtype, "node-layout");
  const points = tickBox.commands.filter(command => "x" in command);
  const xs = points.map(command => command.x), ys = points.map(command => command.y);
  // Independent native node probe includes .2pt outer sep on each side.
  assert.ok(Math.abs((Math.max(...xs) - Math.min(...xs)) * 72.27 / 2.54 - (41.06644 - 0.4)) < 0.002);
  assert.ok(Math.abs((Math.max(...ys) - Math.min(...ys)) * 72.27 / 2.54 - (12.2215 - 0.4)) < 0.002);
});

test("pgfplots 3d ticks, labels, titles, and colorbar ticks use role fonts", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const geometry = { mapPoint3d: ({ x, y, z }) => ({ x: x + y * 0.1, y: z + y * 0.2 }) };

  const tickCommands = renderAxis3DTicks({ tiny: true, xtick: "{0}", ytick: "{}", ztick: "{}" }, ranges, geometry);
  assert.match(tickCommands.find((command) => command.endsWith("{0};")), /font=\\tiny/);

  const labelCommands = renderAxisLabels3D(
    {
      tiny: true,
      xlabel: "$x$",
      title: "Title",
      "label style": String.raw`font=\small`,
      "title style": String.raw`font=\large`
    },
    ranges,
    geometry
  );
  assert.match(labelCommands.find((command) => command.endsWith("{$x$};")), /font=\\small/);
  assert.match(labelCommands.find((command) => command.endsWith("{Title};")), /font=\\large/);

  const colorbarCommands = renderAxis3DColorbar(
    {
      colorbar: true,
      tiny: true,
      "colorbar style": String.raw`{ytick={0,1},tick label style={font=\scriptsize}}`
    },
    ranges,
    geometry
  );
  assert.ok(colorbarCommands.filter((command) => command.includes("axis colorbar tick label")).every((command) => /font=\\scriptsize/.test(command)));
});

test("activation-functions public lowering keeps default PGFPlots text at normalsize", () => {
  const source = readFileSync(new URL("./fixtures/examples/latex-examples/activation-functions.tex", import.meta.url), "utf8");
  const result = tikzToSvg(source);
  const textNodes = result.ir.items.filter((item) => item.type === "textNode");

  assert.deepEqual(result.diagnostics, []);
  assert.ok(textNodes.length > 10);
  assert.ok(textNodes.every((item) => item.font?.sizePt === 10), textNodes.map((item) => `${item.text}:${item.font?.sizePt}`).join("\n"));
});

test("pgfplots middle-axis tick align applies native inside and outside offsets", () => {
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  for (const [align, startFactor, endFactor, labelFactor] of [
    ["inside", 0, 1, 0],
    ["outside", -1, 0, -1]
  ]) {
    const axisOptions = {
      "axis lines": "middle",
      width: "4cm",
      height: "4cm",
      xtick: "{1}",
      ytick: "{1}",
      xticklabels: "{X}",
      yticklabels: "{Y}",
      "x minor tick values": "{-0.5}",
      "y minor tick values": "{-0.5}",
      "tick align": align
    };
    const geometry = createAxisGeometry(axisOptions, ranges);
    const commands = renderAxisTicks(axisOptions, [], ranges, geometry);
    const xBase = geometry.mapPoint({ x: 1, y: 0 });
    const yBase = geometry.mapPoint({ x: 0, y: 1 });
    const xMinorBase = geometry.mapPoint({ x: -0.5, y: 0 });
    const yMinorBase = geometry.mapPoint({ x: 0, y: -0.5 });
    const xLabel = commands.find((command) => command.endsWith("{X};"));
    const yLabel = commands.find((command) => command.endsWith("{Y};"));

    assert.ok(commands.includes(String.raw`\draw[axis tick, gray, line width=0.2pt] (${testNumber(xBase.x)},${testNumber(xBase.y + startFactor * 0.15)}) -- (${testNumber(xBase.x)},${testNumber(xBase.y + endFactor * 0.15)});`), `${align} x tick: ${commands.join("\n")}`);
    assert.ok(commands.includes(String.raw`\draw[axis tick, gray, line width=0.2pt] (${testNumber(yBase.x + startFactor * 0.15)},${testNumber(yBase.y)}) -- (${testNumber(yBase.x + endFactor * 0.15)},${testNumber(yBase.y)});`), `${align} y tick: ${commands.join("\n")}`);
    assert.ok(commands.includes(String.raw`\draw[axis minor tick, gray, line width=0.2pt] (${testNumber(xMinorBase.x)},${testNumber(xMinorBase.y + startFactor * 0.1)}) -- (${testNumber(xMinorBase.x)},${testNumber(xMinorBase.y + endFactor * 0.1)});`), `${align} x minor tick: ${commands.join("\n")}`);
    assert.ok(commands.includes(String.raw`\draw[axis minor tick, gray, line width=0.2pt] (${testNumber(yMinorBase.x + startFactor * 0.1)},${testNumber(yMinorBase.y)}) -- (${testNumber(yMinorBase.x + endFactor * 0.1)},${testNumber(yMinorBase.y)});`), `${align} y minor tick: ${commands.join("\n")}`);
    assert.ok(xLabel?.includes(`at (${testNumber(xBase.x)},${testNumber(xBase.y + labelFactor * 0.15)})`), `${align} x label: ${xLabel}`);
    assert.ok(yLabel?.includes(`at (${testNumber(yBase.x + labelFactor * 0.15)},${testNumber(yBase.y)})`), `${align} y label: ${yLabel}`);
  }
});

test("pgfplots per-axis tick align overrides the common middle-axis alignment", () => {
  const axisOptions = {
    "axis lines": "middle",
    width: "4cm",
    height: "4cm",
    xtick: "{1}",
    ytick: "{1}",
    xticklabels: "{X}",
    yticklabels: "{Y}",
    "tick align": "outside",
    "xtick align": "inside",
    "ytick align": "center"
  };
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const xBase = geometry.mapPoint({ x: 1, y: 0 });
  const yBase = geometry.mapPoint({ x: 0, y: 1 });
  const xLabel = commands.find((command) => command.endsWith("{X};"));
  const yLabel = commands.find((command) => command.endsWith("{Y};"));

  assert.ok(commands.includes(String.raw`\draw[axis tick, gray, line width=0.2pt] (${testNumber(xBase.x)},${testNumber(xBase.y)}) -- (${testNumber(xBase.x)},${testNumber(xBase.y + 0.15)});`));
  assert.ok(commands.includes(String.raw`\draw[axis tick, gray, line width=0.2pt] (${testNumber(yBase.x - 0.075)},${testNumber(yBase.y)}) -- (${testNumber(yBase.x + 0.075)},${testNumber(yBase.y)});`));
  assert.ok(xLabel?.includes(`at (${testNumber(xBase.x)},${testNumber(xBase.y)})`), xLabel);
  assert.ok(yLabel?.includes(`at (${testNumber(yBase.x - 0.075)},${testNumber(yBase.y)})`), yLabel);
});

test("pgfplots middle-axis tick labels preserve explicit font inner sep and distance overrides", () => {
  const axisOptions = {
    "axis lines": "middle",
    width: "4cm",
    height: "4cm",
    xtick: "{1}",
    ytick: "none",
    xticklabels: "{kept}",
    "axis tick label font": "\\tiny",
    "axis tick label inner sep": "2pt",
    "x axis tick label distance": "0.4cm"
  };
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const xBase = geometry.mapPoint({ x: 1, y: 0 });
  const label = commands.find((command) => command.endsWith("{kept};"));

  assert.match(label, /font=\\tiny/);
  assert.match(label, /inner sep=2pt/);
  assert.ok(label?.includes(`at (${testNumber(xBase.x)},${testNumber(xBase.y - 0.4)})`), label);
});

test("pgfplots middle-axis tick labels accept an explicit zero distance", () => {
  const axisOptions = {
    "axis lines": "middle",
    width: "4cm",
    height: "4cm",
    xtick: "{1}",
    ytick: "{1}",
    xticklabels: "{X}",
    yticklabels: "{Y}",
    "tick align": "outside",
    "x axis tick label distance": "0pt",
    "y axis tick label distance": "0pt"
  };
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const xBase = geometry.mapPoint({ x: 1, y: 0 });
  const yBase = geometry.mapPoint({ x: 0, y: 1 });
  const xLabel = commands.find((command) => command.endsWith("{X};"));
  const yLabel = commands.find((command) => command.endsWith("{Y};"));

  assert.ok(xLabel?.includes(`at (${testNumber(xBase.x)},${testNumber(xBase.y)})`), xLabel);
  assert.ok(yLabel?.includes(`at (${testNumber(yBase.x)},${testNumber(yBase.y)})`), yLabel);

  for (const invalidDistance of ["-1pt", "not-a-distance"]) {
    const fallbackOptions = {
      ...axisOptions,
      ytick: "none",
      "x axis tick label distance": invalidDistance
    };
    const fallbackCommands = renderAxisTicks(fallbackOptions, [], ranges, createAxisGeometry(fallbackOptions, ranges));
    const fallbackLabel = fallbackCommands.find((command) => command.endsWith("{X};"));
    assert.ok(
      fallbackLabel?.includes(`at (${testNumber(xBase.x)},${testNumber(xBase.y - 0.15)})`),
      `${invalidDistance}: ${fallbackLabel}`
    );
  }
});

test("pgfplots middle-axis alignment keeps automatic origin suppression and tick text", () => {
  const axisOptions = { "axis lines": "middle", width: "4cm", height: "4cm" };
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const labels = commands.filter((command) => command.includes("axis tick label"));

  assert.ok(labels.some((command) => command.endsWith("{−1};")), labels.join("\n"));
  assert.ok(labels.some((command) => command.endsWith("{1};")), labels.join("\n"));
  assert.ok(!labels.some((command) => command.endsWith("{0};")), labels.join("\n"));
});

test("pgfplots tick lowering uses compact tick-label nodes after computing ticklabel cs offsets", () => {
  const axisOptions = { "axis lines": "middle", width: "4cm", height: "4cm", xtick: "{1}", xticklabels: "{A}" };
  const ranges = { xMin: 0, xMax: 4, yMin: -1, yMax: 1 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);
  const labelCommand = commands.find((command) => command.includes("{A};"));

  assert.ok(labelCommand, "expected lowered x tick label node");
  assert.ok(isTickLabel(labelCommand, { anchor: "north" }));
  assert.match(labelCommand, /font=\\normalsize/);
  assert.doesNotMatch(labelCommand, /inner sep=/);
  const result = tikzToSvg(String.raw`\begin{tikzpicture}
    \begin{axis}[axis lines=middle,width=4cm,height=4cm,xmin=0,xmax=4,
      ymin=-1,ymax=1,xtick={1},xticklabels={A}]\end{axis}\end{tikzpicture}`);
  assert.deepEqual(result.diagnostics, []);
  const tick = result.ir.items.find(item => item.type === "textNode" && item.text === "A");
  assert.ok(tick);
  assert.equal(tick.style.mathMode, undefined, "explicit A must stay upright literal text");
  const engine = createSvgTextEngine();
  const metrics = engine.measure({ text: tick.text, font: tick.font, ...tick.style });
  assert.equal(metrics.measurementKind, "cm-text-box");
  const svgUnitsPerTexPt = 100 * 2.54 / 72.27;
  // Independent literal-A hbox in pgfplots-native-tick-policy-metrics.tex.
  assert.ok(Math.abs(metrics.width / svgUnitsPerTexPt - 7.50002) < 0.001);
  assert.ok(Math.abs(metrics.baselineY / svgUnitsPerTexPt - 6.83331) < 0.001);
  const payload = engine.renderFromCache(metrics.cacheKey).body;
  assert.match(payload, /data-text-layout="cm-tex-box"/);
  assert.match(payload, /dominant-baseline="alphabetic"/);
  assert.match(payload, /font-family="TikZKitCMR10"[^>]*>A<\/text>/);
});

test("pgfplots middle axis auto ticks keep terminal boundary labels", () => {
  const axisOptions = {
    "axis lines": "middle",
    width: "16cm",
    height: "8cm",
    "x tick label style": "/pgf/number format/fixed,/pgf/number format/fixed zerofill,/pgf/number format/precision=1",
    "y tick label style": "/pgf/number format/fixed,/pgf/number format/fixed zerofill,/pgf/number format/precision=1"
  };
  const ranges = { xMin: -2, xMax: 2, yMin: -1, yMax: 2 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisTicks(axisOptions, [], ranges, geometry);

  assert.ok(commands.some((command) => command.includes(String.raw`\node[axis tick label,`) && command.includes("anchor=north") && command.endsWith("{2.0};")), "expected x terminal label");
  assert.ok(commands.some((command) => command.includes(String.raw`\node[axis tick label,`) && command.includes("anchor=east") && command.endsWith("{2.0};")), "expected y terminal label");
});

test("pgfplots boxed auto ticks keep terminal max tick labels", () => {
  const ranges = { xMin: 0, xMax: 5, yMin: 0, yMax: 5 };
  const geometry = createAxisGeometry({}, ranges);
  const commands = renderAxisTicks({}, [], ranges, geometry);

  assert.ok(commands.some((command) => isTickLabel(command, { anchor: "north" }) && command.endsWith("{5};")), "expected x max tick label");
  assert.ok(commands.some((command) => isTickLabel(command, { anchor: "east" }) && command.endsWith("{5};")), "expected y max tick label");
  assert.ok(commands.some((command) => command === String.raw`\draw[axis tick, gray, line width=0.2pt] (0,0) -- (0,0.15);`), "expected bottom ticks to use PGFPlots inside gray style");
  // Native default plot height is 162 TeX pt, not the old fitted 161.37pt.
  const top = parseDimension("162pt", {});
  assert.ok(commands.some((command) => command === String.raw`\draw[axis tick, gray, line width=0.2pt] (0,${testNumber(top)}) -- (0,${testNumber(top - 0.15)});`), "expected top ticks on box axis");
  const right = parseDimension("195pt");
  assert.ok(commands.some((command) => command === String.raw`\draw[axis tick, gray, line width=0.2pt] (${testNumber(right)},0) -- (${testNumber(right - .15)},0);`), "expected right ticks on box axis");
  assert.ok(commands.some((command) => command.includes("anchor=north") && command.includes("at (0,0) {0};")), "native boxed x labels anchor on the axis without a fitted baseline shift");
  assert.ok(commands.some((command) => command.includes("anchor=east") && command.includes("at (0,0) {0};")), "boxed y labels should place their node boundary on the axis");
});

test("pgfplots label lowering reserves complete default tick-label nodes", () => {
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 1 };
  const geometry = createAxisGeometry({ "scale only axis": true, width: "2cm", height: "1cm" }, ranges);
  const commands = renderAxisLabels(
    { xlabel: "$x$", ylabel: "$y$", title: "Title", "axis label font": "\\small" },
    ranges,
    geometry
  );

  // No compat level declared: PGFPlots' initial `compat/labels=pre 1.3`
  // installs `xlabel absolute` (below, yshift=-15pt) and `ylabel absolute`
  // (xshift=-35pt, rotate=90, centered).
  assert.ok(
    commands.includes(String.raw`\node[axis label, tikzkit layout bbox, anchor=north, font=\small] at (1,${testNumber(-parseDimension("15pt"))}) {$x$};`),
    commands.join("\n")
  );
  assert.ok(
    commands.includes(String.raw`\node[axis label, tikzkit layout bbox, anchor=center, font=\small, rotate=90] at (${testNumber(-parseDimension("35pt"))},0.5) {$y$};`),
    commands.join("\n")
  );
  assert.ok(
    commands.includes(String.raw`\node[axis label, tikzkit layout bbox, anchor=south] at (1,${testNumber(1 + parseDimension("6pt"))}) {Title};`),
    commands.join("\n")
  );

  // compat >= 1.3 installs `near ticks`: the label's near side sits on the
  // tick-label boundary (`ticklabel cs`), so the rotated y label anchors south.
  const nearTicks = renderAxisLabels(
    { xlabel: "$x$", ylabel: "$y$", "axis label font": "\\small", "pgfplots compat": "1.18" },
    ranges,
    geometry
  );
  assert.ok(
    nearTicks.includes(String.raw`\node[axis label, tikzkit layout bbox, anchor=north, font=\small] at (1,${testNumber(-parseDimension("13.1104pt"))}) {$x$};`),
    nearTicks.join("\n")
  );
  assert.ok(
    nearTicks.includes(String.raw`\node[axis label, tikzkit layout bbox, anchor=south, font=\small, rotate=90] at (${testNumber(-parseDimension("11.66666pt"))},0.5) {$y$};`),
    nearTicks.join("\n")
  );
});

test("pgfplots legend lowering owns legend box, samples, labels, and entry splitting", () => {
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 1 };
  const geometry = createAxisGeometry({ "scale only axis": true, width: "2cm", height: "1cm" }, ranges);
  const commands = renderLegendEntries(
    { "legend entries": "{$x$,{two, words}}", "legend pos": "south east", "legend style": "font=\\tiny" },
    ranges,
    geometry,
    [],
    [{ options: { blue: true, thick: true } }, { options: { dashed: true } }]
  );

  assert.deepEqual(splitLegendEntries("{$x$,{two, words}}"), ["$x$", "{two, words}"]);
  assert.equal(legendFontOption({}), "font=\\normalsize");
  assert.equal(legendFontOption({ "legend style": "font=\\tiny" }), "font=\\tiny");
  assert.ok(commands[0].startsWith(String.raw`\draw[axis legend box, draw=black, fill=white`));
  assert.ok(commands.some((command) => command.includes(String.raw`\draw[axis legend image, blue, thick]`)));
  assert.ok(commands.some((command) => command.includes(String.raw`\draw[axis legend image, red, dashed]`)));
  assert.ok(commands.some((command) => command.includes(String.raw`\node[axis legend, anchor=center, font=\tiny]`) && command.endsWith("{$x$};")));
});

test("pgfplots legend lowering honors draw and fill from legend style", () => {
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 1 };
  const geometry = createAxisGeometry({ "scale only axis": true, width: "2cm", height: "1cm" }, ranges);
  const commands = renderLegendEntries(
    { "legend entries": "{$x$}", "legend pos": "south east", "legend style": "draw=none,fill=none,font=\\scriptsize" },
    ranges,
    geometry,
    [],
    [{ options: { blue: true } }]
  );

  assert.ok(
    commands[0].startsWith(String.raw`\draw[axis legend box, draw=none, fill=none, line width=0.4pt]`),
    `expected legend style draw/fill to affect the legend box, got ${commands[0]}`
  );
  const node = parseTikz(commands.join("\n")).ast.pictures[0].statements.find(item => item.type === "node");
  assert.equal(node.options.anchor, "center");
  assert.equal(node.options.font, "\\scriptsize");
  assert.equal(node.options["tikzkit native math"], true);
});

test("pgfplots tiny pmatrix legends use native matrix rows and box dimensions", () => {
  const ranges = { xMin: -100, xMax: 100, yMin: -100, yMax: 100 };
  const geometry = createAxisGeometry({ width: "10cm", height: "10cm" }, ranges);
  const entries = [
    String.raw`$\begin{pmatrix}0\\0\end{pmatrix} + U$`,
    String.raw`$\begin{pmatrix}0\\12\end{pmatrix} + U$`,
    String.raw`$\begin{pmatrix}0\\-42\end{pmatrix} + U$`,
    String.raw`$\begin{pmatrix}0\\50\end{pmatrix} + U$`
  ];
  const commands = renderLegendEntries(
    { "legend pos": "north west", "legend cell align": "left", "legend style": "legend pos=north west,font=\\tiny" },
    ranges,
    geometry,
    entries,
    entries.map((_entry, index) => ({ options: { [["red", "blue", "purple", "lime"][index]]: true, thick: true } })),
    { mathExtension: "ams" }
  );

  const width = legendBoxWidthFromCommand(commands[0]);
  const height = legendBoxHeightFromCommand(commands[0]);
  const rowYs = commands.filter((command) => command.includes(String.raw`\node[axis legend`)).map(legendNodeYFromCommand);
  // SVG pt is bp (72/in); the lowered TikZ coordinates use TeX pt (72.27/in).
  // Native matrix anchors give 62.23669 TeX pt after removing outer sep.
  assert.ok(Math.abs(width * 28.45274 - 62.23669) < 0.004, `expected native pmatrix width, got ${width}cm`);
  assert.ok(height >= 1.91 && height <= 1.94, `expected native 1.926cm legend height, got ${height}cm`);
  assert.equal(rowYs.length, 4);
  for (let index = 0; index < rowYs.length - 1; index += 1) {
    assert.ok(
      Math.abs((rowYs[index] - rowYs[index + 1]) * 28.45274 - 12.75) <= 0.004,
      `expected native 12.75 TeX pt pmatrix row pitch, got ${(rowYs[index] - rowYs[index + 1]) * 28.45274}pt`
    );
  }
});

test("pgfplots legend lowering reserves native-like width for math-heavy entries", () => {
  const ranges = { xMin: -2, xMax: 2, yMin: -1, yMax: 2 };
  const geometry = createAxisGeometry(
    {
      width: "16cm",
      height: "8cm",
      "axis x line": "middle",
      "axis y line": "middle",
      enlargelimits: "false"
    },
    ranges
  );
  const entries = [
    String.raw`$\varphi_1(x)=\frac{1}{1+e^{-x}}$`,
    String.raw`$\varphi_2(x)=\tanh(x)$`,
    String.raw`$\varphi_3(x)=\max(0, x)$`,
    String.raw`$\varphi_4(x)=\log(e^x + 1)$`,
    String.raw`$\varphi_5(x)=\max(x, e^x - 1)$`
  ];
  const commands = renderLegendEntries(
    { "legend pos": "north west", "legend cell align": "{left}" },
    ranges,
    geometry,
    entries,
    entries.map((_entry, index) => ({ options: { "ultra thick": true }, index }))
  );

  const width = legendBoxWidthFromCommand(commands[0]);
  const height = legendBoxHeightFromCommand(commands[0]);
  // activation-functions uses ultra thick samples. Its 129.504bp SVG frame
  // corresponds to 129.98794 TeX pt, not a thin default-cycle sample.
  assert.ok(Math.abs(width * 28.45274 - 129.98794) < 0.004, `expected native formula legend width, got ${width}cm`);
  assert.ok(height >= 2.44 && height <= 2.48, `expected math-heavy legend height close to tikztosvg 2.46cm, got ${height}cm`);

  const rowYs = commands.filter(command => command.includes("axis legend image"))
    .map(command => Number(command.match(/\((-?[0-9.]+),(-?[0-9.]+)\)/)[2]));
  const rowCommands = commands.filter((command) => command.includes(String.raw`\node[axis legend`));
  const rowXs = rowCommands.map(legendNodeXFromCommand);
  const ptPerCm = 28.45274;
  assert.equal(rowYs.length, 5);
  assert.ok(rowCommands.every((command) => command.includes("anchor=west")), "expected legend cell align=left to use west anchors");
  assert.ok(rowXs.every((x) => Math.abs(x - rowXs[0]) < 1e-9), `expected every math row to share one left edge, got ${rowXs.join(", ")}`);
  assert.ok(Math.abs((rowYs[0] - rowYs[1]) * ptPerCm - 13.4742) <= 0.05, "expected the fraction row to use its taller TeX row box");
  for (let index = 1; index < rowYs.length - 1; index += 1) {
    assert.ok(Math.abs((rowYs[index] - rowYs[index + 1]) * ptPerCm - 13) <= 0.05, "expected ordinary legend rows to use PGFPlots' 13pt matrix row pitch");
  }
});

test("pgfplots compact function legends use native short-math matrix dimensions", () => {
  const ranges = { xMin: 0, xMax: Math.PI, yMin: -1, yMax: 1 };
  const axisOptions = {
    "axis x line": "middle",
    "axis y line": "middle",
    "enlarge x limits": "true",
    "enlarge y limits": "true",
    "legend style": "at={(0.2,0.37)}, anchor=north, fill=none"
  };
  const commands = renderLegendEntries(
    axisOptions,
    ranges,
    createAxisGeometry(axisOptions, ranges),
    [String.raw`$\cos x$`, String.raw`$x$`],
    [{ options: { blue: true, "very thick": true } }, { options: { red: true, "very thick": true } }]
  );
  const widthPt = legendBoxWidthFromCommand(commands[0]) * 28.45274;
  const heightPt = legendBoxHeightFromCommand(commands[0]) * 28.45274;

  assert.ok(Math.abs(widthPt - 48.86) <= 0.35, `expected native 48.86pt compact legend width, got ${widthPt}pt`);
  assert.ok(Math.abs(heightPt - 23.52) <= 0.15, `expected native 23.52pt compact legend height, got ${heightPt}pt`);
});

test("pgfplots legend cell alignment maps left, center, and right to native cell anchors", () => {
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 1 };
  const geometry = createAxisGeometry({ "scale only axis": true, width: "3cm", height: "2cm" }, ranges);
  const entries = [String.raw`$x$`, String.raw`$x^2+1$`];
  const render = (align) => renderLegendEntries(
    { "legend entries": entries.join(","), "legend pos": "north west", "legend cell align": `{${align}}` },
    ranges,
    geometry,
    [],
    [{ options: {} }, { options: {} }]
  ).filter((command) => command.includes(String.raw`\node[axis legend`));

  const left = render("left");
  const center = render("center");
  const right = render("right");
  assert.ok(left.every((command) => command.includes("anchor=west")));
  assert.ok(center.every((command) => command.includes("anchor=center")));
  assert.ok(right.every((command) => command.includes("anchor=east")));
  assert.ok(left.map(legendNodeXFromCommand).every((x) => x === legendNodeXFromCommand(left[0])));
  assert.ok(center.map(legendNodeXFromCommand).every((x) => x === legendNodeXFromCommand(center[0])));
  assert.ok(right.map(legendNodeXFromCommand).every((x) => x === legendNodeXFromCommand(right[0])));
  assert.ok(legendNodeXFromCommand(left[0]) < legendNodeXFromCommand(center[0]));
  assert.ok(legendNodeXFromCommand(center[0]) < legendNodeXFromCommand(right[0]));
});

test("pgfplots legend lowering reserves native-like width for long plain text entries", () => {
  const ranges = { xMin: 5, xMax: 100, yMin: 0, yMax: 350 };
  const axisOptions = {
    width: "14cm",
    height: "8cm",
    xmin: "5",
    xmax: "100",
    ymin: "0",
    ymax: "350",
    "axis x line": "middle",
    "axis y line": "middle",
    "legend pos": "north east",
    "legend cell align": "left"
  };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const entries = [
    "1.50 EUR and 0.30 EUR/kWh",
    "3.00 EUR and 0.30 EUR/kWh",
    "5.00 EUR and 0.30 EUR/kWh"
  ];
  const commands = renderLegendEntries(
    axisOptions,
    ranges,
    geometry,
    entries,
    entries.map((_entry, index) => ({ options: { "pgfplots plus": true }, index }))
  );

  const width = legendBoxWidthFromCommand(commands[0]);
  assert.ok(width >= 5.55 && width <= 5.75, `expected plain-text legend width close to tikztosvg 5.64cm, got ${width}cm`);
});

test("pgfplots legend lowering uses native-like sample line length", () => {
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 1 };
  const geometry = createAxisGeometry({ "scale only axis": true, width: "2cm", height: "1cm" }, ranges);
  const commands = renderLegendEntries(
    { "legend entries": "{$x$}", "legend pos": "north west" },
    ranges,
    geometry,
    [],
    [{ options: { blue: true, thick: true } }]
  );

  const width = legendSampleWidthFromCommand(commands[1]);
  assert.ok(width >= 0.59 && width <= 0.62, `expected legend sample line close to tikztosvg 0.598cm, got ${width}cm`);
});

test("pgfplots legend lowering uses native-like sample left inset", () => {
  const ranges = { xMin: 5, xMax: 100, yMin: 0, yMax: 350 };
  const axisOptions = {
    width: "14cm",
    height: "8cm",
    xmin: "5",
    xmax: "100",
    ymin: "0",
    ymax: "350",
    "axis x line": "middle",
    "axis y line": "middle",
    "legend pos": "north east",
    "legend cell align": "left"
  };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const entries = [
    "1.50 EUR and 0.30 EUR/kWh",
    "3.00 EUR and 0.30 EUR/kWh",
    "5.00 EUR and 0.30 EUR/kWh"
  ];
  const commands = renderLegendEntries(
    axisOptions,
    ranges,
    geometry,
    entries,
    entries.map((_entry, index) => ({ options: { "pgfplots plus": true }, index }))
  );

  const inset = legendSampleLeftInsetFromCommands(commands[0], commands[1]);
  assert.ok(inset >= 0.1 && inset <= 0.13, `expected sample inset close to tikztosvg 0.112cm, got ${inset}cm`);
});

test("pgfplots plain legends use native matrix padding and CMR10 kerning", () => {
  const commands = renderLegendEntries(
    { "legend entries": "{Wahlbeteiligung}", "legend pos": "north east" },
    {},
    { origin: { x: 0, y: 0 }, width: 8, height: 4 },
    [],
    [{ options: { blue: true, dashed: true, mark: "triangle*" } }]
  );
  const widthPt = legendBoxWidthFromCommand(commands[0]) * 28.45274;
  const insetPt = legendSampleLeftInsetFromCommands(commands[0], commands[1]) * 28.45274;

  assert.ok(Math.abs(widthPt - 98.33) <= 0.08, `expected native 98.33pt legend width, got ${widthPt}pt`);
  assert.ok(Math.abs(insetPt - 3.2) <= 0.03, `expected native 3.2pt sample inset, got ${insetPt}pt`);
});

test("pgfplots plot style helper preserves cycle colors and explicit style options", () => {
  assert.equal(selectPlotStyle({ "pgfplots plus": true, dashed: true }, 1), "red, dashed");
  assert.equal(selectPlotStyle({ draw: "black", "line width": "1pt", dotted: true }, 0), "draw=black, line width=1pt, dotted");
  assert.equal(selectPlotStyle({ "pgfplots explicit options": true, "ultra thick": true, dashed: true }, 0), "black, ultra thick, dashed");
  assert.equal(selectPlotStyle({ "pgfplots explicit options": true, semithick: true }, 0), "black, semithick");
});

test("pgfplots marks lowering owns mark decisions and TikZ mark primitives", () => {
  const r = parseDimension("2pt");
  assert.equal(shouldRenderPlotMarks({ mark: "none" }), false);
  assert.equal(shouldRenderPlotMarks({ "pgfplots plus": true, mark: "none" }), false);
  assert.equal(shouldRenderPlotMarks({ "only marks": true }), true);
  assert.equal(
    renderPlotMark({ x: 1, y: 2 }, { mark: "o", blue: true, "mark size": "2pt" }, 0),
    String.raw`\draw[axis mark, tikzkit quick path, draw=blue] (1,2) circle(${testNumber(r)});`
  );
  assert.equal(
    renderPlotMark({ x: 1, y: 2 }, { mark: "square*", red: true, "mark size": "2pt" }, 0),
    String.raw`\draw[axis mark, tikzkit quick path, draw=red, fill=red, fill opacity=1] (${testNumber(1 - r)},${testNumber(2 - r)}) -- (${testNumber(1 + r)},${testNumber(2 - r)}) -- (${testNumber(1 + r)},${testNumber(2 + r)}) -- (${testNumber(1 - r)},${testNumber(2 + r)}) -- cycle;`
  );
  assert.match(renderPlotMark({ x: 1, y: 2 }, { mark: "x", blue: true, "mark size": "1pt" }, 0), /axis mark, tikzkit quick path, draw=blue/);
});

test("pgfplots plot path lowering owns straight, const, smooth, gap, and draw decisions", () => {
  const points = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }];

  assert.equal(axisPlotPointChain(points, {}, {}), "(0,0) -- (1,1) -- (2,0)");
  assert.equal(axisPlotPointChain(points, { "const plot": true }, {}), "(0,0) -- (1,0) -- (1,1) -- (2,1) -- (2,0)");
  assert.match(axisPlotPointChain(points, {}, { smooth: true }), /\.\. controls/);
  const gap = parseDimension("1pt") / Math.SQRT2;
  assert.equal(axisPlotPointChain(points, {}, { "axis plot gap": "1pt" }),
    `(${testNumber(gap)},${testNumber(gap)}) -- (${testNumber(1 - gap)},${testNumber(1 - gap)}) (${testNumber(1 + gap)},${testNumber(1 - gap)}) -- (${testNumber(2 - gap)},${testNumber(gap)})`);
  assert.equal(shouldRenderAxisPlotPath({ "only marks": true }), false);
  assert.equal(shouldRenderAxisPlotPath({ draw: "none" }), false);
  assert.equal(shouldRenderAxisPlotPath({ draw: "none", "name path": "curve" }), true);
});

test("pgfplots bar and comb visualizers lower data points through axis geometry", () => {
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 2 };
  const geometry = createAxisGeometry({ "scale only axis": true, width: "2cm", height: "2cm" }, ranges);

  assert.equal(isAxisBarPlot({ ybar: true }, {}, "y"), true);
  assert.equal(isAxisCombPlot({}, { ycomb: true }, "y"), true);
  assert.deepEqual(renderAxisBars([{ x: 1, y: 2 }], { compat: "1.7", "bar width": 0.2 }, geometry, { blue: true }, 0, "y"), [
    String.raw`\draw[axis bar, fill=none, draw=blue] (0.9,0) -- (1.1,0) -- (1.1,2) -- (0.9,2) -- cycle;`
  ]);
  assert.deepEqual(renderAxisComb([{ x: 1, y: 2 }], {}, ranges, geometry, { red: true, thick: true }, 0, "y"), [
    String.raw`\draw[axis comb, red, thick] (1,0) -- (1,2);`
  ]);
});

test("pgfplots symbolic categories preserve TeX labels and map bars to category positions", () => {
  const parsed = parseAddplots(
    String.raw`\addplot[red,fill=red!15] coordinates {($x_1$,96) ($x_2$,126) ($x_{10}$,110)};`
  );
  const labels = symbolicCoordinateLabels(String.raw`{$x_1$,$x_2$,$x_{10}$}`);
  const normalized = normalizePgfplotsSymbolicCoordinates(parsed, {
    "symbolic x coords": String.raw`{$x_1$,$x_2$,$x_{10}$}`,
    xtick: "data"
  });

  assert.deepEqual(labels, [String.raw`$x_1$`, String.raw`$x_2$`, String.raw`$x_{10}$`]);
  assert.deepEqual(normalized.addplots[0].points.map((point) => point.x), [0, 1, 2]);
  assert.deepEqual(normalized.axisOptions["pgfplots symbolic x labels"], labels);
  assert.deepEqual(axisTickValues("data", "x", normalized.addplots), [0, 1, 2]);
});

test("pgfplots physical bar width and plot shift stay in canvas units", () => {
  const ranges = { xMin: 0, xMax: 14, yMin: 87_000, yMax: 130_000 };
  const geometry = createAxisGeometry({ "scale only axis": true, width: "7cm", height: "7cm" }, ranges);
  const [command] = renderAxisBars(
    [{ x: 0, y: 96_000 }],
    { "bar width": "7pt" },
    geometry,
    { red: true, fill: "red!15", shift: "(-1.5,0)" },
    0,
    "y",
    ranges
  );
  const points = [...command.matchAll(/\((-?[0-9.]+),(-?[0-9.]+)\)/g)].map((match) => ({ x: Number(match[1]), y: Number(match[2]) }));
  assert.equal(points.length, 4);
  assert.ok(Math.abs(points[1].x - points[0].x - parseDimension("7pt", {})) < 0.002);
  assert.ok(points.every((point) => point.y >= -1e-9 && point.y <= geometry.height + 1e-9));
  assert.match(command, /axis bar, fill=red!15, draw=red/);
});

test("pgfplots split y axes place ticks and colored labels on their requested sides", () => {
  const ranges = { xMin: 0, xMax: 14, yMin: 15, yMax: 50 };
  const geometry = createAxisGeometry({ "scale only axis": true, width: "7cm", height: "7cm" }, ranges);
  const tickCommands = renderAxisTicks(
    { "axis y line*": "right", "axis x line": "none", ytick: "{15,50}" },
    [],
    ranges,
    geometry
  );
  const yLabels = tickCommands.filter((command) => command.includes("axis tick label"));
  assert.equal(yLabels.length, 2);
  assert.ok(yLabels.every((command) => command.includes("anchor=west")));
  assert.ok(yLabels.every((command) => command.includes("at (7,")));
  assert.ok(!tickCommands.some((command) => /\{0\};$/.test(command)), "axis x line=none should suppress x ticks and labels");

  const labelCommands = renderAxisLabels(
    { ylabel: "weight", "ylabel style": "at={(1.25,0.5)},color=blue" },
    ranges,
    geometry
  );
  assert.equal(labelCommands.length, 1);
  assert.match(labelCommands[0], /text=blue/);
  assert.match(labelCommands[0], /rotate=90/);
});

test("pgfplots plot node lowering owns nodes near coords and inline plot labels", () => {
  const ranges = { xMin: 0, xMax: 2, yMin: 0, yMax: 2 };
  const geometry = createAxisGeometry({ "scale only axis": true, width: "2cm", height: "2cm" }, ranges);

  assert.deepEqual(renderNodesNearCoords({ options: {}, points: [{ x: 1, y: 2 }] }, { "nodes near coords": true }, geometry), [
    String.raw`\node[axis near coord, anchor=south, font=\scriptsize, text=blue] at (1,2.08) {2};`
  ]);
  assert.deepEqual(
    renderNodesNearCoords(
      { options: {}, points: [{ x: 1, y: 2 }] },
      { "nodes near coords": true, "every node near coord/.append style": "text=black" },
      geometry
    ),
    [String.raw`\node[axis near coord, anchor=south, font=\scriptsize, text=blue, text=black] at (1,2.08) {2};`]
  );
  assert.deepEqual(
    renderNodesNearCoords(
      { is3d: true, options: {}, points: [{ x: 1, y: 2, z: 3 }] },
      { "nodes near coords": true },
      {
        mapPoint: () => assert.fail("3d near-coordinate nodes must not use the 2d mapper"),
        mapPoint3d: ({ x, y, z }) => ({ x: x + y, y: z })
      }
    ),
    [String.raw`\node[axis near coord, anchor=south, font=\scriptsize, text=blue] at (3,3.08) {3};`]
  );
  assert.deepEqual(
    renderAxisPlotInlineNodes(
      [{ options: { pos: 0.5, right: true, xshift: "2pt", pin: "north:{peak}" }, text: "$f(x)$" }],
      [
        { x: 0, y: 0 },
        { x: 2, y: 0 }
      ],
      "blue"
    ),
    [
      String.raw`\draw[axis plot node connector, gray, thin] (1,0) -- (${testNumber(1 + parseDimension("2pt"))},0);`,
      String.raw`\node[axis plot node, anchor=west, text=blue, pin={north:{peak}}] at (${testNumber(1 + parseDimension("2pt"))},0) {$f(x)$};`
    ]
  );
});

test("pgfplots geometry owns axis sizing, origin, margins, and mapping", () => {
  const geometry = createAxisGeometry(
    { "scale only axis": true, width: "4cm", height: "2cm", at: "(1cm,2cm)" },
    { xMin: 0, xMax: 5, yMin: 0, yMax: 5 }
  );

  assert.equal(geometry.width, 4);
  assert.equal(geometry.height, 2);
  assert.deepEqual(geometry.origin, { x: 1, y: 2 });
  assert.deepEqual(geometry.mapPoint({ x: 5, y: 5 }), { x: 5, y: 4 });
  assert.equal(parseAxisDimension("1cm", 0), 1);
  assert.ok(Math.abs(parseAxisDimension(String.raw`0.8*\textwidth`, 0) - parseDimension("276pt", {})) < 1e-9);
  assert.deepEqual(parseAxisAt("{(2cm,3cm)}"), { x: 2, y: 3 });
});

test("pgfplots default enlarged middle-axis framing uses native TeX reserves", () => {
  const geometry = createAxisGeometry(
    {
      "axis x line": "middle",
      "axis y line": "middle",
      xmin: "-1",
      xmax: "6",
      ymin: "-0.25",
      ymax: "2.25",
      enlargelimits: "true"
    },
    { xMin: -1, xMax: 6, yMin: -0.25, yMax: 2.25 }
  );
  const autoYGeometry = createAxisGeometry(
    {
      "axis x line": "middle",
      "axis y line": "middle",
      xmin: "-1",
      xmax: "6",
      enlargelimits: "true"
    },
    { xMin: -1, xMax: 6, yMin: 0, yMax: 2.25 }
  );
  const reserve = parseDimension("45pt", {});
  const margin = parseDimension("0.2pt", {});

  assert.ok(Math.abs(geometry.width - (PGFPLOTS_DEFAULT_AXIS_WIDTH - reserve)) < 1e-9);
  assert.ok(Math.abs(geometry.height - (PGFPLOTS_DEFAULT_AXIS_HEIGHT - reserve)) < 1e-9);
  assert.deepEqual(geometry.margin, { left: margin, right: margin, top: margin, bottom: margin });
  assert.equal(autoYGeometry.margin.top, margin);
  assert.ok(autoYGeometry.margin.bottom > margin);
});

test("pgfplots default non-enlarged middle-axis framing uses native reserves", () => {
  const geometry = createAxisGeometry(
    { "axis x line": "middle", "axis y line": "middle" },
    { xMin: -1, xMax: 6, yMin: -0.25, yMax: 2.25 }
  );

  assert.equal(TIKZ_PGFPLOTS_DEFAULT_MIDDLE_AXIS_RESERVED_X, parseDimension("45pt", {}));
  assert.equal(TIKZ_PGFPLOTS_DEFAULT_MIDDLE_AXIS_RESERVED_Y, parseDimension("45pt", {}));
  assert.ok(Math.abs(geometry.width - (PGFPLOTS_DEFAULT_AXIS_WIDTH - TIKZ_PGFPLOTS_DEFAULT_MIDDLE_AXIS_RESERVED_X)) < 1e-9);
  assert.ok(Math.abs(geometry.height - (PGFPLOTS_DEFAULT_AXIS_HEIGHT - TIKZ_PGFPLOTS_DEFAULT_MIDDLE_AXIS_RESERVED_Y)) < 1e-9);
});

test("pgfplots partially explicit enlarged middle-axis framing preserves inferred reserves", () => {
  const axisOptions = { "axis x line": "middle", "axis y line": "middle", enlargelimits: "true" };
  const ranges = { xMin: -1, xMax: 6, yMin: -0.25, yMax: 2.25 };
  const widthOnlyGeometry = createAxisGeometry({ ...axisOptions, width: "10cm" }, ranges);
  const heightOnlyGeometry = createAxisGeometry({ ...axisOptions, height: "10cm" }, ranges);
  const expectedWidthOnlyHeight =
    (10 * PGFPLOTS_DEFAULT_AXIS_HEIGHT) / PGFPLOTS_DEFAULT_AXIS_WIDTH - TIKZ_PGFPLOTS_DEFAULT_MIDDLE_AXIS_RESERVED_Y;
  const expectedHeightOnlyWidth =
    (10 * PGFPLOTS_DEFAULT_AXIS_WIDTH) / PGFPLOTS_DEFAULT_AXIS_HEIGHT - TIKZ_PGFPLOTS_DEFAULT_MIDDLE_AXIS_RESERVED_X;

  assert.ok(
    Math.abs(widthOnlyGeometry.height - expectedWidthOnlyHeight) < 1e-9,
    `expected width-only inferred height ${expectedWidthOnlyHeight}cm, got ${widthOnlyGeometry.height}cm`
  );
  assert.ok(
    Math.abs(heightOnlyGeometry.width - expectedHeightOnlyWidth) < 1e-9,
    `expected height-only inferred width ${expectedHeightOnlyWidth}cm, got ${heightOnlyGeometry.width}cm`
  );
});

test("pgfplots geometry treats split axis x/y middle options as middle axes", () => {
  const geometry = createAxisGeometry(
    { width: "16cm", height: "8cm", "axis x line": "middle", "axis y line": "middle" },
    { xMin: -2, xMax: 2, yMin: -1, yMax: 2 }
  );
  const tightGeometry = createAxisGeometry(
    { width: "16cm", height: "8cm", "axis x line": "middle", "axis y line": "middle", ticks: "none" },
    { xMin: -2, xMax: 2, yMin: -1, yMax: 2 }
  );
  const expectedReserve = parseDimension("45pt", {});

  assert.ok(Math.abs(geometry.width - (16 - expectedReserve)) < 0.02, `expected split middle width to use native 45pt reserve, got ${geometry.width}cm`);
  assert.ok(Math.abs(geometry.height - (8 - expectedReserve)) < 0.02, `expected split middle height to use native 45pt reserve, got ${geometry.height}cm`);
  const common = createAxisGeometry(
    { width: "16cm", height: "8cm", "axis lines": "middle" },
    { xMin: -2, xMax: 2, yMin: -1, yMax: 2 }
  );
  assert.deepEqual(geometry.margin, common.margin);
  assert.ok(Math.abs(tightGeometry.width - (16 - expectedReserve)) < 0.02);
  assert.ok(Math.abs(tightGeometry.height - (8 - expectedReserve)) < 0.02);
  const source = readFileSync("test/fixtures/pgfplots-native-seams/tickless.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0 });
  const commonResult = tikzToSvg(source.replace("axis x line=middle,axis y line=middle", "axis lines=middle"), { margin: 0 });
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(svgDocumentSizePt(result.svg), svgDocumentSizePt(commonResult.svg));
  // The native probe includes only the 0.4pt stroke extent, no margin table.
  const size = svgDocumentSizePt(result.svg);
  assert.ok(Math.abs(size.width * 72.27 / 72 - 410.64170) < 0.06);
  assert.ok(Math.abs(size.height * 72.27 / 72 - 183.02024) < 0.06);
});

test("pgfplots bare axis-description label coordinates use node-driven bounds", () => {
  const geometry = createAxisGeometry(
    {
      width: "14cm",
      height: "8cm",
      "axis x line": "middle",
      "axis y line": "middle",
      ylabel: String.raw`Amortization time\\in h`,
      "y label style": "at={(-0.1,1.0)}"
    },
    { xMin: 5, xMax: 100, yMin: 0, yMax: 350 }
  );

  assert.deepEqual(geometry.margin, { left: 0, right: 0, top: 0, bottom: 0 });
});

test("pgfplots geometry preserves log-axis and 3D projection metadata", () => {
  const geometry = createAxisGeometry(
    { "scale only axis": true, width: "3cm", height: "3cm", xmode: "log", "pgfplots 3d surface": true },
    { xMin: 1, xMax: 100, yMin: 0, yMax: 10, zMin: 0, zMax: 5 }
  );

  assert.equal(geometry.xLog, true);
  assert.deepEqual(geometry.mapPoint({ x: 10, y: 5 }), { x: geometry.width / 2, y: geometry.height / 2 });
  // LOG FRAME in pgfplots-log-surface-metrics.tex includes native fixed-point rounding.
  assertNativeDimension(geometry.width, 85.34303);
  assertNativeDimension(geometry.height, 85.31383);
  assert.ok(Number.isFinite(geometry.mapPoint3d({ x: 10, y: 5, z: 2 }).x));
});

test("pgfplots perspective 3D geometry follows the native fixed-point basis without synthetic gutters", () => {
  const ranges = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -49, zMax: 151 };
  const geometry = createAxisGeometry(
    { "pgfplots 3d surface": true },
    ranges
  );

  assert.deepEqual(geometry.margin, { left: 0, right: 0, top: 0, bottom: 0 });
  // pgfplots-3d-scaling-metrics.tex, CASE default-fixed (TeX pt, not CSS pt).
  assertNativeDimension(geometry.width, 196.35010);
  assertNativeDimension(geometry.height, 162.57019);

  const origin = geometry.mapPoint3d({ x: ranges.xMin, y: ranges.yMin, z: ranges.zMin });
  const basis = (point) => {
    const mapped = geometry.mapPoint3d(point);
    return { x: mapped.x - origin.x, y: mapped.y - origin.y };
  };
  const vectors = [basis({ x: ranges.xMax, y: ranges.yMin, z: ranges.zMin }),
    basis({ x: ranges.xMin, y: ranges.yMax, z: ranges.zMin }),
    basis({ x: ranges.xMin, y: ranges.yMin, z: ranges.zMax })];
  for (const [i, [x, y]] of [[133.91113, -22.52197], [62.43896, 48.29407], [0, 91.75415]].entries()) {
    assertNativeDimension(vectors[i].x, x);
    assertNativeDimension(vectors[i].y, y);
  }
});

test("pgfplots explicit perspective 3D axes use the native projected box", () => {
  const geometry = createAxisGeometry(
    { width: "15cm", view: "{45}{45}", "pgfplots 3d surface": true },
    { xMin: -90, xMax: 90, yMin: -90, yMax: 90, zMin: -4, zMax: 4 }
  );

  assert.deepEqual(geometry.margin, { left: 0, right: 0, top: 0, bottom: 0 });
  assertNativeDimension(geometry.width, 377.43530);
  assertNativeDimension(geometry.height, 321.05713);
});

test("pgfplots scaled 3D z ticks rely on their measured label bbox instead of an extra top reserve", () => {
  const ranges = { xMin: 1.5, xMax: 6, yMin: 2e7, yMax: 1e9, zMin: 0, zMax: 4e10 };
  const geometry = createAxisGeometry(
    { width: "15cm", view: "{10}{15}", ymode: "log", "pgfplots 3d surface": true },
    ranges
  );

  assert.equal(geometry.margin.top, 0);
  const bounds = renderAxisBounds(geometry);
  const top = Math.max(...[...bounds.matchAll(/,(-?[0-9.]+)\)/g)].map((match) => Number(match[1])));
  const projectedTop = Math.max(
    ...[
      { x: ranges.xMin, y: ranges.yMin, z: ranges.zMax },
      { x: ranges.xMax, y: ranges.yMin, z: ranges.zMax },
      { x: ranges.xMin, y: ranges.yMax, z: ranges.zMax },
      { x: ranges.xMax, y: ranges.yMax, z: ranges.zMax }
    ].map((point) => geometry.mapPoint3d(point).y)
  );

  assert.ok(Math.abs(top - projectedTop) < 0.001, `expected no synthetic top gutter, got bounds=${bounds}`);
});

test("pgfplots default surf keeps x/y tight and auto-enlarges inferred z limits", () => {
  const surface = {
    type: "function",
    is3d: true,
    options: { surf: true },
    expression: "-(x*x/16+y*y/4-1)"
  };

  const ranges = computeAxisRanges({ "pgfplots 3d surface": true }, [surface]);

  // DEFAULT SURVEY in pgfplots-log-surface-metrics.tex: legacy sampling
  // ends at 4.9998401, so the tight box must not expand to an invented 5.
  assert.equal(ranges.xMin, -5);
  assert.equal(ranges.yMin, -5);
  assert.ok(Math.abs(ranges.xMax - 4.9998401) < 1e-6);
  assert.ok(Math.abs(ranges.yMax - 4.9998401) < 1e-6);
  // PGF's default auto mode adds 10% only to inferred z boundaries in 3D.
  assert.ok(Math.abs(ranges.zMin + 7.59375) < 0.001);
  assert.ok(Math.abs(ranges.zMax - 1.78125) < 0.001);
});

test("pgfplots 3D z labels use the native near-ticklabel default offset", () => {
  const result = tikzToSvg(String.raw`\begin{tikzpicture}
\begin{axis}[xlabel=$x$,ylabel=$y$,zlabel=$z$,axis lines=left]
\addplot3[surf] {x+y};
\end{axis}
\end{tikzpicture}`, { margin: 0, mathRenderer: "svg-text" });

  const zLabel = result.ir.items.find((item) => item.type === "textNode" && item.text === "$z$");
  assert.ok(zLabel, "expected a generated z axis label");
  // pgfplots-3d-regression-metrics.tex measures the native near-ticklabel
  // center, which depends on tick text and is not a fixed 1cm offset.
  assert.ok(Math.abs(zLabel.x * 72.27 / 2.54 - (-33.31898)) < 0.055);
  assert.ok(Math.abs(zLabel.y * 72.27 / 2.54 - 60.03885) < 0.055);
});

test("pgfplots axis equal image keeps x and y data units square for top-view surfaces", () => {
  const geometry = createAxisGeometry(
    { "axis equal image": true, "pgfplots 3d surface": true, view: "{0}{90}" },
    { xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: -1, zMax: 1 }
  );
  const twoDimensionalGeometry = createAxisGeometry(
    { "axis equal image": true },
    { xMin: -2, xMax: 2, yMin: -2, yMax: 2 }
  );

  assert.ok(Math.abs(geometry.width - geometry.height) < 1e-9);
  assert.equal(geometry.width, twoDimensionalGeometry.width);
  assert.equal(geometry.height, twoDimensionalGeometry.height);
  assertAxisPointsNearlyEqual(geometry.mapPoint3d({ x: -2, y: -2, z: 0 }), geometry.mapPoint({ x: -2, y: -2 }));
  assertAxisPointsNearlyEqual(geometry.mapPoint3d({ x: 2, y: 2, z: 0 }), geometry.mapPoint({ x: 2, y: 2 }));
});

test("pgfplots 3d geometry applies view azimuth and elevation projection", () => {
  const topView = createAxisGeometry(
    { "scale only axis": true, width: "4cm", height: "4cm", "pgfplots 3d surface": true, view: "{0}{90}" },
    { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 }
  );
  const bottom = topView.mapPoint3d({ x: 0.25, y: 0.75, z: 0 });
  const top = topView.mapPoint3d({ x: 0.25, y: 0.75, z: 1 });

  assert.ok(Math.abs(top.x - bottom.x) < 1e-9);
  assert.ok(Math.abs(top.y - bottom.y) < 1e-9);

  const oblique = createAxisGeometry(
    { "scale only axis": true, width: "4cm", height: "4cm", "pgfplots 3d surface": true, view: "{155}{45}" },
    { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 }
  );

  assert.notDeepEqual(oblique.mapPoint3d({ x: 0.25, y: 0.75, z: 0 }), oblique.mapPoint3d({ x: 0.25, y: 0.75, z: 1 }));

  const reversed = createAxisGeometry(
    {
      "scale only axis": true,
      width: "4cm",
      height: "4cm",
      "pgfplots 3d surface": true,
      view: "{155}{45}",
      "x dir": "reverse",
      "z dir": "reverse"
    },
    { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 }
  );

  assertAxisPointsNearlyEqual(
    reversed.mapPoint3d({ x: 0.25, y: 0.75, z: 0.2 }),
    oblique.mapPoint3d({ x: 0.75, y: 0.75, z: 0.8 })
  );
});

test("pgfplots 3d geometry defaults to stretch-to-fill plot box scaling", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const geometry = createAxisGeometry(
    { "scale only axis": true, width: "4cm", height: "3cm", "pgfplots 3d surface": true, view: "{10}{65}" },
    ranges
  );
  const corners = [];
  for (const x of [0, 1]) {
    for (const y of [0, 1]) {
      for (const z of [0, 1]) {
        corners.push(geometry.mapPoint3d({ x, y, z }));
      }
    }
  }

  assert.ok(Math.abs(Math.min(...corners.map((point) => point.x))) < 1e-9);
  assert.ok(Math.abs(Math.max(...corners.map((point) => point.x)) - geometry.width) < 1e-9);
  assert.ok(Math.abs(Math.min(...corners.map((point) => point.y))) < 1e-9);
  assert.ok(Math.abs(Math.max(...corners.map((point) => point.y)) - geometry.height) < 1e-9);
});

test("pgfplots 3d plot box ratio scales basis vectors before the projected box is fitted", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const base = createAxisGeometry(
    { "scale only axis": true, width: "4cm", height: "4cm", "pgfplots 3d surface": true, view: "{120}{35}" },
    ranges
  );
  const stretchedY = createAxisGeometry(
    {
      "scale only axis": true,
      width: "4cm",
      height: "4cm",
      "pgfplots 3d surface": true,
      view: "{120}{35}",
      "plot box ratio": "1 2 1"
    },
    ranges
  );
  const baseOrigin = base.mapPoint3d({ x: 0, y: 0, z: 0 });
  const stretchedOrigin = stretchedY.mapPoint3d({ x: 0, y: 0, z: 0 });
  const baseY = base.mapPoint3d({ x: 0, y: 1, z: 0 });
  const stretchedYPoint = stretchedY.mapPoint3d({ x: 0, y: 1, z: 0 });
  const baseX = base.mapPoint3d({ x: 1, y: 0, z: 0 });
  const stretchedX = stretchedY.mapPoint3d({ x: 1, y: 0, z: 0 });

  const baseYToX = Math.hypot(baseY.x - baseOrigin.x, baseY.y - baseOrigin.y) / Math.hypot(baseX.x - baseOrigin.x, baseX.y - baseOrigin.y);
  const stretchedYToX = Math.hypot(stretchedYPoint.x - stretchedOrigin.x, stretchedYPoint.y - stretchedOrigin.y)
    / Math.hypot(stretchedX.x - stretchedOrigin.x, stretchedX.y - stretchedOrigin.y);

  assert.ok(stretchedYToX > baseYToX * 1.7, `expected plot box ratio to lengthen y relative to x, got ${baseYToX} -> ${stretchedYToX}`);
});

test("pgfplots 3d plot box ratio evaluates PGF math components", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
  const numeric = createAxisGeometry(
    { "scale only axis": true, width: "4cm", height: "4cm", "pgfplots 3d surface": true, view: "{120}{35}", "plot box ratio": "1 2 1" },
    ranges
  );
  const expression = createAxisGeometry(
    { "scale only axis": true, width: "4cm", height: "4cm", "pgfplots 3d surface": true, view: "{120}{35}", "plot box ratio": "{1}{1+1}{sqrt(4)/2}" },
    ranges
  );

  for (const point of [{ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 }, { x: 0.5, y: 0.25, z: 0.75 }]) {
    assert.deepEqual(expression.mapPoint3d(point), numeric.mapPoint3d(point));
  }
});

test("pgfplots 3d default negative ticks use math minus typography", () => {
  const ranges = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -5, zMax: 5 };
  const axisOptions = { width: "5cm", samples: "10", mesh: true, view: "{120}{35}", "plot box ratio": "1 2 1" };
  const commands = renderAxis3DTicks(axisOptions, ranges, createAxisGeometry({ ...axisOptions, "pgfplots 3d surface": true }, ranges));

  assert.ok(commands.some((command) => command.endsWith("{\u22125};")), "negative tick labels should use a math minus glyph");
});

test("pgfplots 3D scale uniformly units only preserves the native compact unit box", () => {
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 2 };
  const geometry = createAxisGeometry(
    {
      "scale only axis": true,
      width: "6cm",
      height: "3cm",
      "pgfplots 3d surface": true,
      view: "{65}{35}",
      "scale mode": "scale uniformly",
      "scale uniformly strategy": "units only"
    },
    ranges
  );
  const origin = geometry.mapPoint3d({ x: 0, y: 0, z: 0 });
  const xUnit = geometry.mapPoint3d({ x: 1, y: 0, z: 0 });
  const yUnit = geometry.mapPoint3d({ x: 0, y: 1, z: 0 });
  const zUnit = geometry.mapPoint3d({ x: 0, y: 0, z: 2 });

  const xLength = Math.hypot(xUnit.x - origin.x, xUnit.y - origin.y);
  const yLength = Math.hypot(yUnit.x - origin.x, yUnit.y - origin.y);
  const zLength = Math.hypot(zUnit.x - origin.x, zUnit.y - origin.y);
  assert.ok(geometry.width < 1.3 && geometry.height < 2.3, "units-only must not reserve the requested 6cm by 3cm box");
  assert.ok(Math.abs(xLength / yLength - 0.714109613) < 1e-6, "view projection keeps the x/y basis ratio");
  assert.ok(Math.abs(zLength / xLength - 2.445402992) < 1e-6, "the z range remains physically twice the one-unit x range");

  const magnified = createAxisGeometry(
    {
      "scale only axis": true,
      width: "6cm",
      height: "3cm",
      "pgfplots 3d surface": true,
      view: "{65}{35}",
      "scale mode": "scale uniformly",
      "scale uniformly strategy": "units only"
    },
    { xMin: 0, xMax: 10, yMin: 0, yMax: 10, zMin: 0, zMax: 20 }
  );
  assert.ok(Math.abs(magnified.width - geometry.width) < 1e-9, "a common range multiplier must cancel through the shared units-only scale");
  assert.ok(Math.abs(magnified.height - geometry.height) < 1e-9, "a common range multiplier must preserve the compact projected box");
});

test("pgfplots default 3d surf z buffer follows native reverse-y scanline order", () => {
  const axisOptions = {
    "pgfplots 3d surface": true,
    view: "{10}{65}",
    samples: "3",
    domain: "-1:1",
    "y domain": "-1:1",
    "colormap name": "whitered",
    "pgfplots colormaps": {
      whitered: [
        { position: 0, color: "white" },
        { position: 1, color: "orange!75!red" }
      ]
    }
  };
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1, zMin: -1, zMax: 1 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisSurfacePlot(
    { type: "function", is3d: true, options: { surf: true }, expression: "x*y" },
    axisOptions,
    ranges,
    geometry,
    {},
    0
  );

  assert.ok(
    commands[0].includes(projectedPatch(geometry, [[-1,0,0], [0,0,0], [0,1,0], [-1,1,-1]])),
    `native default z buffer should start with the reverse-y scanline cell, got ${commands[0]}`
  );

  const sortedCommands = renderAxisSurfacePlot(
    { type: "function", is3d: true, options: { surf: true, "z buffer": "sort" }, expression: "x*y" },
    axisOptions,
    ranges,
    geometry,
    {},
    0
  );
  assert.ok(
    sortedCommands[0].includes(projectedPatch(geometry, [[-1,-1,1], [0,-1,0], [0,0,0], [-1,0,0]])),
    `explicit z buffer=sort should still use depth sorting, got ${sortedCommands[0]}`
  );
});

test("pgfplots surf keeps native mesh continuity at isolated zero-over-zero samples", () => {
  const axisOptions = {
    "pgfplots 3d surface": true,
    view: "{335}{50}",
    samples: "3",
    domain: "-1:1",
    "y domain": "-1:1"
  };
  const ranges = { xMin: -1, xMax: 1, yMin: -1, yMax: 1, zMin: -0.5, zMax: 0.5 };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisSurfacePlot(
    { type: "function", is3d: true, options: { surf: true }, expression: "x*y*y/(x*x+y*y*y*y)" },
    axisOptions,
    ranges,
    geometry,
    {},
    0
  );

  assert.equal(
    commands.filter((command) => command.includes("axis surface fill")).length,
    4,
    "all four cells around the center sample should remain present"
  );
});

test("pgfplots default 3d geometry matches the native Manhattan plot footprint", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/3d-manhattan-bar-plot.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  // The local MacTeX reference is 306x249px at 96dpi with a 2mm preview
  // border. `margin: 0` removes that 4mm total border, leaving a native
  // footprint near 218.1x175.4pt. tikztosvg uses a standalone wrapper that
  // omits the source PreviewBorder, so it is not the sizing authority here.
  assert.ok(size.width >= 217 && size.width <= 220, `expected MacTeX content width near 218.1pt, got ${size.width}pt`);
  assert.ok(size.height >= 174 && size.height <= 177, `expected MacTeX content height near 175.4pt, got ${size.height}pt`);
});

test("pgfplots 3d compact explicit width keeps native projected plot width", () => {
  const geometry = createAxisGeometry(
    { width: "15cm", view: "{65}{65}", "pgfplots 3d surface": true },
    { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -125, zMax: 150 }
  );
  assertNativeDimension(geometry.width, 384.47571);
  assertNativeDimension(geometry.height, 324.65897);
});

test("pgfplots explicit plot box ratio includes native final-vector rounding", () => {
  const geometry = createAxisGeometry(
    { width: "5cm", view: "{120}{35}", "plot box ratio": "{1}{2}{1}", "pgfplots 3d surface": true },
    { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -5, zMax: 5 }
  );
  assertNativeDimension(geometry.width, 97.94617);
  assertNativeDimension(geometry.height, 78.23181);
});

test("pgfplots compact 6cm 3d axes match native fixed-point sizing", () => {
  const geometry = createAxisGeometry(
    { width: "6cm", view: "{155}{45}", "pgfplots 3d surface": true },
    { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -125, zMax: 150 }
  );
  assertNativeDimension(geometry.width, 126.58691);
  assertNativeDimension(geometry.height, 102.57263);
});

test("pgfplots oblique 3d colorbar axis bbox keeps native top reserve", () => {
  const source = readFileSync("test/fixtures/implementation-examples/latex-examples-master/3d-function-4.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.ok(size.width >= 437.6 && size.width <= 438.8, `expected width close to tikztosvg 438.17pt, got ${size.width}pt`);
  assert.ok(size.height >= 335.7 && size.height <= 337.1, `expected height close to tikztosvg 336.15pt, got ${size.height}pt`);
});

test("pgfplots oblique 3d scaled z ticks reserve the native lower picture extent", () => {
  const source = readFileSync("test/fixtures/implementation-examples/latex-examples-master/3d-function-8.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.ok(size.width >= 439.5 && size.width <= 443, `expected width close to tikztosvg 440.48pt, got ${size.width}pt`);
  assert.ok(size.height >= 339.2 && size.height <= 341.1, `expected height close to tikztosvg 339.93pt, got ${size.height}pt`);
});

test("pgfplots top-view axis equal image reserves native y tick label width", () => {
  const source = readFileSync("test/fixtures/implementation-examples/latex-examples-master/3d-gradient-colored.tex", "utf8");
  const result = tikzToSvg(source, { margin: 0, mathRenderer: "svg-text" });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const size = svgDocumentSizePt(result.svg);

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.ok(size.width >= 186 && size.width <= 187.4, `expected width close to tikztosvg 186.78pt, got ${size.width}pt`);
  assert.ok(size.height >= 181.3 && size.height <= 182.8, `expected height close to tikztosvg 182.02pt, got ${size.height}pt`);
});

test("pgfplots ticks and coordinate parsing preserve preprocess behavior", () => {
  assert.deepEqual(parsePgfplotsCoordinateList("(pi,2) (5,2,3)"), [
    { x: Math.PI, y: 2, raw: "(pi,2)" },
    { x: 5, y: 2, z: 3, raw: "(5,2,3)" }
  ]);
  assert.deepEqual(
    axisTickValues("data", "x", [
      { points: [{ x: 2 }, { x: 2 }, { x: 5 }] }
    ]),
    [2, 5]
  );
  assert.deepEqual(createAxisTickModel({ "xtick distance": "pi/2" }, { xMin: 0, xMax: Math.PI, yMin: 0, yMax: 1 }).x.values, [
    0,
    1.571,
    3.142
  ]);
});
