import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { tikzToSvg } from "../src/index.js";
import { parseOptions } from "../src/engine/options.js";
import { renderAddplot } from "../src/pgfplots/addplotLowering.js";
import { parsePgfplotsTablePoints } from "../src/pgfplots/addplotParser.js";
import { renderAxisOverlayStatements, transformAxisStatementCoordinates } from "../src/pgfplots/axisOverlay.js";
import { applyPgfplotsCycleStyles } from "../src/pgfplots/axisTikzLowering.js";
import { renderAxisBox } from "../src/pgfplots/axisLines.js";
import { createAxisOptions } from "../src/pgfplots/axisOptions.js";
import { createAxisGeometry } from "../src/pgfplots/geometry.js";
import { renderAxisLabels } from "../src/pgfplots/labels.js";
import { legendBoxFromAnchor, legendPlacement, renderLegendEntries } from "../src/pgfplots/legend.js";
import { renderPlotMark } from "../src/pgfplots/marks.js";
import { renderNodesNearCoords } from "../src/pgfplots/plotNodes.js";
import { computeAxisRanges } from "../src/pgfplots/rangeResolver.js";
import { axisAutoMajorTickCountForOptions, majorTickValues, renderAxisTicks } from "../src/pgfplots/ticks.js";
import { createSvgTextEngine } from "../src/renderers/svg/textEngine.js";
import { nativeMathGroups } from "./helpers/native-math-svg.js";

const pt = 2.54 / 72.27;
const number = value => String(Math.round(value * 1e6) / 1e6);
const point = (x, y) => `(${number(x)},${number(y)})`;
function nearPt(cm, expected, label, tolerance = 0.04) {
  assert.ok(Math.abs(cm / pt - expected) < tolerance,
    `${label}: got ${cm / pt}pt, expected ${expected}pt (+/- ${tolerance}pt)`);
}

test("plain addplot table entries receive the native default color-cycle marks", () => {
  const plots = applyPgfplotsCycleStyles([
    { type: "coordinates", source: "table", options: {} },
    { type: "coordinates", source: "table", options: {} },
    {
      type: "coordinates",
      source: "table",
      options: { orange: true, mark: "halfcircle", "pgfplots explicit options": true }
    }
  ]);

  assert.equal(plots[0].options.mark, "*");
  assert.equal(plots[0].options["mark fill"], "blue!80!black");
  assert.equal(plots[1].options.mark, "square*");
  assert.equal(plots[1].options["mark fill"], "red!80!black");
  assert.equal(plots[2].options.mark, "halfcircle");
});

function paintHalfcircle(options) {
  const command = renderPlotMark({ x: 1, y: 2 }, { ...options, "mark size": "2pt" });
  const { ir, diagnostics } = tikzToSvg("\\begin{tikzpicture}" + command + "\\end{tikzpicture}");
  assert.deepEqual(diagnostics, []);
  return ir.items.filter(p => p.type === "path" && (p.style.stroke !== "none" || p.style.fill !== "none"));
}

function halfcirclePoint(x, y, u, v) {
  assert.ok(Math.abs(x - (1 + 2 * pt * u)) <= 1e-6 && Math.abs(y - (2 + 2 * pt * v)) <= 1e-6,
    "wrong point at " + [u, v] + " radii from (1,2): " + [x, y]);
}
function checkMarkArc(part, route) {
  const cardinal = { E: [1, 0], N: [0, 1], W: [-1, 0], S: [0, -1] }, k = .55228475;
  const curves = part.commands.filter(c => c.type === "curveTo");
  assert.equal(curves.length, route.length - 1);
  const start = part.commands[part.commands.indexOf(curves[0]) - 1];
  halfcirclePoint(start.x, start.y, ...cardinal[route[0]]);
  curves.forEach((c, i) => {
    const [x, y] = cardinal[route[i]], [u, v] = cardinal[route[i + 1]];
    halfcirclePoint(c.x1, c.y1, x + k * u, y + k * v);
    halfcirclePoint(c.x2, c.y2, u + k * x, v + k * y);
    halfcirclePoint(c.x, c.y, u, v);
  });
}

test("halfcircle plot marks use the PGF lower fill, diameter, and outline", () => {
  for (const transparent of [false, true]) {
    const parts = paintHalfcircle({ orange: true, mark: "halfcircle", ...(transparent && { "mark color": "none" }) });
    assert.equal(parts.length, transparent ? 1 : 2);
    if (!transparent) {
      assert.equal(parts[0].style.stroke, "none");
      assert.equal(parts[0].style.fill, "white");
      assert.equal(parts[0].style.fillOpacity, 1);
      checkMarkArc(parts[0], "WSE");
    }
    const outline = parts.at(-1);
    assert.equal(outline.style.stroke, "rgb(255 128 0)");
    assert.equal(outline.style.fill, "none");
    assert.deepEqual(outline.commands.slice(0, 2).map(c => c.type), ["moveTo", "lineTo"]);
    halfcirclePoint(outline.commands[0].x, outline.commands[0].y, -1, 0);
    halfcirclePoint(outline.commands[1].x, outline.commands[1].y, 1, 0);
    checkMarkArc(outline, "ENWSE");
    assert.equal(outline.commands.at(-1).type, "closePath");
  }
});

test("starred halfcircle marks fill both halves without a divider and honor mark color rotation", () => {
  const parts = paintHalfcircle({ blue: true, mark: "halfcircle*", "mark color": "orange", "mark options": "{rotate=90}" });
  assert.deepEqual(parts.map(p => [p.style.stroke, p.style.fill]), [
    ["none", "blue"], ["none", "rgb(255 128 0)"], ["blue", "none"]
  ]);
  checkMarkArc(parts[0], "NWS");
  checkMarkArc(parts[1], "SEN");
  checkMarkArc(parts[2], "NWSEN");
  assert.ok(!parts[2].commands.some(c => c.type === "lineTo"), "no stroked diameter");
  assert.equal(parts[2].commands.at(-1).type, "closePath");
});

test("split diamond and square marks keep PGF's two fill colors and outline geometry", () => {
  const diamond = renderPlotMark(
    { x: 1, y: 2 },
    { blue: true, fill: "blue!35", mark: "halfdiamond*", "mark color": "orange", "mark size": "2pt" }
  );
  const right = renderPlotMark(
    { x: 1, y: 2 },
    { red: true, fill: "red!35", mark: "halfsquare right*", "mark color": "none", "mark size": "2pt" }
  );

  assert.match(diamond, /fill=blue!35/);
  assert.match(diamond, /fill=orange/);
  const left = point(1 - 1.5 * pt, 2), rightTip = point(1 + 1.5 * pt, 2);
  const bottom = point(1, 2 - 2 * pt), top = point(1, 2 + 2 * pt);
  assert.ok(diamond.includes(`${left} -- ${bottom} -- ${rightTip} -- cycle`));
  assert.ok(diamond.includes(`${rightTip} -- ${top} -- ${left} -- ${bottom} -- cycle`));
  assert.match(right, /fill=red!35/);
  assert.doesNotMatch(right, /fill=white|fill=none/);
  assert.ok(right.includes(`${bottom} -- ${point(1 + 2 * pt, 2)} -- ${top} -- cycle`));
});

test("heart plot marks use PGF's eight-cubic fillstroke geometry", () => {
  const heart = renderPlotMark(
    { x: 1, y: 2 },
    { blue: true, fill: "red!30", mark: "heart", "mark size": "2pt" }
  );
  const rotated = renderPlotMark(
    { x: 1, y: 2 },
    { blue: true, fill: "red!30", mark: "heart", "mark size": "2pt", "mark options": "{rotate=90}" }
  );

  assert.match(heart, /draw=blue/);
  assert.match(heart, /fill=red!30/);
  assert.equal((heart.match(/\.\. controls/g) || []).length, 8);
  assert.ok(heart.includes(point(1, 2 - 1.75 * 2 * pt)));
  assert.doesNotMatch(heart, /circle/);
  assert.ok(rotated.includes(point(1 + 1.75 * 2 * pt, 2)));
});

test("text plot marks lower to pgftext-compatible and full node forms", () => {
  const pgftext = renderPlotMark(
    { x: 1, y: 2 },
    { blue: true, mark: "text", "text mark": String.raw`{\large$\alpha$}`, "text mark style": "{base,left,rotate=25}" }
  );
  const node = renderPlotMark(
    { x: 3, y: 4 },
    {
      orange: true,
      mark: "text",
      "text mark": "A",
      "text mark as node": "true",
      "text mark style": "{draw,fill=orange!20,rounded corners=1pt,inner sep=2pt,font=\\small}"
    }
  );

  assert.match(pgftext, /^\\node\[/);
  assert.match(pgftext, /inner sep=0pt/);
  assert.match(pgftext, /anchor=base west/);
  assert.match(pgftext, /rotate=25/);
  assert.match(pgftext, /text=blue/);
  assert.match(pgftext, /at \(1,2\) \{\{\\large\$\\alpha\$\}\};$/);
  assert.match(node, /draw, fill=orange!20/);
  assert.match(node, /rounded corners=1pt/);
  assert.match(node, /font=\\small/);
  assert.match(node, /text=orange/);
  assert.doesNotMatch(node, /inner sep=0pt/);
});

test("triangle plot marks use PGF's polar triangle geometry", () => {
  const filled = renderPlotMark({ x: 1, y: 2 }, { blue: true, mark: "triangle*", "mark size": "2pt" });
  const outline = renderPlotMark({ x: 1, y: 2 }, { blue: true, mark: "triangle", "mark size": "2pt" });

  assert.ok(filled.includes(`${point(1, 2 + 2 * pt)} -- ${point(1 + Math.sqrt(3) * pt, 2 - pt)} -- ${point(1 - Math.sqrt(3) * pt, 2 - pt)} -- cycle`));
  assert.match(filled, /fill=blue/);
  assert.doesNotMatch(outline, /fill=blue/);
});

test("hide x axis suppresses its frame and all x ticks on an overlaid right axis", () => {
  const options = { "hide x axis": true, "axis y line*": "right", width: "15cm", height: "8cm" };
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 300 };
  const geometry = {
    origin: { x: 0, y: 0 },
    width: 15,
    height: 8,
    mapPoint: ({ x, y }) => ({ x: x * 15, y: y * 8 / 300 })
  };

  assert.equal(
    renderAxisBox(options, geometry),
    String.raw`\draw[axis frame, black, line width=0.4pt] (15,0) -- (15,8);`
  );
  assert.ok(renderAxisTicks(options, [], ranges, geometry).every((command) => !command.includes("axis x tick")));
});

test("an overlaid right axis keeps native automatic range padding", () => {
  const ranges = computeAxisRanges(
    { "hide x axis": true, "axis y line*": "right" },
    [{ type: "coordinates", points: [{ x: 1, y: 0 }, { x: 2138, y: 299 }] }]
  );

  assert.equal(ranges.xMin, -212.7);
  assert.equal(ranges.xMax, 2351.7);
  assert.equal(ranges.yMin, -29.9);
  assert.equal(ranges.yMax, 328.9);
});

test("default scaled ticks extract a shared power of ten for large values", () => {
  const options = { ytick: "{0,5000000,10000000,15000000,20000000}" };
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 20000000 };
  const geometry = {
    origin: { x: 0, y: 0 },
    width: 4,
    height: 3,
    mapPoint: ({ x, y }) => ({ x: x * 4, y: y * 3 / 20000000 })
  };
  const commands = renderAxisTicks(options, [], ranges, geometry);

  assert.ok(commands.some((command) => command.endsWith("{0.5};")));
  assert.ok(commands.some((command) => command.endsWith("{1.5};")));
  const scaleLabel = commands.find((command) => command.includes(String.raw`\cdot 10^{7}`));
  assert.ok(scaleLabel?.includes("inner sep=0pt"));
  assert.ok(scaleLabel.includes(`at ${point(0, 3 + 1.55 * pt)}`));
});

test("compat 1.3 middle-axis y scale labels sit above and outside the left tick labels", () => {
  const options = { compat: "1.3", "axis x line": "middle", "axis y line": "middle", ytick: "{0,10000000,20000000}" };
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 20000000 };
  const geometry = {
    origin: { x: 0, y: 0 },
    width: 4,
    height: 3,
    mapPoint: ({ x, y }) => ({ x: x * 4, y: y * 3 / 20000000 })
  };
  const scaleLabel = renderAxisTicks(options, [], ranges, geometry)
    .find((command) => command.includes(String.raw`\cdot 10^{7}`));

  assert.match(scaleLabel, /anchor=south east/);
  assert.ok(scaleLabel.includes(`at ${point(-.15 / 2 - 3 * pt, 3 * 1.03)}`));
  assert.doesNotMatch(scaleLabel, /at \(0,3/);
});

test("middle-axis left y tick labels retain their TeX layout bounding boxes", () => {
  const options = { "axis x line": "middle", "axis y line": "middle", ytick: "{0,10000000,20000000}" };
  const ranges = { xMin: 0, xMax: 1, yMin: 0, yMax: 20000000 };
  const geometry = {
    origin: { x: 0, y: 0 },
    width: 4,
    height: 3,
    mapPoint: ({ x, y }) => ({ x: x * 4, y: y * 3 / 20000000 })
  };
  const commands = renderAxisTicks(options, [], ranges, geometry);

  assert.ok(commands.some((command) => command.includes("axis tick label") && command.includes("tikzkit layout bbox")));
});

test("a scaled y label and y-only enlargement do not shrink an explicit middle-axis box", () => {
  const geometry = createAxisGeometry(
    {
      "axis x line": "middle",
      "axis y line": "middle",
      width: "15cm",
      height: "8cm",
      xmin: "0",
      xmax: "2150",
      ymin: "0",
      ymax: "20000000",
      "enlarge y limits": "true"
    },
    { xMin: 0, xMax: 2150, yMin: 0, yMax: 20000000 }
  );

  // TeX's current axis.north east minus current axis.south west, in pt.
  nearPt(geometry.width, 381.791, "primary width");
  nearPt(geometry.height, 182.620, "primary height");
  assert.equal(geometry.transformRanges.yMin, -2000000);
  assert.equal(geometry.transformRanges.yMax, 22000000);
});

test("middle-axis layout measures grouped numeric tick labels instead of using the text fallback margin", () => {
  const geometry = createAxisGeometry(
    {
      "axis x line": "middle",
      "axis y line": "middle",
      width: "15cm",
      height: "8cm",
      xmin: "0",
      xmax: "2150",
      ymin: "0",
      ymax: "20000000",
      "enlarge y limits": "true"
    },
    { xMin: 0, xMax: 2150, yMin: 0, yMax: 20000000 }
  );

  // Native PGFPlots measures `1,000` as a numeric tick label; it should not
  // force the generic 1.1cm nonnumeric-label reserve on the left edge.
  assert.ok(Math.abs(geometry.margin.left - 0.758) < 0.01, geometry.margin.left);
});

test("legend style at and anchor use axis-description coordinates", () => {
  const geometry = { origin: { x: 1, y: 2 }, width: 10, height: 5 };
  const placement = legendPlacement(undefined, geometry, "at={(0.1,-0.1)}, anchor=north");

  assert.deepEqual(placement, { anchor: "north", point: { x: 2, y: 1.5 } });
  assert.deepEqual(legendBoxFromAnchor(placement.point, placement.anchor, 4, 1), {
    left: 0,
    right: 4,
    top: 1.5,
    bottom: 0.5
  });
});

test("legend samples include the plot cycle marks", () => {
  const commands = renderLegendEntries(
    { "legend entries": "{first,second}" },
    {},
    { origin: { x: 0, y: 0 }, width: 8, height: 4 },
    [],
    [
      { options: { blue: true, mark: "*", "mark fill": "blue!80!black" } },
      { options: { red: true, mark: "square*", "mark fill": "red!80!black" } }
    ]
  );

  assert.ok(commands.some((command) => command.includes("circle(") && command.includes("fill=blue!80!black")));
  assert.ok(commands.some((command) => command.includes("fill=red!80!black") && command.includes("-- cycle")));
});

test("plain legend matrix uses native text row height and vertical padding", () => {
  const commands = renderLegendEntries(
    { "legend entries": "{linear probing,quadratic probing}" },
    {},
    { origin: { x: 0, y: 0 }, width: 8, height: 4 },
    [],
    [{ options: {} }, { options: {} }]
  );
  const box = commands[0].match(/^\\draw\[[^\]]+\] \(([-\d.]+),([-\d.]+)\).*\(([-\d.]+),([-\d.]+)\) -- cycle;$/);

  assert.ok(box, commands[0]);
  // MacTeX border path (not outer anchors), in TeX pt, for these two rows.
  assert.ok(Math.abs((Number(box[2]) - Number(box[4])) * 72.27 / 2.54 - 28.8891) < .005);
});

test("PGFPlots tick label styles preserve separators, rotation, anchors, and nested scaled-ticks policy", () => {
  const options = {
    "axis x line": "middle",
    "axis y line": "middle",
    "x tick label style": String.raw`/pgf/number format/1000 sep=,rotate=60,anchor=east,font=\scriptsize`,
    "y tick label style": String.raw`scaled ticks=false,/pgf/number format/1000 sep=\,,anchor=east,font=\scriptsize`,
    xtick: "{1986,1988}",
    ytick: "{0,5000,10000}"
  };
  const ranges = { xMin: 1986, xMax: 1988, yMin: 0, yMax: 10000 };
  const geometry = {
    origin: { x: 0, y: 0 },
    width: 4,
    height: 3,
    mapPoint: ({ x, y }) => ({ x: (x - 1986) * 2, y: y * 3 / 10000 })
  };
  const commands = renderAxisTicks(options, [], ranges, geometry);

  assert.ok(commands.some((command) => command.includes("anchor=east") && command.includes("rotate=60") && command.endsWith("{1988};")));
  assert.ok(commands.some((command) => command.includes("rotate=60") && command.includes("tikzkit layout bbox")));
  assert.ok(commands.every((command) => !command.endsWith("{1986};")));
  assert.ok(commands.some((command) => command.endsWith(String.raw`{5\,000};`)));
  assert.ok(commands.some((command) => command.endsWith(String.raw`{10\,000};`)));
  assert.ok(commands.every((command) => !command.includes(String.raw`\cdot 10^{4}`)));
});

test("explicit middle-axis y enlargement maps data and descriptions into the same final frame", () => {
  const options = {
    "axis x line": "middle",
    "axis y line": "middle",
    width: "15cm",
    height: "8cm",
    xmin: "1986",
    xmax: "2014",
    ymin: "0",
    ymax: "26000",
    "enlarge y limits": "true",
    "y tick label style": String.raw`scaled ticks=false,/pgf/number format/1000 sep=\,`
  };
  const ranges = { xMin: 1986, xMax: 2014, yMin: 0, yMax: 26000 };
  const geometry = createAxisGeometry(options, ranges);

  const { xMin, xMax, yMin, yMax } = geometry.transformRanges;
  assert.deepEqual([xMin, xMax, yMin, yMax], [1986, 2014, -2600, 28600]);
  const sw = geometry.mapAxisDescriptionPoint({ x: 0, y: 0 });
  const ne = geometry.mapAxisDescriptionPoint({ x: 1, y: 1 });
  nearPt(ne.x - sw.x, 381.791, "frame width");
  nearPt(ne.y - sw.y, 182.624, "frame height");
  nearPt(geometry.mapPoint({ x: 1986, y: 0 }).y - sw.y, 15.219, "origin above frame bottom");
  nearPt(geometry.mapPoint({ x: 2014, y: 26000 }).y - sw.y, 167.404, "raw upper limit");
  nearPt(geometry.mapPoint({ x: 2014, y: 28600 }).y - ne.y, 0, "enlarged upper limit");
});

test("numeric boxed-axis enlargement expands both transform bounds by the requested fraction", () => {
  const options = {
    width: "7.5cm",
    height: "15cm",
    xmin: "-5",
    xmax: "5",
    ymin: "-10",
    ymax: "10",
    "enlarge x limits": "0.05",
    "enlarge y limits": "0.05"
  };
  const ranges = { xMin: -5, xMax: 5, yMin: -10, yMax: 10 };
  const geometry = createAxisGeometry(options, ranges);
  const ticks = renderAxisTicks(options, [], ranges, geometry);

  assert.deepEqual(geometry.transformRanges, { xMin: -5.5, xMax: 5.5, yMin: -11, yMax: 11, zMin: 0, zMax: 1 });
  assert.deepEqual(geometry.lineRanges, geometry.transformRanges);
  assert.equal(geometry.mapPoint({ x: -5.5, y: -11 }).x, geometry.origin.x);
  assert.equal(geometry.mapPoint({ x: 5.5, y: 11 }).y, geometry.origin.y + geometry.height);
  assert.ok(Math.abs(geometry.margin.left - (17.7778 + 2 * 3.33333) / 28.45274) < 0.001);
  assert.ok(Math.abs(geometry.margin.bottom - (6.4444 + 0.8333 + 2 * 3.33333) / 28.45274) < 0.001);
  assert.ok(Math.abs(geometry.margin.right - 0.2 / 28.45274) < 0.001);
  assert.ok(Math.abs(geometry.margin.top - 0.2 / 28.45274) < 0.001);
  const x = (7.5 - 45 * pt) * 1.5 / 11;
  const y = (15 - 45 * pt) / 22;
  assert.ok(ticks.some((command) => command.includes(`${point(x, 0)} -- ${point(x, .15)}`)));
  // Native TeX node anchoring needs no fitted -0.8pt baseline offset.
  assert.ok(ticks.some((command) => command.includes(`at ${point(x, 0)} {−4}`)));
  assert.ok(ticks.some((command) => command.includes(`at ${point(0, y)} {−10}`)));
});

test("repeated legend styles merge and legend columns=-1 produces one native row", () => {
  const options = parseOptions("legend style={at={(0.5,1.0)},anchor=north},legend style={draw=none,legend columns=-1}");
  const commands = renderLegendEntries(
    { ...options, "legend entries": "{first,second,third}" },
    {},
    { origin: { x: 0, y: 0 }, width: 12, height: 6 },
    [],
    [{ options: {} }, { options: {} }, { options: {} }]
  );
  const labels = commands.filter((command) => command.startsWith("\\node[axis legend"));
  const yValues = labels.map((command) => Number(command.match(/ at \([-\d.]+,([-\d.]+)\)/)?.[1]));

  assert.deepEqual(options["legend style"], ["at={(0.5,1.0)},anchor=north", "draw=none,legend columns=-1"]);
  assert.equal(labels.length, 3);
  assert.equal(new Set(yValues).size, 1);
  assert.match(commands[0], /draw=none/);
});

test("csv two-axis fixture renders all four series and the overlaid right axis", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/csv-line-plot-two-axes.tex", "utf8");
  const resourceRoot = "test/fixtures/examples/resources/csv-line-plot-two-axes";
  const result = tikzToSvg(source, {
    margin: 0,
    mathRenderer: "svg-text",
    pgfplotsTableResolver: (name) => readFileSync(`${resourceRoot}/${name}`, "utf8")
  });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const labels = result.ir.items
    .filter((item) => item.type === "textNode")
    .map((item) => String(item.text || ""));
  const plotPaths = result.ir.items.filter((item) => item.type === "path" && item.subtype === "axis-plot");

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.equal(plotPaths.length, 4);
  assert.ok(labels.includes("linear probing"));
  assert.ok(labels.includes("quadratic probing"));
  assert.ok(labels.includes("300"), "expected the overlaid right-axis tick labels");
  const scale = result.ir.items.find(i => i.type === "textNode" && i.text === String.raw`$\cdot 10^{7}$`);
  const northWest = result.ir.items.find(i => i.subtype === "axis-line" &&
    i.commands[0].x === i.commands[1].x)?.commands[1];
  assert.ok(scale && northWest, "legacy y multiplier and primary frame corner");
  // Native southwest / northeast include 0.2pt outer sep, unlike the text box.
  nearPt(scale.x - northWest.x, 8.832, "multiplier center right of northwest");
  nearPt(scale.y - northWest.y, 7.269, "multiplier center above northwest");
  nearPt(scale.nodeLayoutWidth, 17.664 - 0.4, "multiplier width");
  nearPt(scale.nodeLayoutHeight, 8.540 - 0.4, "multiplier height");
  const viewBox = result.svg.match(/\bviewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
  nearPt(-viewBox[1] / 100 - northWest.y, 11.339, "picture top above northwest");
  assert.match(result.svg, /tikz-arrow-tip tikz-arrow-stealth/);
  assert.match(result.svg, /fill=\"rgb\(0 0 204\)\"/);
  assert.match(result.svg, /fill=\"rgb\(204 0 0\)\"/);
});

test("CSV axes have their own native physical spans, registered y zeroes, and 50-unit right ticks", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/csv-line-plot-two-axes.tex", "utf8");
  const resourceRoot = "test/fixtures/examples/resources/csv-line-plot-two-axes";
  const result = tikzToSvg(source, {
    margin: 0,
    mathRenderer: "svg-text",
    pgfplotsTableResolver: (name) => readFileSync(`${resourceRoot}/${name}`, "utf8")
  });
  assert.deepEqual(result.diagnostics, []);
  const items = result.ir.items;
  const strokes = subtype => items.filter(i => i.subtype === subtype && i.style.stroke !== "none")
    .map(i => i.commands);
  const middle = strokes("axis-line");
  const horiz = middle.find(([a, b]) => a.y === b.y);
  const vert = middle.find(([a, b]) => a.x === b.x);
  const right = strokes("axis-frame").find(([a, b]) => a.x === b.x);
  assert.ok(horiz && vert && right, "expected the three painted axis lines");
  nearPt(horiz[1].x - horiz[0].x, 381.791, "primary width");
  nearPt(vert[1].y - vert[0].y, 182.620, "primary height");
  nearPt(right[0].x - vert[0].x, 381.792, "right edge from common left edge");
  nearPt(right[1].y - right[0].y, 182.621, "right height");
  nearPt(right[0].y - vert[0].y, 0, "frame bottoms");
  nearPt(horiz[0].y - vert[0].y, 15.219, "primary zero above frame bottom");

  const ticks = [0, 50, 100, 150, 200, 250, 300];
  const rightLabels = items.filter(i => i.type === "textNode" && i.x > right[0].x && /^\d+$/.test(i.text));
  assert.deepEqual(rightLabels.map(i => Number(i.text)), ticks);
  const rightTicks = strokes("axis-tick").filter(([a, b]) => a.x === right[0].x && a.y === b.y);
  assert.equal(rightTicks.length, ticks.length);
  for (const [i, value] of ticks.entries()) {
    nearPt(rightTicks[i][0].y - right[0].y, (value + 29.9) / 358.8 * 182.621, `right tick ${value}`);
  }
  nearPt(rightTicks[0][0].y - horiz[0].y, 0, "right and primary y zeroes");
  const series = strokes("axis-plot");
  assert.equal(series.length, 4);
  const first = series[3][0], last = series[3].at(-1);
  nearPt(first.y - horiz[0].y, 0, "first mirrored quadratic sample (y=0)");
  // quadraticProbing.csv spans 1.39 to 2138.02 seconds, not zero to xmax.
  const dx = (last.x - first.x) / (2138.02 - 1.39);
  nearPt(first.x - 1.39 * dx - vert[0].x, 31.611, "secondary data origin from common left edge");
  nearPt(dx * (2351.696 + 212.286), 381.792, "secondary width from its own data scale");
});

test("KIT students CSV fixture renders three series with native tick and legend policies", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/csv-line-plot-kit-students.tex", "utf8");
  const resourceRoot = "test/fixtures/examples/resources/csv-line-plot-kit-students";
  const result = tikzToSvg(source, {
    margin: 0,
    mathRenderer: "svg-text",
    pgfplotsTableResolver: (name) => readFileSync(`${resourceRoot}/${name}`, "utf8")
  });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const labels = result.ir.items
    .filter((item) => item.type === "textNode")
    .map((item) => String(item.text || ""));
  const plotPaths = result.ir.items.filter((item) => item.type === "path" && item.subtype === "axis-plot");
  const firstRotatedYear = result.ir.items.find((item) => item.type === "textNode" && item.text === "1988");

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.equal(plotPaths.length, 3);
  assert.ok(labels.includes("Anzahl"));
  assert.ok(labels.includes("Jahr"));
  assert.ok(labels.includes("Eingeschriebene Studenten"));
  assert.ok(labels.includes("davon Frauen"));
  assert.ok(labels.includes("davon Ausländer"));
  assert.doesNotMatch(result.svg, /\\cdot 10\^\{4\}/);
  assert.equal(firstRotatedYear?.rotation, 60);
  assert.equal(firstRotatedYear?.font.sizePt, 7);
  assert.equal(firstRotatedYear?.style.mathMode, "number");
  const years = nativeMathGroups(result.svg).filter(group => group.text === "1988");
  assert.equal(years.length, 1, "the rotated year must retain all four native math glyphs");
  assert.deepEqual(years[0].glyphs.map(g => [g.text, g.family, g.size, g.y]),
    [..."1988"].map(text => [text, "TikZKitCMR7", 7, 0]));
  const engine = createSvgTextEngine();
  const metrics = engine.measure({ text: firstRotatedYear.text, font: firstRotatedYear.font, ...firstRotatedYear.style });
  const svgUnitsPerTexPt = 100 * 2.54 / 72.27;
  // Native pgfmathprintnumber under scriptsize: no fitted 1.135 width.
  // See fixtures/pgfplots-native-tick-policy-metrics.tex.
  assert.ok(Math.abs(metrics.width / svgUnitsPerTexPt - 15.94452) < 0.001);
  assert.ok(Math.abs(metrics.baselineY / svgUnitsPerTexPt - 4.51111) < 0.001);
  for (const [i, glyph] of years[0].glyphs.entries())
    assert.ok(Math.abs(glyph.x - i * 15.94452 / 4) < 0.001, "native digit advances must not be stretched");
});

test("bivariate CSV fixture resolves all 5000 samples as filled scatter marks", () => {
  const source = readFileSync("test/fixtures/examples/latex-examples/csv-bivariate-normal-distribution.tex", "utf8");
  const resourceRoot = "test/fixtures/examples/resources/csv-bivariate-normal-distribution";
  const result = tikzToSvg(source, {
    margin: 0,
    mathRenderer: "svg-text",
    pgfplotsTableResolver: (name) => readFileSync(`${resourceRoot}/${name}`, "utf8")
  });
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const marks = result.ir.items.filter((item) => item.type === "path" && item.subtype === "axis-mark" && item.shape === "circle");
  const plotPaths = result.ir.items.filter((item) => item.type === "path" && item.subtype === "axis-plot");

  assert.equal(errors.length, 0, errors.map((diagnostic) => diagnostic.message).join("; "));
  assert.equal(marks.length, 5000);
  assert.equal(plotPaths.length, 0, "only marks scatter must not connect samples");
  assert.ok(marks.every((mark) => mark.style.fill && mark.style.fill !== "none"));
  assert.ok(marks.every((mark) => Math.abs(mark.r - 1 / 28.45274) < 0.001));
  assert.ok(marks.every((mark) => mark.style.fill === "blue"));
  assert.ok(marks.every((mark) => mark.style.stroke === "rgb(0 0 204)"));
});

test("CSV visualization dependencies bind string columns into nodes near coords", () => {
  const source = String.raw`
\begin{tikzpicture}
  \begin{axis}[
    visualization depends on={value \thisrow{label} \as \label},
    nodes near coords={\label}
  ]
    \addplot[scatter,mark=*,only marks]
      table[x=mean,y=variance,col sep=comma]{data.csv};
  \end{axis}
\end{tikzpicture}`;
  const csv = "label,mean,variance\na,0.5,7\nb,1.2,0.7\nc,0.9,9\nd,0.3,0.5\n";
  const result = tikzToSvg(source, {
    margin: 0,
    mathRenderer: "svg-text",
    pgfplotsTableResolver: (name) => name === "data.csv" ? csv : undefined
  });
  const labels = result.ir.items
    .filter((item) => item.type === "textNode")
    .map((item) => item.text)
    .filter((text) => ["a", "b", "c", "d"].includes(text));

  assert.deepEqual(labels, ["a", "b", "c", "d"]);
});

test("symbolic table metadata selects per-point scatter class styles", () => {
  const diagnostics = [];
  const points = parsePgfplotsTablePoints(
    "x,y,label\n70,40,a\n60,20,b\n",
    { "col sep": "comma", meta: "label" },
    diagnostics,
    { "point meta": "explicit symbolic" }
  );
  const commands = renderAddplot(
    {
      type: "coordinates",
      source: "table",
      points,
      options: {
        scatter: true,
        "only marks": true,
        "point meta": "explicit symbolic",
        "scatter/classes": "a={mark=x,red!90!black},b={mark=x,cyan!50!black}"
      }
    },
    {},
    { xMin: 40, xMax: 90, yMin: 0, yMax: 60 },
    { mapPoint: ({ x, y }) => ({ x, y }) },
    {},
    0
  );

  assert.equal(diagnostics.length, 0);
  assert.deepEqual(points.map((point) => point.meta), ["a", "b"]);
  assert.ok(commands.some((command) => command.includes("draw=red!90!black") && command.includes(" -- ")));
  assert.ok(commands.some((command) => command.includes("draw=cyan!50!black") && command.includes(" -- ")));
  assert.ok(commands.every((command) => !command.includes(" circle(")));
});

test("axis overlay lowering leaves coordinate-looking math label text unchanged", () => {
  const geometry = createAxisGeometry(
    { "scale only axis": true, width: "13.4cm", height: "10cm" },
    { xMin: 40, xMax: 90, yMin: 0, yMax: 60 }
  );
  const lowered = transformAxisStatementCoordinates(
    String.raw`\filldraw (axis cs:65,35) circle[radius=5pt] node[label={above left:$(65, 35)$}] {};`,
    { xMin: 40, xMax: 90, yMin: 0, yMax: 60 },
    geometry
  );

  assert.ok(lowered.startsWith(`\\filldraw ${point(13.4 / 2, 10 * 35 / 60)}`));
  assert.match(lowered, /above left:\$\(65, 35\)\$/);
});

test("axis overlay annotations inherit the active every-axis font scope", () => {
  const source = String.raw`
\pgfplotsset{every axis/.append style={font=\large\sansmath\sffamily}}
\begin{tikzpicture}
  \begin{axis}[xmin=0,xmax=1,ymin=0,ymax=1]
    \addplot coordinates {(0,0) (1,1)};
    \filldraw (axis cs:.5,.5) circle[radius=2pt] node[label={above:$(65, 35)$}] {};
  \end{axis}
\end{tikzpicture}`;
  const result = tikzToSvg(source, { mathRenderer: "svg-text" });
  const annotation = result.ir.items.find((item) => item.type === "textNode" && item.text === "$(65, 35)$");
  const lowered = renderAxisOverlayStatements(
    String.raw`\filldraw (axis cs:.5,.5) circle[radius=2pt] node[label={above:$(65, 35)$}] {};`,
    { xMin: 0, xMax: 1, yMin: 0, yMax: 1 },
    createAxisGeometry({}, { xMin: 0, xMax: 1, yMin: 0, yMax: 1 }),
    { font: String.raw`\large\sansmath\sffamily` }
  );

  assert.deepEqual(result.diagnostics, []);
  assert.ok(annotation, "expected axis annotation label");
  assert.equal(annotation.font?.sizePt, 12);
  assert.equal(annotation.font?.family, "sans-serif");
  assert.equal(annotation.font?.mathVersion, "sans");
  assert.equal(lowered[0], String.raw`{[font={\large\sansmath\sffamily}]`);
  assert.equal(lowered.at(-1), "}");
});

test("nodes near coords evaluate coordindex math and center labels when requested", () => {
  const commands = renderNodesNearCoords(
    {
      options: {
        "nodes near coords": String.raw`\pgfmathparse{int(\coordindex+1)} \pgfmathresult`,
        "every node near coord/.style": String.raw`font=\scriptsize\sffamily\bfseries,text=white,anchor=center`
      },
      points: [{ x: 1, y: 1 }, { x: 1, y: 2 }]
    },
    {},
    { mapPoint: (point) => point }
  );

  assert.equal(commands.length, 2);
  assert.match(commands[0], /anchor=center/);
  assert.match(commands[0], /at \(1,1\) \{1\};$/);
  assert.match(commands[1], /at \(1,2\) \{2\};$/);
});

test("try min ticks raises automatic density for compact integer axes", () => {
  const count = axisAutoMajorTickCountForOptions(
    { "try min ticks": "5" },
    "x",
    0,
    5,
    { width: 4.7 },
    7
  );

  assert.equal(count, 5);
  assert.deepEqual(majorTickValues(0, 5, count), [0, 1, 2, 3, 4, 5]);
});

test("absolute upper enlargement is applied once and preserves unit-scale axes", () => {
  const axisOptions = createAxisOptions({
    xmin: "0",
    ymin: "0",
    width: "6cm",
    "enlarge x limits": "upper,abs=0.02",
    "enlarge y limits": "false",
    "axis lines*": "left",
    "unit vector ratio*": "1 1 1"
  });
  const plots = [{ type: "coordinates", points: [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 1, y: 5 }] }];
  const ranges = computeAxisRanges(axisOptions, plots);
  const geometry = createAxisGeometry(axisOptions, ranges);

  assert.deepEqual(ranges, { xMin: 0, xMax: 5, yMin: 0, yMax: 5, zMin: 0, zMax: 1 });
  assert.deepEqual(geometry.transformRanges, { xMin: 0, xMax: 5.02, yMin: 0, yMax: 5, zMin: 0, zMax: 1 });
  const xUnit = geometry.mapPoint({ x: 1, y: 0 }).x - geometry.mapPoint({ x: 0, y: 0 }).x;
  const yUnit = geometry.mapPoint({ x: 0, y: 1 }).y - geometry.mapPoint({ x: 0, y: 0 }).y;
  assert.ok(Math.abs(xUnit - yUnit) < 1e-9, `expected equal mapped units, got x=${xUnit}, y=${yUnit}`);
  assert.ok(Math.abs(geometry.width / geometry.height - 5.02 / 5) < 1e-9);
});

test("default-compat starred left axes keep the native 35pt y-label offset", () => {
  const ranges = { xMin: 0, xMax: 5, yMin: 0, yMax: 5, zMin: 0, zMax: 1 };
  const axisOptions = {
    ylabel: "m",
    width: "6cm",
    "axis lines*": "left",
    "unit vector ratio*": "1 1 1",
    "try min ticks": "5"
  };
  const geometry = createAxisGeometry(axisOptions, ranges);
  const commands = renderAxisLabels(axisOptions, ranges, geometry);

  const match = commands.find(command => command.endsWith("{m};"))
    ?.match(/anchor=center.*rotate=90.*at \(([-\d.]+),([-\d.]+)\)/);
  assert.ok(match, commands.join("\n"));
  // pgfplots-small-axis-metrics.tex: center=(-35pt, 51.12076pt).
  assert.ok(Math.abs(Number(match[1]) * 72.27 / 2.54 + 35) < 0.02);
  assert.ok(Math.abs(Number(match[2]) * 72.27 / 2.54 - 51.12076) < 0.02);
});

test("starred left axis lines expand to bottom and left edges without a box", () => {
  const axisOptions = createAxisOptions({ "axis lines*": "left" });
  const command = renderAxisBox(axisOptions, {
    origin: { x: 0, y: 0 },
    width: 5,
    height: 5
  });

  assert.equal(axisOptions["axis x line*"], "bottom");
  assert.equal(axisOptions["axis y line*"], "left");
  assert.equal(
    command,
    String.raw`\draw[axis frame, black, line width=0.4pt] (0,0) -- (5,0) (0,0) -- (0,5);`
  );
});
