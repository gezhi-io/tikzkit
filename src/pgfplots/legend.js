import { parseOptions, splitTopLevel, stripTexComments } from "../engine/options.js";
import { isStepPlotHandler, stepPlotCommands } from "../pgf/stepPlot.js";
import { fontScaleFromTikzFont } from "../tikz/text.js";
import {
  estimateFormulaBox,
  formulaTotalHeight,
  hasMatrixEnvironmentTex,
  measurePlainTextTeXBoxPt,
  parseMathText
} from "../tikz/textMetrics.js";
import { formatAxisPathCommands, formatAxisPoint, joinOptions } from "./format.js";
import { pgfplotsRoleFontCommand } from "./fonts.js";
import { renderPlotMark } from "./marks.js";
import { selectPlotStyle } from "./plotStyle.js";
import { filledLegendImage, lineLegendMarkFractions, LINE_LEGEND_WIDTH } from "./legendImages.js";
import { mergePgfplotsOptionMaps, resolvePgfplotsScopedStyle, serializePgfplotsStyleOptions } from "./namedOptions.js";
import { axisPlotHandler } from "./plotHandler.js";
import { cmMathMetrics } from "../tex/cmMathMetrics.js";
import { layoutLineLegend, legendDimensionFont } from "./legendMatrix.js";
import { axisDescriptionPoint } from "./labels.js";
import { pgfplotsUsesNative2DText } from "./axisOptions.js";

const TEX_PT_PER_CM = 28.45274;
const PGFPLOTS_LEGEND_OUTER_XSEP = 3 / TEX_PT_PER_CM;
const PGFPLOTS_LEGEND_OUTER_YSEP = 2 / TEX_PT_PER_CM;
const PGFPLOTS_LEGEND_CELL_INNER_SEP = 2 / TEX_PT_PER_CM;
const PGFPLOTS_LEGEND_TEXT_GAP = 4 / TEX_PT_PER_CM;
// PGFPlots builds `every axis legend` as a TikZ matrix. For inline amsmath
// matrices, the observed line-sample-to-label gap is 2.57pt; the formula box
// itself now carries the matrix and delimiter advance and needs no extra cell
// allowance.
const PGFPLOTS_LEGEND_MATRIX_TEXT_GAP = 2.57 / TEX_PT_PER_CM;
// `every axis legend` is a TikZ matrix.  The formula box estimator already
// includes glyph bearings, so this is only the residual node/matrix clearance
// observed in the local TeX output, not a second generic text padding.
const PGFPLOTS_LEGEND_FORMULA_WIDTH_PADDING = 2.1 / TEX_PT_PER_CM;
const PGFPLOTS_PLAIN_LEGEND_IMAGE_LEFT = 3.2 / TEX_PT_PER_CM;
const PGFPLOTS_PLAIN_LEGEND_TEXT_GAP = 2.2 / TEX_PT_PER_CM;
const PGFPLOTS_PLAIN_LEGEND_TEXT_RIGHT = 5 / TEX_PT_PER_CM;
const PGFPLOTS_PLAIN_LEGEND_OUTER_YSEP = 2 / TEX_PT_PER_CM;
const PGFPLOTS_PLAIN_LEGEND_ROW_HEIGHT = 12.4 / TEX_PT_PER_CM;

export function parseLegendEntries(body) {
  body = expandLegendForeach(body);
  const entries = [];
  let index = 0;
  while (index < body.length) {
    const start = body.indexOf("\\addlegendentry", index);
    if (start === -1) break;
    const command = readCommandName(body, start + 1);
    if (!command || !["addlegendentry", "addlegendentryexpanded"].includes(command.value)) {
      index = start + "\\addlegendentry".length;
      continue;
    }
    let cursor = skipWhitespace(body, command.end);
    const optional = cursor < body.length && body[cursor] === "[" ? extractBalanced(body, cursor, "[", "]") : null;
    if (optional) cursor = skipWhitespace(body, optional.end);
    const entry = extractBalanced(body, cursor, "{", "}");
    if (!entry) {
      index = command.end;
      continue;
    }
    entries.push(entry.content.trim());
    index = entry.end;
  }
  index = 0;
  while (index < body.length) {
    const start = body.indexOf("\\legend", index);
    if (start === -1) break;
    let cursor = skipWhitespace(body, start + "\\legend".length);
    const list = extractBalanced(body, cursor, "{", "}");
    if (!list) break;
    for (const entry of splitLegendEntries(list.content)) {
      const trimmed = stripBalancedOuterBraces(entry).trim();
      if (trimmed) entries.push(trimmed);
    }
    index = list.end;
  }
  return entries;
}

function expandLegendForeach(source) {
  const text = String(source || "");
  let output = "";
  let index = 0;
  while (index < text.length) {
    if (!text.startsWith("\\foreach", index) || !isCommandBoundary(text, index + "\\foreach".length)) {
      output += text[index] || "";
      index += 1;
      continue;
    }
    const parsed = parseSimpleForeach(text, index);
    if (!parsed || !/\\addlegendentry(?:expanded)?\b/.test(parsed.body)) {
      output += text[index] || "";
      index += 1;
      continue;
    }
    output += parsed.values.map((value) => replaceForeachVariable(parsed.body, parsed.variable, value)).join("\n");
    index = parsed.end;
  }
  return output;
}

export function renderLegendEntries(axisOptions, _ranges, geometry, bodyEntries = [], addplots = [], mathOptions = {}) {
  const raw = axisOptions["legend entries"];
  const entries = raw ? splitLegendEntries(raw) : bodyEntries;
  if (!entries.length) return [];
  const font = legendFontOption(axisOptions);
  const fontScale = fontScaleFromTikzFont(font);
  const placement = legendPlacement(axisOptions["legend pos"], geometry, axisOptions["legend style"]);
  const mathLegend = entries.every((entry) => Boolean(parseMathText(entry)));
  const compactMathLegend = mathLegend && entries.every(isCompactMathLegendEntry);
  const measurement = { compact: compactMathLegend, mathExtension: mathOptions.mathExtension };
  const dimensionFont = legendDimensionFont(axisOptions);
  const images = entries.map((_, i) => {
    const plot = addplots[i]?.options || {};
    const seriesScopes = addplots[i]?.markScopes?.legend ?? [plot];
    const post = resolvePgfplotsScopedStyle([axisOptions, ...seriesScopes], "every legend image post", "legend image post style",
      mathOptions.pgfplotsStyleDefinitions?.["every legend image post"]);
    const options = mergePgfplotsOptionMaps(plot, post);
    const scopes = [...seriesScopes, post];
    const filled = filledLegendImage(axisOptions, options, i, dimensionFont, scopes, mathOptions.variables);
    const handler = axisPlotHandler(options, axisOptions);
    // Explicit legend images can include TikZ keys such as arrow tips. PGF
    // executes the post style inside the image scope, after those keys.
    const raw = addplots[i]?.legendImageStyle;
    const explicitStyle = raw == null ? null : joinOptions([raw, serializePgfplotsStyleOptions(post)]);
    return { options, filled, handler, explicitStyle, onlyMarks: handler === "only marks",
      fractions: filled ? [] : lineLegendMarkFractions(axisOptions, options, scopes, mathOptions.variables) };
  });
  const filledImages = images.map(image => image.filled);
  const imageWidth = filledImages.every(Boolean)
    ? Math.max(...filledImages.map(({ bounds }) => bounds.maxX - bounds.minX))
    : mathLegend
      ? LINE_LEGEND_WIDTH
      : Math.max(0.28, 0.42 * fontScale / 0.7);
  const columnCount = legendColumnCount(axisOptions, entries.length);
  const measureCells = pgfplotsUsesNative2DText(axisOptions) || filledImages.some(Boolean) || columnCount > 1 || entries.some((entry, i) =>
    parseMathText(entry) || entry.includes("$") || images[i].onlyMarks || images[i].fractions.some(f => f !== .5));
  const nativeMatrix = measureCells
    ? layoutLineLegend(entries, { font, fontScale, columns: columnCount, axisOptions, mathOptions, images, dimensionFont })
    : null;
  // Text boxes carry sub-point metrics. Three-decimal axis-data rounding is
  // unnecessarily lossy for a legend baseline, especially at small font sizes.
  const point = nativeMatrix
    ? p => `(${Number(p.x.toFixed(6))},${Number(p.y.toFixed(6))})`
    : formatAxisPoint;
  // Unsupported text retains the estimated layout, even with a stock image.
  const rowHeights = nativeMatrix ? [] : mathLegend
    ? entries.map((entry) => nativeMathLegendRowHeight(entry, fontScale, measurement))
    : entries.map(() => Math.max(0.19, PGFPLOTS_PLAIN_LEGEND_ROW_HEIGHT * fontScale));
  const rowCount = Math.ceil(entries.length / columnCount);
  const columnWidths = nativeMatrix ? [] : Array.from({ length: columnCount }, (_unused, column) => Math.max(
    ...entries
      .map((entry, index) => ({ entry, index }))
      .filter(({ index }) => index % columnCount === column)
      .map(({ entry }) => mathLegend
        ? mathLegendBoxWidth([entry], fontScale, imageWidth, measurement)
        : plainLegendBoxWidth([entry], fontScale, imageWidth))
  ));
  const legendRowHeights = nativeMatrix ? [] : Array.from({ length: rowCount }, (_unused, row) => Math.max(
    ...rowHeights.slice(row * columnCount, Math.min(entries.length, (row + 1) * columnCount))
  ));
  const boxWidth = nativeMatrix?.width ?? columnWidths.reduce((sum, width) => sum + width, 0);
  const boxHeight = nativeMatrix?.height ?? (mathLegend
    ? PGFPLOTS_LEGEND_OUTER_YSEP * 2 + legendRowHeights.reduce((sum, height) => sum + height, 0)
    : Math.max(0.28, PGFPLOTS_PLAIN_LEGEND_OUTER_YSEP * 2 + legendRowHeights.reduce((sum, height) => sum + height, 0)));
  const outer = nativeMatrix?.outerSep || 0;
  const box = legendBoxFromAnchor(placement.point, placement.anchor, boxWidth + 2 * outer, boxHeight + 2 * outer);
  box.left += outer; box.right -= outer; box.top -= outer; box.bottom += outer;
  const cellAnchor = legendCellAnchor(axisOptions);
  const boxStyle = legendBoxStyleOption(axisOptions);
  const commands = [
    `\\draw[${boxStyle}] ${point({ x: box.left, y: box.top })} -- ${point({
      x: box.right,
      y: box.top
    })} -- ${point({ x: box.right, y: box.bottom })} -- ${point({ x: box.left, y: box.bottom })} -- cycle;`
  ];
  entries.forEach((entry, index) => {
    const row = Math.floor(index / columnCount);
    const column = index % columnCount;
    const rowTop = box.top - (mathLegend ? PGFPLOTS_LEGEND_OUTER_YSEP : PGFPLOTS_PLAIN_LEGEND_OUTER_YSEP)
      - legendRowHeights.slice(0, row).reduce((sum, height) => sum + height, 0);
    const cell = nativeMatrix?.cells[index];
    const y = cell ? box.top - cell.down : rowTop - legendRowHeights[row] / 2;
    const cellLeft = box.left + columnWidths.slice(0, column).reduce((sum, width) => sum + width, 0);
    const cellRight = cellLeft + columnWidths[column];
    const x0 = cell ? box.left + cell.x0 : cellLeft + (mathLegend ? PGFPLOTS_LEGEND_OUTER_XSEP : PGFPLOTS_PLAIN_LEGEND_IMAGE_LEFT);
    const x1 = cell ? box.left + cell.x1 : x0 + imageWidth;
    const textX = cell ? box.left + cell.textLeft : x1 + (mathLegend ? PGFPLOTS_LEGEND_TEXT_GAP : PGFPLOTS_PLAIN_LEGEND_TEXT_GAP);
    const textRight = cell ? box.left + cell.textRight : cellRight - (mathLegend ? PGFPLOTS_LEGEND_OUTER_XSEP + PGFPLOTS_LEGEND_CELL_INNER_SEP : PGFPLOTS_PLAIN_LEGEND_TEXT_RIGHT);
    const labelX = legendCellAnchorX(textX, textRight, cellAnchor);
    const { options, filled: image, handler, onlyMarks, fractions } = images[index];
    const imageStyle = images[index].explicitStyle ?? joinOptions([
      "axis legend image",
      image ? image.ink.style : selectPlotStyle(options, index),
      !image && axisOptions.thick ? "thick" : ""
    ]);
    if (image) {
      const origin = cell ? x0 : x0 - image.bounds.minX;
      for (const { minX, maxX, minY, maxY } of image.rects) {
        const corners = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]];
        commands.push(`\\draw[${imageStyle}] ${corners.map(([x, dy]) => point({ x: origin + x, y: y + dy })).join(" -- ")} -- cycle;`);
      }
      for (const mark of image.marks) {
        commands.push(renderPlotMark({ x: origin + mark.x, y: y + mark.y }, options, index, image.ink.mark));
      }
    } else if (!onlyMarks) {
      // Native line legend is a three-observation plot; a jump restarts dashes even at the same height.
      const line = isStepPlotHandler(handler)
        ? formatAxisPathCommands(stepPlotCommands([{ x: x0, y }, { x: (x0 + x1) / 2, y }, { x: x1, y }], handler))
        : `${point({ x: x0, y })} -- ${point({ x: x1, y })}`;
      commands.push(`\\draw[${imageStyle}] ${line};`);
    }
    for (const f of fractions) {
      commands.push(renderPlotMark({ x: x0 + f * (x1 - x0), y }, options, index));
    }
    // The measured matrix already includes cell padding and forced depth.
    // A separately lowered label must not expand the standalone page again.
    const labelStyle = joinOptions(["axis legend", `anchor=${cellAnchor}`, font,
      nativeMatrix && parseMathText(entry) && "tikzkit native math",
      nativeMatrix && geometry.standalone && "overlay"]);
    commands.push(`\\node[${labelStyle}] at ${point({ x: labelX, y: y + (cell?.textOffset || 0) })} {${entry.trim()}};`);
  });
  return commands;
}

function legendColumnCount(axisOptions = {}, entryCount = 0) {
  const style = parseOptions(String(axisOptions["legend style"] || ""));
  const raw = style["legend columns"] ?? axisOptions["legend columns"];
  const requested = Number(raw);
  if (requested === -1) return Math.max(1, entryCount);
  if (Number.isInteger(requested) && requested > 0) return Math.min(requested, Math.max(1, entryCount));
  return 1;
}

function legendCellAnchor(axisOptions = {}) {
  const legendStyle = parseOptions(axisOptions["legend style"] || "");
  const explicit = stripBalancedOuterBraces(String(legendStyle["legend cell align"] || axisOptions["legend cell align"] || "")).trim().toLowerCase();
  if (explicit === "left") return "west";
  if (explicit === "right") return "east";
  if (explicit === "center") return "center";

  const cells = parseOptions(stripBalancedOuterBraces(String(legendStyle.cells || "")));
  const anchor = stripBalancedOuterBraces(String(cells.anchor || "")).trim().toLowerCase();
  return ["west", "east", "center"].includes(anchor) ? anchor : "center";
}

function legendCellAnchorX(left, right, anchor) {
  if (anchor === "west") return left;
  if (anchor === "east") return right;
  return (left + right) / 2;
}

function nativeMathLegendRowHeight(entry, fontScale, options = {}) {
  if (options.compact) return (9.769 * fontScale) / TEX_PT_PER_CM;
  const parsed = parseMathText(entry);
  if (parsed && hasMatrixEnvironmentTex(parsed.tex)) {
    const formula = estimateFormulaBox(parsed.tex, {
      displayMode: parsed.displayMode,
      scale: fontScale,
      mathExtension: options.mathExtension,
      texTextMetrics: true,
      minWidth: 0,
      widthPadding: 0
    });
    if (formula.measurementKind === "cm-tex-box") {
      // every axis legend: nodes={inner sep=2pt,text depth=0.15em}; the
      // default 0.2pt outer sep on each edge also contributes to matrix rows.
      const size = 10 * fontScale;
      const em = (cmMathMetrics[`CMR${size}`]?.parameters.QUAD || 1) * size;
      return formula.height + (0.15 * em + 4 + 0.4) / TEX_PT_PER_CM;
    }
    return formulaTotalHeight(formula) + 0.6 / TEX_PT_PER_CM;
  }
  const textHeightPt = /\\(?:d?frac|tfrac)\b/.test(parsed?.tex || "") ? 9.9484 : 9;
  return (4 + textHeightPt * fontScale) / TEX_PT_PER_CM;
}

function mathLegendBoxWidth(entries, fontScale, imageWidth, options = {}) {
  const hasMatrixEntry = entries.some((entry) => {
    const parsed = parseMathText(entry);
    return Boolean(parsed && hasMatrixEnvironmentTex(parsed.tex));
  });
  const textWidth = Math.max(
    ...entries.map((entry) => {
      const parsed = parseMathText(entry);
      if (!parsed) return estimateLegendEntryWidth(entry, fontScale);
      return estimateFormulaBox(parsed.tex, {
        displayMode: parsed.displayMode,
        scale: fontScale,
        mathExtension: options.mathExtension,
        texTextMetrics: true,
        minWidth: 0,
        widthPadding: (options.compact ? 0 : PGFPLOTS_LEGEND_FORMULA_WIDTH_PADDING) * fontScale
      }).width;
    })
  );
  return (
    PGFPLOTS_LEGEND_OUTER_XSEP * 2 +
    imageWidth +
    (hasMatrixEntry ? PGFPLOTS_LEGEND_MATRIX_TEXT_GAP : PGFPLOTS_LEGEND_TEXT_GAP) +
    textWidth +
    (options.compact ? 0 : PGFPLOTS_LEGEND_CELL_INNER_SEP)
  );
}

function isCompactMathLegendEntry(entry) {
  const parsed = parseMathText(entry);
  if (!parsed || parsed.displayMode) return false;
  const tex = String(parsed.tex || "").replace(/\s+/g, " ").trim();
  return /^(?:\\(?:sin|cos|tan|cot|sec|csc|log|ln|exp)\s*)?[A-Za-z]+$/.test(tex);
}

function plainLegendBoxWidth(entries, fontScale, imageWidth) {
  const textWidth = Math.max(...entries.map((entry) => estimateLegendEntryWidth(entry, fontScale)));
  return (
    PGFPLOTS_PLAIN_LEGEND_IMAGE_LEFT +
    imageWidth +
    PGFPLOTS_PLAIN_LEGEND_TEXT_GAP +
    textWidth +
    PGFPLOTS_PLAIN_LEGEND_TEXT_RIGHT
  );
}

export function legendFontOption(axisOptions = {}) {
  const style = parseOptions(axisOptions["legend style"] || "");
  const explicit = style.font || axisOptions["legend font"] || "";
  const font = pgfplotsRoleFontCommand("legend", axisOptions, explicit);
  return `font=${font}`;
}

function legendBoxStyleOption(axisOptions = {}) {
  const style = parseOptions(axisOptions["legend style"] || "");
  return joinOptions([
    "axis legend box",
    `draw=${style.draw ?? "black"}`,
    `fill=${style.fill ?? "white"}`,
    `line width=${style["line width"] ?? "0.4pt"}`,
    style["rounded corners"] !== undefined ? `rounded corners=${style["rounded corners"]}` : "",
    style.opacity !== undefined ? `opacity=${style.opacity}` : "",
    style["draw opacity"] !== undefined ? `draw opacity=${style["draw opacity"]}` : "",
    style["fill opacity"] !== undefined ? `fill opacity=${style["fill opacity"]}` : ""
  ]);
}

export function legendPlacement(rawPosition, geometry, rawStyle = "") {
  const value = String(rawPosition || "north east").trim().toLowerCase();
  const presets = {
    "south west": { x: 0.03, y: 0.03, anchor: "south west" },
    "south east": { x: 0.97, y: 0.03, anchor: "south east" },
    "north west": { x: 0.03, y: 0.97, anchor: "north west" },
    "north east": { x: 0.97, y: 0.97, anchor: "north east" },
    "outer north east": { x: 1.03, y: 1, anchor: "north west" },
    "south east outside": { x: 1.03, y: 0.03, anchor: "south west" }
  };
  const preset = rawPosition ? presets[value] || presets["north east"] : { x: 0.98, y: 0.98, anchor: "north east" };
  let { x, y, anchor } = preset;
  let customAt = null;
  // A preset assigns both at and anchor where it occurs in the key list.
  for (const key of splitTopLevel(stripTexComments(rawStyle), ",")) {
    const style = parseOptions(key);
    const nested = presets[String(style["legend pos"] || "").trim().toLowerCase()];
    if (nested) {
      ({ x, y, anchor } = nested);
      customAt = null;
    }
    if (typeof style.at === "string") {
      customAt = axisDescriptionPoint(style.at.replace(/^axis description cs\s*:\s*/i, ""), geometry) ?? customAt;
    }
    if (style.anchor) anchor = String(style.anchor).trim().toLowerCase();
  }
  const point = customAt ?? (typeof geometry.mapAxisDescriptionPoint === "function"
    ? geometry.mapAxisDescriptionPoint({ x, y })
    : { x: geometry.origin.x + geometry.width * x, y: geometry.origin.y + geometry.height * y });
  return { anchor, point };
}

export function legendBoxFromAnchor(point, anchor, width, height) {
  const normalized = String(anchor || "center").toLowerCase();
  const horizontal = normalized.includes("east") ? "east" : normalized.includes("west") ? "west" : "center";
  const vertical = normalized.includes("south") ? "south" : normalized.includes("north") ? "north" : "center";
  const left = horizontal === "east" ? point.x - width : horizontal === "west" ? point.x : point.x - width / 2;
  const right = left + width;
  const bottom = vertical === "north" ? point.y - height : vertical === "south" ? point.y : point.y - height / 2;
  const top = bottom + height;
  return { left, right, top, bottom };
}

export function estimateLegendEntryWidth(entry, fontScale = 0.7) {
  const text = stripTexForLength(entry);
  const containsMath = /[$\\_^]/.test(String(entry || ""));
  if (!containsMath) {
    const measured = measurePlainTextTeXBoxPt(text, { fontSizePt: 10 * fontScale });
    return Math.max(0.28, measured ? measured.width / TEX_PT_PER_CM : estimatePlainLegendTextWidth(text, fontScale));
  }
  const glyphWidth = 0.1;
  return Math.max(0.28, text.length * glyphWidth * (fontScale / 0.7));
}

function estimatePlainLegendTextWidth(text, fontScale = 1) {
  const normalSizeEmCm = 10 / 28.45274;
  let emUnits = 0;
  for (const char of String(text || "")) {
    emUnits += plainLegendGlyphWidthEm(char);
  }
  return emUnits * normalSizeEmCm * fontScale;
}

function plainLegendGlyphWidthEm(char) {
  if (char === " ") return 0.333;
  if (/[0-9]/.test(char)) return 0.5;
  if (/[A-Z]/.test(char)) return 0.58;
  if (/[a-z]/.test(char)) return 0.5;
  if (char === "." || char === "," || char === "/" || char === ":") return 0.278;
  if (char === "-" || char === "+") return 0.333;
  return 0.5;
}

export function splitLegendEntries(raw) {
  const entries = [];
  let start = 0;
  let braceDepth = 0;
  let bracketDepth = 0;
  let parenDepth = 0;
  const text = String(raw || "").trim().replace(/^\{([\s\S]*)\}$/, "$1");
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "\\") {
      index += 1;
      continue;
    }
    if (char === "{") braceDepth += 1;
    else if (char === "}") braceDepth = Math.max(0, braceDepth - 1);
    else if (char === "[") bracketDepth += 1;
    else if (char === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (char === "(") parenDepth += 1;
    else if (char === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (char === "," && braceDepth === 0 && bracketDepth === 0 && parenDepth === 0) {
      entries.push(text.slice(start, index).trim());
      start = index + 1;
    }
  }
  entries.push(text.slice(start).trim());
  return entries.filter(Boolean);
}

export function stripTexForLength(value) {
  return normalizeTexCommandsForLength(value)
    .replace(/[{}$]/g, "")
    .trim();
}

function normalizeTexCommandsForLength(value) {
  const aliases = {
    alpha: "a",
    beta: "b",
    gamma: "g",
    delta: "d",
    epsilon: "e",
    varepsilon: "e",
    theta: "t",
    vartheta: "t",
    lambda: "l",
    mu: "m",
    pi: "p",
    rho: "r",
    sigma: "s",
    tau: "t",
    varphi: "f",
    phi: "f",
    omega: "w",
    sin: "sin",
    cos: "cos",
    tan: "tan",
    tanh: "tanh",
    sinh: "sinh",
    cosh: "cosh",
    exp: "exp",
    log: "log",
    ln: "ln",
    max: "max",
    min: "min",
    lim: "lim",
    sup: "sup",
    inf: "inf",
    det: "det",
    frac: "/",
    sqrt: "sqrt",
    left: "",
    right: "",
    color: "",
    textcolor: "",
    mathcolor: "",
    text: "",
    textrm: "",
    textsf: "",
    texttt: "",
    mathrm: "",
    mathsf: "",
    mathtt: "",
    mathbf: "",
    mathit: "",
    bf: "",
    it: "",
    em: ""
  };
  return String(value || "")
    .replace(/\\[,;:! ]/g, "")
    .replace(/\\([a-zA-Z]+)\s*/g, (_match, name) => (Object.hasOwn(aliases, name) ? aliases[name] : ""));
}

function skipWhitespace(text, index) {
  let cursor = index;
  while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1;
  return cursor;
}

function parseSimpleForeach(source, start) {
  let cursor = skipWhitespace(source, start + "\\foreach".length);
  if (source[cursor] !== "\\") return null;
  const variable = readCommandName(source, cursor + 1);
  if (!variable?.value) return null;
  cursor = skipWhitespace(source, variable.end);
  if (!source.startsWith("in", cursor) || !isCommandBoundary(source, cursor + "in".length)) return null;
  cursor = skipWhitespace(source, cursor + "in".length);
  const values = extractBalanced(source, cursor, "{", "}");
  if (!values) return null;
  cursor = skipWhitespace(source, values.end);
  const body = extractBalanced(source, cursor, "{", "}");
  if (!body) return null;
  return {
    variable: variable.value,
    values: expandForeachValues(values.content),
    body: body.content,
    end: body.end
  };
}

function expandForeachValues(raw) {
  return String(raw || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function replaceForeachVariable(body, variable, value) {
  return String(body || "").replace(new RegExp(`\\\\${escapeRegExp(variable)}(?![A-Za-z@])`, "g"), String(value));
}

function readCommandName(source, start) {
  const match = String(source || "").slice(start).match(/^[A-Za-z@]+/);
  if (!match) return null;
  return { value: match[0], end: start + match[0].length };
}

function isCommandBoundary(source, index) {
  return !/[A-Za-z@]/.test(source[index] || "");
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractBalanced(text, start, open, close) {
  if (text[start] !== open) return null;
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (char === "\\" && index + 1 < text.length) {
      index += 1;
      continue;
    }
    if (char === open) depth += 1;
    if (char === close) {
      depth -= 1;
      if (depth === 0) {
        return {
          content: text.slice(start + 1, index),
          end: index + 1
        };
      }
    }
  }
  return null;
}

function stripBalancedOuterBraces(raw) {
  const text = String(raw || "").trim();
  if (!text.startsWith("{") || !text.endsWith("}")) return text;
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "\\") {
      index += 1;
      continue;
    }
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0 && index < text.length - 1) return text;
    }
    if (depth < 0) return text;
  }
  return depth === 0 ? text.slice(1, -1).trim() : text;
}
