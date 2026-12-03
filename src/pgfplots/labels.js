import { parseDimension } from "../engine/math.js";
import { parseOptions, splitTopLevel } from "../engine/options.js";
import { formatAxisPoint, joinOptions } from "./format.js";
import { pgfplotsPictureFontScale, pgfplotsRoleFontCommand } from "./fonts.js";
import { axisTickLabelNormalExtent } from "./geometry.js";
import { pgfplotsAxisHidden, pgfplotsUsesNative2DText } from "./axisOptions.js";
import { pgfplotsCompatAtLeast, pgfplotsCompatLevel } from "./compat.js";
import { parseTikzFontPatch } from "../tex/fontSpec.js";
import { layoutNativeTextRun } from "../tex/textBox.js";
import { measurePlainTextTeXBoxPt } from "../tikz/textMetrics.js";
import { axisZeroValue } from "./ranges.js";
import { normalizedTickAlignment, pgfplotsTickSides } from "./ticks.js";

const PGFPLOTS_AXIS_TITLE_SHIFT = parseDimension("6pt", {});
const PGFPLOTS_MIDDLE_AXIS_MATH_LABEL_BOTTOM_PADDING = "1.98pt";
const PGFPLOTS_PLAIN_AXIS_LABEL_WIDTH_SCALE = 1.06;
const PGFPLOTS_ABSOLUTE_XLABEL_SHIFT = parseDimension("15pt", {});
const PGFPLOTS_ABSOLUTE_YLABEL_SHIFT = parseDimension("35pt", {});

export function createAxisLabelModel(axisOptions = {}) {
  return {
    title: axisOptions.title || "",
    x: axisOptions.xlabel || axisOptions["x label"] || "",
    y: axisOptions.ylabel || axisOptions["y label"] || "",
    z: axisOptions.zlabel || axisOptions["z label"] || ""
  };
}

export function renderAxisLabels(axisOptions = {}, ranges = {}, geometry = {}, tickOffsets = {}) {
  const commands = [];
  const xOffset = Math.max(0.28, geometry.width * 0.035);
  const yOffset = Math.max(0.22, geometry.height * 0.06);
  const nativeText = pgfplotsUsesNative2DText(axisOptions);
  const xAxisMiddle = isAxisLineMiddle(axisOptions, "x");
  const yAxisMiddle = isAxisLineMiddle(axisOptions, "y");
  const labelFont = (axis) => roleFontOption("axisLabel", axisOptions, axisLabelFontOption(axisOptions, axis));
  const titleFont = roleFontOption("title", axisOptions, fontFromStyle(axisOptions["title style"]) || axisOptions["axis title font"]);
  const xLabelOffset = parseAxisLabelOffset(
    axisOptions["x axis label offset"],
    tickOffsets.x ?? defaultXAxisLabelOffset(axisOptions, geometry, yOffset, xAxisMiddle)
  );
  const datavisLabelPlacement = String(axisOptions["datavis axis label placement"] || "").trim().toLowerCase();
  if (datavisLabelPlacement === "end") {
    const cleanAxisOffset = axisOptions["datavis clean axes"] ? parseAxisCleanPadding(axisOptions) : 0;
    if (axisOptions.xlabel && !pgfplotsAxisHidden(axisOptions, "x")) {
      const point = offsetPoint(geometry.mapPoint({ x: ranges.xMax, y: ranges.yMin }), Math.max(0.08, xOffset * 0.25), -cleanAxisOffset);
      commands.push(`\\node[${joinOptions(["axis label", labelFont("x") ? `font=${labelFont("x")}` : "", "anchor=west"])}] at ${formatAxisPoint(point)} {${axisLabelText(axisOptions.xlabel)}};`);
    }
    if (axisOptions.ylabel && !pgfplotsAxisHidden(axisOptions, "y")) {
      const point = offsetPoint(geometry.mapPoint({ x: ranges.xMin, y: ranges.yMax }), -cleanAxisOffset, Math.max(0.26, yOffset * 1.1));
      commands.push(`\\node[${joinOptions(["axis label", labelFont("y") ? `font=${labelFont("y")}` : "", "anchor=south"])}] at ${formatAxisPoint(point)} {${axisLabelText(axisOptions.ylabel)}};`);
    }
    if (axisOptions.title) {
      const point = offsetPoint(geometry.mapPoint({ x: (ranges.xMin + ranges.xMax) / 2, y: ranges.yMax }), 0, yOffset);
      commands.push(`\\node[${joinOptions(["axis label", titleFont ? `font=${titleFont}` : "", "anchor=south"])}] at ${formatAxisPoint(point)} {${axisLabelText(axisOptions.title)}};`);
    }
    return commands;
  }
  const labelRanges = (xAxisMiddle || yAxisMiddle) && (geometry.lineRanges || geometry.transformRanges)
    ? geometry.lineRanges || geometry.transformRanges
    : ranges;
  const finalRanges = geometry.transformRanges || ranges;
  // Box descriptions use the displayed frame, not the surveyed data extrema.
  // Enlargement can move the first bar well inside that frame.
  const boxRanges = datavisLabelPlacement ? ranges : geometry.lineRanges || finalRanges;
  const nearTickFrame = !datavisLabelPlacement && !axisOptions["pgfplots 3d surface"] && pgfplotsLabelsNearTicks(axisOptions);
  const yAxis = axisZeroValue(finalRanges, "y");
  const xAxis = axisZeroValue(finalRanges, "x");
  if (axisOptions.xlabel && !pgfplotsAxisHidden(axisOptions, "x")) {
    const xlabelStyle = axisLabelStyle(axisOptions, "x");
    const rotation = axisLabelRotation(xlabelStyle, null);
    const nearFrame = !xAxisMiddle && nearTickFrame;
    const upper = nearFrame && pgfplotsTickSides(axisOptions, "x").labelUpper;
    const point = xAxisMiddle
      ? geometry.mapPoint({ x: labelRanges.xMax, y: yAxis })
      : nearFrame ? tickSideTitlePoint(geometry, boxRanges, "x", upper, xLabelOffset)
      : offsetPoint(geometry.mapPoint({ x: (boxRanges.xMin + boxRanges.xMax) / 2, y: boxRanges.yMin }), 0, -xLabelOffset);
    const anchor = xAxisMiddle ? "south east" : nearFrame ? inwardTitleAnchor("x", upper, rotation) : "north";
    const placement = applyAxisLabelStyle(point, anchor, xlabelStyle, {
      geometry,
      xOffset,
      yOffset,
      defaultAtShift: !xAxisMiddle && !pgfplotsLabelsNearTicks(axisOptions)
        ? { x: 0, y: -PGFPLOTS_ABSOLUTE_XLABEL_SHIFT } : undefined,
      defaultHorizontal: xAxisMiddle ? "right" : "center",
      defaultVertical: xAxisMiddle ? "above" : "below"
    });
    const labelOptions = [
      "axis label",
      "tikzkit layout bbox",
      ...(!nativeText ? middleAxisMathLabelLayoutOptions(axisOptions.xlabel, xlabelStyle, xAxisMiddle) : []),
      `anchor=${placement.anchor}`,
      ...axisLabelVisualOptions(xlabelStyle),
      ...plainLabelWidthOptions(axisLabelText(axisOptions.xlabel, xlabelStyle), nativeText, labelFont("x"))
    ];
    if (rotation !== null) labelOptions.push(`rotate=${rotation}`);
    if (labelFont("x")) labelOptions.push(`font=${labelFont("x")}`);
    commands.push(`\\node[${joinOptions(labelOptions)}] at ${formatAxisPoint(placement.point)} {${axisLabelText(axisOptions.xlabel, xlabelStyle)}};`);
  }
  if (axisOptions.ylabel && !pgfplotsAxisHidden(axisOptions, "y")) {
    const ylabelStyle = axisLabelStyle(axisOptions, "y");
    const defaultRotation = yAxisMiddle || datavisLabelPlacement === "upright" ? null : 90;
    const rotation = axisLabelRotation(ylabelStyle, defaultRotation);
    const boxedYLabel = datavisLabelPlacement !== "upright" && !yAxisMiddle && (nativeText || !isLeftOpenAxis(axisOptions));
    const nearTicks = pgfplotsLabelsNearTicks(axisOptions);
    const nearFrame = !yAxisMiddle && nearTickFrame;
    const upper = nearFrame && pgfplotsTickSides(axisOptions, "y").labelUpper;
    const ylabelXOffset =
      datavisLabelPlacement === "upright" && !yAxisMiddle
        ? (axisOptions["datavis clean axes"] ? parseAxisCleanPadding(axisOptions) : 0) + Math.max(0.48, xOffset * 1.8)
        : isLeftOpenAxis(axisOptions) && !nativeText
          ? Math.max(xOffset * 1.65, 0.7)
          : nearTicks
            // `ylabel near ticks`: at={(ticklabel cs:0.5)}, anchor=near ticklabel.
            ? axisTickOutwardProjection(axisOptions, "y") +
              axisTickLabelNormalExtent(axisOptions, "y", ranges, { width: geometry.width, height: geometry.height })
            // `ylabel absolute`: at={(0,0.5)}, xshift=-35pt, rotate=90.
            : PGFPLOTS_ABSOLUTE_YLABEL_SHIFT;
    const point = yAxisMiddle
      ? geometry.mapPoint({ x: xAxis, y: labelRanges.yMax })
      : nearFrame ? tickSideTitlePoint(geometry, boxRanges, "y", upper, tickOffsets.y ?? ylabelXOffset)
      : offsetPoint(geometry.mapPoint({ x: boxRanges.xMin, y: (boxRanges.yMin + boxRanges.yMax) / 2 }), -ylabelXOffset, 0);
    const defaultYLabelAnchor = yAxisMiddle
      ? "north west"
      : boxedYLabel && nearTicks
        ? inwardTitleAnchor("y", upper, rotation)
        : rotation !== null ? "center" : "east";
    const placement = applyAxisLabelStyle(
      point,
      defaultYLabelAnchor,
      ylabelStyle,
      {
      geometry,
      xOffset,
      yOffset,
      defaultRotation,
      defaultAtShift: !yAxisMiddle && !pgfplotsLabelsNearTicks(axisOptions)
        ? { x: -PGFPLOTS_ABSOLUTE_YLABEL_SHIFT, y: 0 } : undefined,
      defaultHorizontal: yAxisMiddle ? "right" : "left",
      defaultVertical: yAxisMiddle ? "below" : "center"
      }
    );
    const labelOptions = [
      "axis label",
      "tikzkit layout bbox",
      `anchor=${placement.anchor}`,
      ...axisLabelVisualOptions(ylabelStyle),
      ...plainLabelWidthOptions(axisLabelText(axisOptions.ylabel, ylabelStyle), nativeText, labelFont("y")),
      ...(!nativeText ? middleAxisPlainYLabelLayoutOptions(axisOptions.ylabel, ylabelStyle, yAxisMiddle, geometry) : [])
    ];
    if (labelFont("y")) labelOptions.push(`font=${labelFont("y")}`);
    if (rotation !== null) labelOptions.push(`rotate=${rotation}`);
    commands.push(`\\node[${joinOptions(labelOptions)}] at ${formatAxisPoint(placement.point)} {${axisLabelText(axisOptions.ylabel, ylabelStyle)}};`);
  }
  if (axisOptions.title) {
    const titleStyle = axisOptions["title style"];
    const titleStyleOptions = parseOptions(String(titleStyle || ""));
    const styledPoint = axisDescriptionPoint(titleStyleOptions.at, geometry);
    const titleRanges = geometry.transformRanges || ranges;
    const basePoint = styledPoint || geometry.mapPoint({
      x: (titleRanges.xMin + titleRanges.xMax) / 2,
      y: titleRanges.yMax
    });
    const defaultShift = axisTitleDefaultShift(axisOptions);
    const point = offsetPoint(
      basePoint,
      explicitStyleShift(titleStyleOptions.xshift, 0),
      defaultShift + explicitStyleShift(titleStyleOptions.yshift, 0)
    );
    const titleOptions = [
      "axis label",
      "tikzkit layout bbox",
      titleFont ? `font=${titleFont}` : "",
      `anchor=${String(titleStyleOptions.anchor || "south").trim()}`,
      ...axisLabelVisualOptions(titleStyle)
    ];
    commands.push(`\\node[${joinOptions(titleOptions)}] at ${formatAxisPoint(point)} {${axisLabelText(axisOptions.title, titleStyle)}};`);
  }
  return commands;
}

function axisTitleDefaultShift(axisOptions = {}) {
  const explicit = axisOptions["every axis title shift"];
  if (explicit !== undefined && explicit !== null && String(explicit).trim()) {
    const parsed = parseDimension(String(explicit), {});
    if (Number.isFinite(parsed)) return parsed;
  }
  if (axisOptions.footnotesize || axisOptions.tiny) return 0;
  return PGFPLOTS_AXIS_TITLE_SHIFT;
}

function axisLabelFontOption(axisOptions = {}, axis) {
  const values = [
    axisOptions["axis label font"],
    fontFromStyle(axisLabelStyle(axisOptions, axis)),
    axisOptions[`${axis} label font`]
  ];
  return values.filter((value) => value !== undefined && value !== null && String(value).trim()).at(-1) || "";
}

// PGF's label style and the two axis-specific aliases append to the same
// every-axis-label style. Preserve their source order rather than choosing
// one alias, which used to drop shared colors, inner sep and alias fonts.
function axisLabelStyle(axisOptions, axis) {
  const styles = [];
  for (const [key, value] of Object.entries(axisOptions)) {
    if (["label style", `${axis} label style`, `${axis}label style`].includes(key) && value !== true && value != null) {
      styles.push(...(Array.isArray(value) ? value : [value]));
    }
  }
  return styles.join(",");
}

function fontFromStyle(raw) {
  if (raw === undefined || raw === null || raw === true || raw === false) return "";
  return String(parseOptions(String(raw).trim().replace(/^\{([\s\S]*)\}$/, "$1")).font || "").trim();
}

function roleFontOption(role, axisOptions, explicit) {
  const inherited = String(axisOptions.font || "").trim();
  if (pgfplotsPictureFontScale(axisOptions) === 1 && !String(explicit || "").trim() && !inherited && !hasPgfplotsFontProfile(axisOptions)) return "";
  return pgfplotsRoleFontCommand(role, axisOptions, explicit);
}

function hasPgfplotsFontProfile(axisOptions = {}) {
  return ["normalsize", "small", "footnotesize", "tiny"].some((name) => axisOptions[name]);
}

function isAxisLineMiddle(axisOptions = {}, axis) {
  const explicit = axisOptions[`axis ${axis} line`] ?? axisOptions[`axis ${axis} line*`];
  const raw = explicit ?? axisOptions["axis lines"] ?? axisOptions["axis lines*"] ?? axisOptions.axis ?? axisOptions.axisLines;
  const mode = String(raw || "").trim().toLowerCase();
  return mode === "middle" || mode === "center";
}

function middleAxisMathLabelLayoutOptions(value, rawStyle, middleAxis) {
  if (!middleAxis || !String(value ?? "").includes("$")) return [];
  const style = parseOptions(String(rawStyle || ""));
  const at = String(style.at || "");
  const anchor = String(style.anchor || "").trim().toLowerCase();
  if (!/axis\s+description\s+cs/i.test(at) || (anchor && anchor !== "north")) return [];
  // PGF includes the full TeX math strut below a north-anchored axis
  // description. SVG text metrics omit that invisible descent unless the
  // layout box reserves it explicitly.
  return [`tikzkit layout bbox bottom padding=${PGFPLOTS_MIDDLE_AXIS_MATH_LABEL_BOTTOM_PADDING}`];
}

function plainLabelWidthOptions(value, nativeText, fontCommand) {
  const text = String(value ?? "").trim();
  if (!text || text.includes("$")) return [];
  if (nativeText && layoutNativeTextRun({ raw:text, text }, parseTikzFontPatch(fontCommand))) return ["tikzkit text width scale=1"];
  // Axis descriptions use the TeX font's physical width. The renderer's
  // generic serif fallback compression predates the bundled CMU fonts and
  // visibly shortens both horizontal labels and rotated y-axis labels. The
  // calibrated value follows local PGFPlots/tikztosvg y-label node widths.
  return [`tikzkit text width scale=${PGFPLOTS_PLAIN_AXIS_LABEL_WIDTH_SCALE}`];
}

function middleAxisPlainYLabelLayoutOptions(value, rawStyle, yAxisMiddle, geometry) {
  if (!yAxisMiddle || !axisDescriptionPoint(parseOptions(String(rawStyle || "")).at, geometry)) return [];
  const text = axisLabelText(value, rawStyle);
  if (!text || text.includes("$")) return [];
  const measured = measurePlainTextTeXBoxPt(text, { fontSizePt: 10 });
  const paddingPt = Math.max(0, (Number(measured?.width) || 0) * (PGFPLOTS_PLAIN_AXIS_LABEL_WIDTH_SCALE - 1) / 2);
  if (!(paddingPt > 0)) return [];
  // The renderer widens plain glyph runs but keeps the TeX anchor metric so
  // coordinate placement stays stable. PGF's node bbox includes half of that
  // extra advance on the label-side of a north-west description node.
  return [`tikzkit layout bbox left padding=${paddingPt.toFixed(4)}pt`];
}

function parseAxisLabelOffset(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = parseDimension(String(value), {});
  return Number.isFinite(parsed) ? parsed : fallback;
}

function defaultXAxisLabelOffset(axisOptions = {}, geometry = {}, fallback, middleAxis) {
  if (middleAxis) return fallback;
  // `xlabel absolute` (the initial compat level): at={(0.5,0)}, below, yshift=-15pt.
  if (!pgfplotsLabelsNearTicks(axisOptions)) return PGFPLOTS_ABSOLUTE_XLABEL_SHIFT;
  const tickProjection = axisTickOutwardProjection(axisOptions, "x");
  const tickFont = pgfplotsRoleFontCommand("tick", axisOptions, axisTickLabelFontOption(axisOptions, "x"));
  const tickFontSizePt = Number(parseTikzFontPatch(tickFont).sizePt) || 10;
  // `xlabel near ticks` resolves through PGFPlots' `ticklabel cs`: it shifts
  // by the whole largest tick-label node, not just a glyph's cap height.
  // The unstyled TikZ node has the default .3333em inner separation on both
  // sides. At 10pt, a CMR digit hbox is 6.4444pt tall, so a typical label
  // needs about 13.11pt in the outward normal direction.
  const tickGlyphHeight = parseDimension(`${tickFontSizePt * 0.64444}pt`, {});
  const defaultTickInnerSep = parseDimension(`${tickFontSizePt * 0.3333}pt`, {});
  const tickInnerSep = explicitTickLabelInnerSep(axisOptions, "x") || defaultTickInnerSep;
  return Math.max(fallback, tickProjection + tickGlyphHeight + tickInnerSep * 2);
}

// PGFPlots' `compat/labels`: the initial `default` level maps to `pre 1.3`,
// which installs `xlabel absolute`/`ylabel absolute`; 1.3 and newer install
// `xlabel near ticks`/`ylabel near ticks`.
function pgfplotsLabelsNearTicks(axisOptions = {}) {
  return pgfplotsCompatAtLeast(pgfplotsCompatLevel(axisOptions), "1.3");
}

// How far a major tick reaches outside the axis line, which `ticklabel cs`
// adds before the tick labels.
function axisTickOutwardProjection(axisOptions = {}, axis) {
  const tickLength = parseDimension(String(axisOptions["major tick length"] || axisOptions.tickwidth || "0.15cm"), {});
  const alignment = normalizedTickAlignment(axisOptions, axis);
  if (alignment === "outside") return tickLength;
  if (alignment === "center") return tickLength / 2;
  return 0;
}

// ticklabel cs:0.5 bisects the displayed edge, not the numerical data range
// (those midpoints differ on a log scale). The normal is in canvas coordinates.
function tickSideTitlePoint(geometry, ranges, axis, upper, distance) {
  const outward = upper ? distance : -distance;
  if (geometry.mapAxisDescriptionPoint) {
    const side = upper ? 1 : 0;
    const mid = geometry.mapAxisDescriptionPoint(axis === "x" ? { x: 0.5, y: side } : { x: side, y: 0.5 });
    return offsetPoint(mid, axis === "x" ? 0 : outward, axis === "x" ? outward : 0);
  }
  const a = geometry.mapPoint({ x: ranges.xMin, y: ranges.yMin });
  const b = geometry.mapPoint({ x: ranges.xMax, y: ranges.yMax });
  const edge = upper ? Math.max : Math.min;
  return axis === "x"
    ? { x: (a.x + b.x) / 2, y: edge(a.y, b.y) + outward }
    : { x: edge(a.x, b.x) + outward, y: (a.y + b.y) / 2 };
}

function inwardTitleAnchor(axis, upper, rotation) {
  const quarterTurn = Number(rotation || 0) / 90;
  if (!Number.isInteger(quarterTurn)) return `near ${axis}ticklabel${upper ? " opposite" : ""}`;
  const inward = (axis === "x" ? 1 : 0) + (upper ? 2 : 0);
  return ["east", "north", "west", "south"][((inward - quarterTurn) % 4 + 4) % 4];
}

function axisTickLabelFontOption(axisOptions = {}, axis) {
  const styles = [
    axisOptions["axis tick label font"],
    fontFromStyle(axisOptions["tick label style"]),
    fontFromStyle(axisOptions["ticklabel style"]),
    fontFromStyle(axisOptions.ticklabelStyle),
    axisOptions[`${axis} tick label font`],
    axisOptions[`${axis}ticklabel font`],
    fontFromStyle(axisOptions[`${axis} tick label style`]),
    fontFromStyle(axisOptions[`${axis}ticklabel style`])
  ];
  return styles.filter((value) => value !== undefined && value !== null && String(value).trim()).at(-1) || "";
}

function explicitTickLabelInnerSep(axisOptions = {}, axis) {
  const values = [
    axisOptions["axis tick label inner sep"],
    styleOption(axisOptions["tick label style"], "inner sep"),
    styleOption(axisOptions["ticklabel style"], "inner sep"),
    styleOption(axisOptions.ticklabelStyle, "inner sep"),
    styleOption(axisOptions[`${axis} tick label style`], "inner sep"),
    styleOption(axisOptions[`${axis}ticklabel style`], "inner sep")
  ].filter((value) => value !== undefined && value !== null && value !== true && value !== false && String(value).trim());
  if (!values.length) return 0;
  const parsed = parseDimension(String(values.at(-1)), {});
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function styleOption(rawStyle, key) {
  if (rawStyle === undefined || rawStyle === null || rawStyle === true || rawStyle === false) return undefined;
  return parseOptions(String(rawStyle))[key];
}

function axisLabelRotation(rawStyle, fallback) {
  let rotation = fallback;
  for (const part of splitTopLevel(String(rawStyle || ""), ",")) {
    const raw = parseOptions(part).rotate;
    if (raw === undefined || raw === true || raw === false) continue;
    const value = Number(raw);
    if (Number.isFinite(value)) rotation = (rotation || 0) + value;
  }
  return rotation;
}

function axisLabelText(value, rawStyle = "") {
  const text = String(value ?? "");
  if (!text.includes("\\\\")) return text;
  const options = parseOptions(String(rawStyle || ""));
  if (options.align || options["text width"]) return text;
  return inlineTextLineBreaks(text);
}

function inlineTextLineBreaks(text) {
  let output = "";
  let inMath = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "$" && text[index - 1] !== "\\") {
      inMath = !inMath;
      output += char;
      continue;
    }
    if (!inMath && char === "\\" && text[index + 1] === "\\") {
      output = output.replace(/\s+$/, "");
      output += " ";
      index += 1;
      while (/\s/.test(text[index + 1] || "")) index += 1;
      continue;
    }
    output += char;
  }
  return output.replace(/[ \t]{2,}/g, " ").trim();
}

function applyAxisLabelStyle(point, anchor, rawStyle, placement) {
  const rawStyleText = String(rawStyle || "");
  const style = rawStyleText.toLowerCase();
  const next = { point: { ...point }, anchor };
  if (!style.trim()) return next;
  const styleOptions = parseOptions(rawStyleText);
  const atPoint = axisDescriptionPoint(styleOptions.at, placement.geometry);
  if (atPoint) {
    next.point = atPoint;
    next.point.x += placement.defaultAtShift?.x || 0;
    next.point.y += placement.defaultAtShift?.y || 0;
  }
  // TikZ transformations compose; a later xshift does not erase an earlier
  // absolute-label shift. PGF postmultiplies each transform: shifts after
  // rotation act in the rotated axes, including the default ylabel rotation.
  let rotation = placement.defaultRotation || 0;
  for (const part of splitTopLevel(rawStyleText, ",")) {
    const transform = parseOptions(part);
    if (transform.rotate !== undefined && Number.isFinite(Number(transform.rotate))) rotation += Number(transform.rotate);
    const radians = rotation * Math.PI / 180;
    const dx = explicitStyleShift(transform.xshift, 0), dy = explicitStyleShift(transform.yshift, 0);
    next.point.x += Math.cos(radians) * dx - Math.sin(radians) * dy;
    next.point.y += Math.sin(radians) * dx + Math.cos(radians) * dy;
  }
  let horizontal = anchor.includes("east") ? "east" : anchor.includes("west") ? "west" : "";
  let vertical = anchor.includes("north") ? "north" : anchor.includes("south") ? "south" : "";
  if (/\bleft\b/.test(style) && placement.defaultHorizontal !== "left") {
    next.point.x -= placement.xOffset * 1.2;
    horizontal = "east";
  }
  if (/\bright\b/.test(style)) {
    next.point.x += placement.xOffset * (placement.defaultHorizontal === "right" ? 2.5 : 1.2);
    horizontal = "west";
  }
  if (/\bbelow\b/.test(style) && placement.defaultVertical !== "below") {
    next.point.y -= placement.yOffset * 0.6;
    vertical = "north";
  }
  if (/\babove\b/.test(style) && placement.defaultVertical !== "above") {
    next.point.y += placement.yOffset * 0.6;
    vertical = "south";
  }
  const explicitAnchor = styleOptions.anchor ? String(styleOptions.anchor).trim() : "";
  next.anchor = explicitAnchor || [vertical, horizontal].filter(Boolean).join(" ") || anchor;
  return next;
}

function axisLabelVisualOptions(rawStyle) {
  if (rawStyle === undefined || rawStyle === null || rawStyle === true || rawStyle === false) return [];
  const options = parseOptions(String(rawStyle));
  const textColor = options.text || options.color;
  return [
    textColor ? `text=${textColor}` : "",
    options.align ? `align=${options.align}` : "",
    options["inner sep"] !== undefined ? `inner sep=${options["inner sep"]}` : "",
    options["text width"] !== undefined ? `text width=${options["text width"]}` : ""
  ].filter(Boolean);
}

function explicitStyleShift(raw, fallback) {
  if (raw === undefined || raw === null || raw === true || raw === false || String(raw).trim() === "") return fallback;
  const parsed = parseDimension(String(raw), {});
  return Number.isFinite(parsed) ? parsed : fallback;
}

function isLeftOpenAxis(axisOptions = {}) {
  const global = String(axisOptions["axis lines"] ?? axisOptions["axis lines*"] ?? axisOptions.axis ?? "")
    .trim()
    .toLowerCase();
  if (global === "left") return true;
  const yLine = String(axisOptions["axis y line"] ?? axisOptions["axis y line*"] ?? "")
    .trim()
    .toLowerCase();
  return yLine === "left";
}

export function axisDescriptionPoint(rawAt, geometry = {}) {
  if (rawAt === undefined || rawAt === null || rawAt === true || rawAt === false) return null;
  const text = String(rawAt).trim().replace(/^\{([\s\S]*)\}$/, "$1").trim();
  const match = text.match(/^\(([\s\S]*)\)$/);
  if (!match) return null;
  const coordinate = match[1].replace(/^\s*axis\s+description\s+cs\s*:\s*/i, "");
  const parts = splitTopLevel(coordinate, ",");
  if (parts.length < 2) return null;
  const x = Number(String(parts[0]).trim());
  const y = Number(String(parts[1]).trim());
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (typeof geometry.mapAxisDescriptionPoint === "function") {
    return geometry.mapAxisDescriptionPoint({ x, y });
  }
  const origin = geometry.origin || { x: 0, y: 0 };
  const width = Number(geometry.width);
  const height = Number(geometry.height);
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  return {
    x: origin.x + x * width,
    y: origin.y + y * height
  };
}

function parseAxisCleanPadding(axisOptions = {}) {
  const raw = axisOptions["datavis clean padding"] || "0.175cm";
  const parsed = parseDimension(String(raw), {});
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0.175;
}

function offsetPoint(point, x, y) {
  return { x: point.x + x, y: point.y + y };
}
