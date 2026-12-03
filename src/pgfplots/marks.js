import { parseDimension } from "../engine/math.js";
import { parseOptions, splitTopLevel } from "../engine/options.js";
import { formatAxisCoordinate, formatAxisPathCommands, formatAxisPoint, joinOptions } from "./format.js";
import { axisPlotHandler } from "./plotHandler.js";
import { filledPlotPaint } from "./filledPlotPaint.js";
import { plotColorValue, plotLineWidthOption, selectPlotColor, selectPlotMarkFillColor } from "./plotStyle.js";
import {
  basicPlotMarkGeometry,
  customPlotMarkOperations,
  placePlotMarkGeometry,
  placePlotMarkCommands,
  plotMarkGeometryCommands,
  plotMarkLocalOptions,
  splitFillPlotMarkGeometry,
  splitPlotMarkColor,
  textPlotMarkModel,
  textPlotMarkNodeOptions,
  transformPlotMarkCommands
} from "../tikz/libraries/plotmarks.js";

export function createPlotMarkModel(plotOptions = {}, axisOptions = {}) {
  const onlyMarks = axisPlotHandler(plotOptions, axisOptions) === "only marks";
  const raw = plotOptions.mark ?? (onlyMarks ? "*" : "none");
  return {
    mark: raw === true ? "*" : String(raw || "none"),
    onlyMarks,
    size: plotOptions["mark size"] || "2pt"
  };
}

export function shouldRenderPlotMarks(options = {}, axisOptions = {}) {
  if (options["no markers"] || String(options.mark || "").trim().toLowerCase() === "none") return false;
  // `\addplot+` only says that the active cycle-list style is appended to
  // this plot. It does not itself request a marker. A custom cycle list may
  // contain only color/dash entries, and `mark={}` explicitly disables one.
  return Boolean(options.scatter || options.mark || axisPlotHandler(options, axisOptions) === "only marks");
}

export function scatterClassOptionsForPoint(options = {}, point = {}) {
  const rawClasses = options["scatter/classes"];
  const meta = String(point.meta ?? "").trim();
  if (!rawClasses || rawClasses === true || !meta) return options;

  for (const entry of splitTopLevel(String(rawClasses), ",")) {
    const match = entry.trim().match(/^([^=]+?)\s*=\s*\{([\s\S]*)\}$/);
    if (!match || match[1].trim() !== meta) continue;
    return { ...options, ...parseOptions(match[2]) };
  }
  return options;
}

export function renderPlotMark(point, options = {}, plotIndex = 0, inks, clipOption = plotMarkClipOption(options)) {
  const mark = String(options.mark || (options.scatter ? "*" : "*")).trim().toLowerCase();
  const localOptions = plotMarkLocalOptions(options);
  const effectiveOptions = { ...options, ...localOptions };
  const mappedColor = String(options["pgfplots scatter mapped color"] || "").trim();
  const defaultStroke = mappedColor ? `${mappedColor}!80!black` : inks?.stroke ?? plotColorValue(selectPlotColor(options, plotIndex));
  const defaultFill = mappedColor || (inks?.fill ?? plotColorValue(selectPlotMarkFillColor(options, plotIndex)));
  const size = axisMarkRadius(effectiveOptions);
  const splitGeometry = splitFillPlotMarkGeometry(mark, size);
  const seriesPaint = splitGeometry ? filledPlotPaint(options) : null;
  const splitPaint = seriesPaint && filledPlotPaint(localOptions, {}, { inherited: {
    currentColor: seriesPaint.currentColor,
    stroke: mappedColor || inks ? defaultStroke : seriesPaint.mark.stroke,
    fill: mappedColor || inks ? defaultFill : seriesPaint.mark.fill
  } });
  const stroke = splitPaint?.mark.stroke ?? localMarkColor(localOptions, "draw", defaultStroke);
  const fill = splitPaint?.mark.fill ?? localMarkColor(localOptions, "fill", defaultFill);
  const localPaint = [...(inks?.alpha || []), ...plotMarkPaintOptions(localOptions)];
  const lineWidth = plotLineWidthOption(localOptions) || plotLineWidthOption(options);
  if (mark === "text") {
    return renderTextPlotMark(point, options, stroke, clipOption);
  }
  const customOperations = customPlotMarkOperations(
    mark,
    options["tikzkit plot mark declarations"] || {},
    size
  );
  // Stock PGF marks use pgfusepathqstroke/qfillstroke: their path geometry,
  // but not an extra half pen width, contributes to the picture bounds.
  // User declarations can use ordinary paint, so keep their existing bounds.
  const quickPath = customOperations ? "" : "tikzkit quick path";
  const filledStyle = joinOptions(["axis mark", quickPath, `draw=${stroke}`, `fill=${fill}`, "fill opacity=1", lineWidth, clipOption, ...localPaint]);
  const strokedStyle = joinOptions(["axis mark", quickPath, `draw=${stroke}`, lineWidth, clipOption, ...localPaint.filter((option) => !option.startsWith("fill="))]);
  const fillOnlyStyle = joinOptions(["axis mark", "draw=none", `fill=${fill}`, "fill opacity=1", clipOption, ...localPaint.filter((option) => !option.startsWith("draw="))]);
  if (customOperations) {
    return customOperations.map((operation) => {
      const commands = transformPlotMarkCommands(
        placePlotMarkCommands(operation.commands, point),
        point,
        localOptions
      );
      const style = operation.fill
        ? operation.stroke
          ? filledStyle
          : fillOnlyStyle
        : strokedStyle;
      return `${operation.fill && !operation.stroke ? "\\fill" : "\\draw"}[${style}] ${formatAxisPathCommands(commands)};`;
    }).join("");
  }
  if (mark === "x") {
    const diagonal = size / Math.SQRT2;
    return `\\draw[${strokedStyle}] ${formatAxisPathCommands(transformPlotMarkCommands([
      markMove(point, -diagonal, -diagonal), markLine(point, diagonal, diagonal),
      markMove(point, -diagonal, diagonal), markLine(point, diagonal, -diagonal)
    ], point, localOptions))};`;
  }
  if (mark === "+") {
    return `\\draw[${strokedStyle}] ${formatAxisPathCommands(transformPlotMarkCommands([
      markMove(point, -size, 0), markLine(point, size, 0),
      markMove(point, 0, -size), markLine(point, 0, size)
    ], point, localOptions))};`;
  }
  if (splitGeometry) {
    const secondary = splitPlotMarkColor(options, localOptions, splitPaint.currentColor);
    return renderSplitFillMark(point, splitGeometry, strokedStyle, fill, secondary, localOptions, clipOption, localPaint);
  }
  if (datavisualizationIsMercedesMark(mark)) {
    return datavisualizationAxisMercedesMark(point, strokedStyle, mark, size, localOptions);
  }
  const basicGeometry = basicPlotMarkGeometry(mark, size);
  if (basicGeometry) {
    const style = basicGeometry.filled ? filledStyle : strokedStyle;
    return `\\draw[${style}] ${formatPlotMarkGeometry(basicGeometry, point, localOptions)};`;
  }
  const circleGeometry = { primitives: [{ type: "circle", radius: size }], filled: mark !== "o" };
  return `\\draw[${mark === "o" ? strokedStyle : filledStyle}] ${formatPlotMarkGeometry(circleGeometry, point, localOptions)};`;
}

function renderTextPlotMark(point, options, color, clip) {
  const model = textPlotMarkModel(options);
  const nodeOptions = textPlotMarkNodeOptions(model);
  if (!Object.hasOwn(nodeOptions, "text") && !Object.hasOwn(nodeOptions, "color")) {
    nodeOptions.text = color;
  }
  const style = joinOptions([...Object.entries(nodeOptions).map(formatTikzOption), clip]);
  return `\\node[${style}] at ${formatAxisPoint(point)} {${model.text}};`;
}

function plotMarkClipOption(options = {}) {
  const raw = options["tikzkit clip rect"];
  if (raw === undefined || raw === null || raw === true || raw === false) return "";
  const value = String(raw).trim();
  return value ? `tikzkit clip rect=${value}` : "";
}

function formatTikzOption([key, value]) {
  if (value === false || value === undefined || value === null) return "";
  if (value === true || value === "") return key;
  return `${key}=${value}`;
}

export function datavisualizationIsMercedesMark(mark) {
  return String(mark || "").trim().toLowerCase().startsWith("mercedes star");
}

export function axisMarkRadius(options = {}) {
  const raw = options["mark size"] ?? options.markSize ?? "2pt";
  const text = String(raw ?? "").trim().replace(/^\{([\s\S]*)\}$/, "$1").trim();
  const value = /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text) ? parseDimension(`${text}pt`, {}) : parseDimension(text, {});
  return Number.isFinite(value) && value > 0 ? value : parseDimension("2pt", {});
}

function renderSplitFillMark(point, geometry, strokedStyle, fill, secondaryFill, localOptions, clip, localPaint) {
  const fillStyle = (color) => joinOptions([
    "axis mark",
    "draw=none",
    `fill=${color}`,
    "fill opacity=1",
    clip,
    ...localPaint
  ]);
  // Materialize the controls before the transform, including the circle's
  // starting point: rotation can move the dash seam even on a round outline.
  const path = part => formatAxisPathCommands(transformPlotMarkCommands(
    plotMarkGeometryCommands(part, point), point, localOptions));
  const items = [];
  if (geometry.primary) items.push(`\\fill[${fillStyle(fill)}] ${path(geometry.primary)};`);
  if (secondaryFill) {
    items.push(`\\fill[${fillStyle(secondaryFill)}] ${path(geometry.secondary)};`);
  }
  items.push(`\\draw[${strokedStyle}] ${path(geometry.outline)};`);
  return items.join("");
}

function plotMarkRotation(options = {}) {
  const direct = Number(options.rotate);
  if (Number.isFinite(direct)) return direct;
  const raw = options["mark options"];
  if (!raw || raw === true) return 0;
  const value = Number(parseOptions(stripOptionBraces(raw)).rotate);
  return Number.isFinite(value) ? value : 0;
}

function formatPlotMarkGeometry(geometry, point, localOptions = {}) {
  if (!plotMarkHasAffineTransform(localOptions)) {
    return formatPlacedPlotMarkGeometry(placePlotMarkGeometry(geometry, point, plotMarkRotation(localOptions)));
  }
  const commands = plotMarkGeometryCommands(geometry, point);
  return formatAxisPathCommands(transformPlotMarkCommands(commands, point, localOptions));
}

function formatPlacedPlotMarkGeometry(placed) {
  return placed.primitives.map((primitive) => {
    if (primitive.type === "circle") {
      return `${formatAxisPoint(primitive.center)} circle(${formatAxisCoordinate(primitive.radius)})`;
    }
    if (primitive.type === "cubicPath") {
      const curves = primitive.curves.map((curve) =>
        ` .. controls ${formatAxisPoint(curve.c1)} and ${formatAxisPoint(curve.c2)} .. ${formatAxisPoint(curve.to)}`
      ).join("");
      return `${formatAxisPoint(primitive.start)}${curves}${primitive.closed ? " -- cycle" : ""}`;
    }
    const [first, ...rest] = primitive.points;
    const path = [formatAxisPoint(first), ...rest.map((item) => formatAxisPoint(item))].join(" -- ");
    return primitive.closed ? `${path} -- cycle` : path;
  }).join(" ");
}

function plotMarkHasAffineTransform(options = {}) {
  return ["scale", "xscale", "yscale", "xslant", "yslant", "xshift", "yshift"]
    .some((key) => options[key] !== undefined);
}

function stripOptionBraces(value) {
  const text = String(value || "").trim();
  return text.startsWith("{") && text.endsWith("}") ? text.slice(1, -1).trim() : text;
}

function datavisualizationAxisMercedesMark(point, style, mark, size, localOptions = {}) {
  const flipped = String(mark || "").toLowerCase().includes("flipped");
  const angles = flipped ? [-90, 30, 150] : [90, 210, 330];
  const commands = angles.flatMap((angle) => [
    { type: "moveTo", x: point.x, y: point.y },
    markLine(point, Math.cos((angle * Math.PI) / 180) * size, Math.sin((angle * Math.PI) / 180) * size)
  ]);
  const spokes = formatAxisPathCommands(transformPlotMarkCommands(commands, point, localOptions));
  return `\\draw[${style}] ${spokes};`;
}

function markMove(point, x, y) {
  return { type: "moveTo", ...offsetPoint(point, x, y) };
}

function markLine(point, x, y) {
  return { type: "lineTo", ...offsetPoint(point, x, y) };
}

function localMarkColor(options, key, fallback) {
  const raw = options[key] ?? options.color;
  return raw === undefined || raw === null || raw === true ? fallback : plotColorValue(raw);
}

function plotMarkPaintOptions(options = {}) {
  const supported = [
    "opacity", "draw opacity", "fill opacity", "line cap", "line join",
    "dash pattern", "dashed", "densely dashed", "loosely dashed",
    "dotted", "densely dotted", "loosely dotted"
  ];
  return supported.flatMap((key) => {
    const value = options[key];
    if (value === undefined || value === null || value === false) return [];
    return [value === true ? key : `${key}=${value}`];
  });
}

function offsetPoint(point, x, y) {
  return { x: point.x + x, y: point.y + y };
}
