import { parseDimension } from "../engine/math.js";
import { parseOptions } from "../engine/options.js";
import { axisNumber, axisNumberList } from "./coordinates.js";
import { pgfplotsRoleFontCommand } from "./fonts.js";
import { formatAxisPoint, formatAxisTickLabel, joinOptions, roundAxis } from "./format.js";
import { axisHasExplicitDescriptionPlacement, axisTickLabelNormalExtent, isMiddleAxis, usesBoundedMiddleFrame } from "./geometry.js";
import { pgfplotsCompatAtLeast, pgfplotsCompatLevel } from "./compat.js";
import { axisTickLabelStyleOptions, pgfplotsAxisHidden, pgfplotsOptionEnabled, pgfplotsUsesNative2DText } from "./axisOptions.js";
export { axisTickLabelStyleOptions };
import { axisZeroValue, isLogAxis } from "./ranges.js";
import { axisLogBase, axisLogMajorTickValues, axisLogMinorTickValues, axisLogTickLabel } from "./logAxis.js";
import { pgfNumberFormatOptions } from "../pgf/numberFormat.js";
import { datavisTickVisual } from "./datavisTicks.js";

const PGFPLOTS_TICK_LABEL_TEXT_WIDTH_SCALE = 1.0001;
// Computer Modern's optical 7pt design has wider digits than a linearly
// scaled 10pt web font. Native PGFPlots uses cmr7 for \scriptsize tick labels,
// so preserve that TeX advance width for rotated anchors and SVG painting.
const PGFPLOTS_SCRIPTSIZE_TICK_LABEL_TEXT_WIDTH_SCALE = 1.135;
const PGFPLOTS_BOX_X_TICKLABEL_BASELINE_SHIFT = parseDimension("0.8pt", {});
const PGFPLOTS_DEFAULT_MAX_SPACE_BETWEEN_TICKS = parseDimension("35pt", {});
// The legacy left-axis style uses yshift=.3em. The SVG math paint box extends
// farther above its node center than TeX's glyph box, so retain this calibrated
// correction for non-middle axes.
const PGFPLOTS_LEGACY_Y_SCALE_LABEL_SHIFT = parseDimension("1.55pt", {});
// In the current PGFPlots compatibility styles, an y scale label on a middle
// axis is placed at `yticklabel* cs:1.03,-0.3em` with the anchor opposite the
// left-side tick labels. Keep those two directions explicit: the 3% follows
// the axis height, while the normal offset starts beyond the centered tick.
const PGFPLOTS_MIDDLE_Y_SCALE_LABEL_NORMAL_OFFSET = parseDimension("0.3em", {});

export function createAxisTickModel(axisOptions = {}, ranges = {}, addplots = [], geometry = {}) {
  return {
    x: createTickAxisModel("x", axisOptions, ranges, addplots, geometry),
    y: createTickAxisModel("y", axisOptions, ranges, addplots, geometry)
  };
}

export function createTickAxisModel(axis, axisOptions = {}, ranges = {}, addplots = [], geometry = {}) {
  const allDisabled = ticksDisabled(axisOptions.ticks) || ticksDisabled(axisOptions.tick);
  const raw = axis === "x" ? axisOptions.xtick ?? axisOptions["x tick"] : axisOptions.ytick ?? axisOptions["y tick"];
  const disabled = allDisabled || pgfplotsAxisHidden(axisOptions, axis) || ticksDisabled(raw);
  // Image survey limits locate the outer half-cells. Tick preparation runs
  // later, against the enlarged frame, including any empty margins.
  const finalBox = isBoxAxis(axisOptions) &&
    (axisOptions["pgfplots bar category axis"] || addplots.some(plot => plot.matrixSurvey));
  const limits = finalBox || usesBoundedMiddleFrame(axisOptions)
    ? geometry.lineRanges || geometry.transformRanges || ranges : ranges;
  const min = Number(limits[`${axis}Min`]);
  const max = Number(limits[`${axis}Max`]);
  const distanceTicks = tickDistanceValues(axisOptions, axis, min, max);
  const explicitDistance = axisTickDistance(axisOptions, axis) > 0;
  let listed = hasExplicitTickOption(raw) ? axisTickValues(raw, axis, addplots) : null;
  // An empty first coordinate stream expands "data" to the native auto
  // setting. This is distinct from an explicitly disabled tick list.
  if (raw === "data" && !listed.length) listed = null;
  const explicit = listed !== null || explicitDistance;
  const planning = automaticTickPlanningRange(axisOptions, axis, limits, geometry);
  // `ticks=none` disables paint, not the positions used by grid=major/both.
  // Only an empty per-axis tick list removes the shared candidate positions.
  const values = ticksDisabled(raw)
    ? []
    : listed !== null
      ? listed
      : explicitDistance
        ? distanceTicks
        : autoMajorTickValues(axisOptions, axis, planning.min, planning.max,
          axisAutoMajorTickCountForOptions(axisOptions, axis, planning.min, planning.max, geometry, axis === "x" ? 7 : 6))
          .filter(tick => !autoTickOutsideRange(tick, min, max));
  return { disabled, explicit, values };
}

export function renderAxisTicks(axisOptions = {}, addplots = [], ranges = {}, geometry = {}) {
  return [
    ...renderAxisTickPass(axisOptions, addplots, ranges, geometry),
    ...renderExtraAxisTickPasses(axisOptions, addplots, ranges, geometry)
  ];
}

function renderAxisTickPass(axisOptions = {}, addplots = [], ranges = {}, geometry = {}) {
  const commands = [];
  const tickPoint = axisOptions["datavis axis label placement"]
    ? point => `(${Number(point.x.toFixed(7))},${Number(point.y.toFixed(7))})`
    : formatAxisPoint;
  const allTicksDisabled = ticksDisabled(axisOptions.ticks) || ticksDisabled(axisOptions.tick);
  const minorTicksDisabled = Boolean(axisOptions["pgfplots disable minor ticks"]);
  const xLineMode = specificAxisLineMode(axisOptions, "x");
  const yLineMode = specificAxisLineMode(axisOptions, "y");
  const xTicksDisabled = allTicksDisabled || pgfplotsAxisHidden(axisOptions, "x") || xLineMode === "none" || ticksDisabled(axisOptions.xtick) || ticksDisabled(axisOptions["x tick"]);
  const yTicksDisabled = allTicksDisabled || pgfplotsAxisHidden(axisOptions, "y") || yLineMode === "none" || ticksDisabled(axisOptions.ytick) || ticksDisabled(axisOptions["y tick"]);
  // Grid rendering consumes this same plan, including explicit distances,
  // automatic-step retries and final-range filtering.
  const tickModel = createAxisTickModel(axisOptions, ranges, addplots, geometry);
  const xTicks = xTicksDisabled ? [] : tickModel.x.values;
  const yTicks = yTicksDisabled ? [] : tickModel.y.values;
  const finalRanges = axisOptions["datavis axis label placement"] ? ranges : geometry.transformRanges || ranges;
  const datavis = usesDatavisTicks(axisOptions);
  const xMinorTicks = xTicksDisabled || minorTicksDisabled
    ? []
    : axisMinorTickValues2D(axisOptions, "x", xTicks, finalRanges.xMin, finalRanges.xMax, addplots);
  const yMinorTicks = yTicksDisabled || minorTicksDisabled
    ? []
    : axisMinorTickValues2D(axisOptions, "y", yTicks, finalRanges.yMin, finalRanges.yMax, addplots);
  const xLabels = axisRenderedTickLabels(axisOptions, "x", axisOptions.xticklabels, xTicks,
    axisTickNumberFormat(axisOptions, "x"), axisOptions.xticklabel);
  const yLabels = axisRenderedTickLabels(axisOptions, "y", axisOptions.yticklabels, yTicks,
    axisTickNumberFormat(axisOptions, "y"), axisOptions.yticklabel);
  const tickLength = parseDimension(String(axisOptions["major tick length"] || axisOptions.tickwidth || "0.15cm"), {});
  const xTickLabelDistance = explicitNonnegativeDimension(axisOptions["x axis tick label distance"]);
  const yTickLabelDistance = explicitNonnegativeDimension(axisOptions["y axis tick label distance"]);
  const xTickColor = axisOptions["x axis tick color"] || axisOptions["axis tick color"] || "gray";
  const yTickColor = axisOptions["y axis tick color"] || axisOptions["axis tick color"] || "gray";
  const xTickLabelColor = axisOptions["x axis tick label color"] || "";
  const yTickLabelColor = axisOptions["y axis tick label color"] || "";
  const minorTickLength = parseDimension(String(axisOptions["minor tick length"] || axisOptions.subtickwidth || "0.1cm"), {});
  const xTickStyle = joinOptions([
    "axis tick",
    axisTickColor(axisOptions, xTickColor),
    `line width=${axisTickLineWidth(axisOptions)}`,
    axisTickDrawStyle(axisOptions, "x", "major")
  ]);
  const yTickStyle = joinOptions([
    "axis tick",
    axisTickColor(axisOptions, yTickColor),
    `line width=${axisTickLineWidth(axisOptions)}`,
    axisTickDrawStyle(axisOptions, "y", "major")
  ]);
  const xMinorTickStyle = joinOptions([
    "axis minor tick",
    axisTickColor(axisOptions, xTickColor),
    `line width=${axisTickLineWidth(axisOptions)}`,
    axisTickDrawStyle(axisOptions, "x", "minor")
  ]);
  const yMinorTickStyle = joinOptions([
    "axis minor tick",
    axisTickColor(axisOptions, yTickColor),
    `line width=${axisTickLineWidth(axisOptions)}`,
    axisTickDrawStyle(axisOptions, "y", "minor")
  ]);
  const xMajorTickVisual = axisTickVisualRenderConfig(axisOptions, "x", "major", tickLength, xTickStyle);
  const yMajorTickVisual = axisTickVisualRenderConfig(axisOptions, "y", "major", tickLength, yTickStyle);
  const xMinorTickVisual = axisTickVisualRenderConfig(axisOptions, "x", "minor", minorTickLength, xMinorTickStyle);
  const yMinorTickVisual = axisTickVisualRenderConfig(
    axisOptions,
    "y",
    "minor",
    minorTickLength,
    yMinorTickStyle
  );
  const middleAxis = isMiddleAxis(axisOptions);
  const xTickAlignment = normalizedTickAlignment(axisOptions, "x", middleAxis);
  const yTickAlignment = normalizedTickAlignment(axisOptions, "y", middleAxis);
  const sides = { x: pgfplotsTickSides(axisOptions, "x"), y: pgfplotsTickSides(axisOptions, "y") };
  const xTickLabelsOnUpperSide = sides.x.labelUpper;
  const yTickLabelsOnUpperSide = sides.y.labelUpper;
  const xTickLabelFont = pgfplotsRoleFontCommand("tick", axisOptions, axisTickLabelFontOption(axisOptions, "x"));
  const yTickLabelFont = pgfplotsRoleFontCommand("tick", axisOptions, axisTickLabelFontOption(axisOptions, "y"));
  const xTickLabelInnerSep = axisTickLabelInnerSep(axisOptions, "x");
  const yTickLabelInnerSep = axisTickLabelInnerSep(axisOptions, "y");
  const xTickLabelStyle = axisTickLabelStyleOptions(axisOptions, "x");
  const yTickLabelStyle = axisTickLabelStyleOptions(axisOptions, "y");
  const numericTextOption = axis => axisOptions["datavis axis label placement"]
    ? "tikzkit native math, tikzkit tex node anchors, tikzkit math number"
    : !axisOptions[`${axis}ticklabels`] && !axisOptions[`${axis}ticklabel`] &&
      !axisOptions[`pgfplots symbolic ${axis} labels`] ? "tikzkit math number" : "";
  const hideOutOfRangeTickLabels = Boolean(axisOptions["datavis hide out of range tick labels"]);
  const cleanAxisOffset = axisOptions["datavis clean axes"] ? parseAxisCleanPadding(axisOptions) : 0;
  const innerBoxTicks = shouldRenderInsideBoxTicks(axisOptions);
  const boxTickAlignment = usesPgfplotsBoxTickAlignment(axisOptions);
  const boxRanges = finalRanges;
  const yAxis = xLineMode === "top"
    ? boxRanges.yMax
    : middleAxis ? axisZeroValue(finalRanges, "y") : boxRanges.yMin;
  const xAxis = yLineMode === "right"
    ? boxRanges.xMax
    : middleAxis ? axisZeroValue(finalRanges, "x") : boxRanges.xMin;
  function frameBase(axis, value, side) {
    const b = axis === "x" ? "y" : "x";
    const reverse = geometry.axisDirections?.[b] === -1 || axisOptions[b + " dir"] === "reverse";
    const edge = side === "middle" ? axisZeroValue(boxRanges, b)
      : boxRanges[b + ((side === "upper") !== reverse ? "Max" : "Min")];
    return geometry.mapPoint({ [axis]: value, [b]: edge });
  }
  function frameLabelBase(axis, ticks, index) {
    const side = sides[axis].labelSide;
    const left = frameBase(axis, ticks[index], side);
    if (!intervalTickLabelsEnabled(axisOptions, axis) || index + 1 === ticks.length) return left;
    const right = frameBase(axis, ticks[index + 1], side);
    return { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
  }
  function drawTick(axis, value, visual, length, style, minor, hidePrimary = false) {
    const b = axis === "x" ? "y" : "x";
    const align = axis === "x" ? xTickAlignment : yTickAlignment;
    const plan = sides[axis];
    const native = !datavis && !visual;
    const base = native ? frameBase(axis, value, plan.primary) : geometry.mapPoint({
      [axis]: value, [b]: axisTickBaseValue(visual, b, axis === "x" ? yAxis : xAxis, ranges)
    });
    if (cleanAxisOffset) base[b] -= cleanAxisOffset;
    const d = innerBoxTicks ? length : -length;
    const [from, to] = native ? alignedBoxAxisTickSegment(base, axis, length, align, plan.primary === "upper" ? -1 : 1)
      : middleAxis && !visual ? alignedMiddleAxisTickSegment(base, axis, length, align)
      : boxTickAlignment && !visual ? alignedBoxAxisTickSegment(base, axis, length, align, 1)
      : axisTickSegment(base, visual, axis, axis === "y" ? d : 0, axis === "x" ? d : 0);
    if (!hidePrimary) commands.push(`\\draw[${visual?.style || style}] ${tickPoint(from)} -- ${tickPoint(to)};`);
    if (native ? plan.both : !minor && shouldRenderBoxOppositeTicks(axisOptions, axis)) {
      const upper = native ? frameBase(axis, value, "upper") : geometry.mapPoint({ [axis]: value, [b]: boxRanges[b + "Max"] });
      const [a, z] = native || boxTickAlignment ? alignedBoxAxisTickSegment(upper, axis, length, align, -1)
        : axisTickSegment(upper, null, axis, axis === "y" ? -d : 0, axis === "x" ? -d : 0);
      commands.push(`\\draw[${style}] ${formatAxisPoint(a)} -- ${formatAxisPoint(z)};`);
    }
    return { base, from, to };
  }
  // pgfplotsticks prepares minor coordinates independently of tickshow's
  // major crossing filter. A minor tick at logical ZERO remains visible.
  xMinorTicks.forEach((x, index) => {
    const visual = datavisTickVisual(axisOptions, "x", index, xMinorTickVisual, minorTickLength, xMinorTickStyle, "minor");
    drawTick("x", x, visual, minorTickLength, xMinorTickStyle, true);
  });
  xTicks.forEach((x, index) => {
    if (shouldHideObscuredAxisTick(axisOptions, "x", x, finalRanges)) return;
    const visual = datavisTickVisual(axisOptions, "x", index, xMajorTickVisual, tickLength, xTickStyle);
    if (visual?.scopeStyle) commands.push(`{[${visual.scopeStyle}]`);
    const { from, to } = drawTick("x", x, visual, tickLength, xTickStyle, false);
    const labelBase = !datavis && !visual ? frameLabelBase("x", xTicks, index) : geometry.mapPoint({
      x,
      y: xTickLabelsOnUpperSide && isBoxAxis(axisOptions)
        ? boxRanges.yMax
        : axisTickBaseValue(xMajorTickVisual, "y", yAxis, ranges)
    });
    if (cleanAxisOffset) labelBase.y -= cleanAxisOffset;
    const shouldShowXLabel = !(hideOutOfRangeTickLabels && autoTickOutsideRange(x, ranges.xMin, ranges.xMax));
    if (visual && shouldShowXLabel) {
      for (const spec of axisTickVisualLabelSpecs(visual, from, to)) {
        const labelStyle = joinOptions([
          "axis tick label",
          numericTextOption("x"),
          "tikzkit skip implicit node bbox",
          `anchor=${axisTickLabelAnchor(xTickLabelStyle, spec.anchor, "x")}`,
          axisTickLabelRotation(xTickLabelStyle),
          axisTickLabelAlignment(xTickLabelStyle),
          ...axisTickLabelPositionOptions(xTickLabelStyle),
          `font=${xTickLabelFont}`,
          pgfplotsTickLabelTextWidthScale(xTickLabelFont, axisOptions, xLabels[index]),
          tickLabelNeedsLayoutBox(axisOptions, "x", xLineMode, xTickLabelStyle) ? "tikzkit layout bbox" : "",
          xTickLabelInnerSep !== undefined ? `inner sep=${xTickLabelInnerSep}` : "",
          axisTickLabelTextOption(xTickLabelStyle, xTickLabelColor),
          visual.nodeStyle
        ]);
        if (xLabels[index] !== "") commands.push(`\\node[${labelStyle}] at ${tickPoint(spec.point)} {${xLabels[index]}};`);
      }
    } else if (!visual && shouldShowXLabel) {
      const labelStyle = joinOptions([
        "axis tick label",
        numericTextOption("x"),
        "tikzkit skip implicit node bbox",
        `anchor=${axisTickLabelAnchor(xTickLabelStyle, xTickLabelsOnUpperSide ? "south" : "north", "x")}`,
        axisTickLabelRotation(xTickLabelStyle),
        axisTickLabelAlignment(xTickLabelStyle),
        ...axisTickLabelPositionOptions(xTickLabelStyle),
        `font=${xTickLabelFont}`,
        pgfplotsTickLabelTextWidthScale(xTickLabelFont, axisOptions, xLabels[index]),
        tickLabelNeedsLayoutBox(axisOptions, "x", xLineMode, xTickLabelStyle) ? "tikzkit layout bbox" : "",
        xTickLabelInnerSep !== undefined ? `inner sep=${xTickLabelInnerSep}` : "",
        axisTickLabelTextOption(xTickLabelStyle, xTickLabelColor)
      ]);
      const labelDistance = Number.isFinite(xTickLabelDistance)
        ? xTickLabelDistance
        : defaultTickLabelDistance(axisOptions, "x", tickLength, xTickAlignment);
      if (xLabels[index] !== "") {
        commands.push(`\\node[${labelStyle}] at ${formatAxisPoint(offsetPoint(labelBase, 0, xTickLabelsOnUpperSide ? labelDistance : -labelDistance))} {${xLabels[index]}};`);
      }
    }
    if (visual?.scopeStyle) commands.push("}");
  });
  yMinorTicks.forEach((y, index) => {
    const visual = datavisTickVisual(axisOptions, "y", index, yMinorTickVisual, minorTickLength, yMinorTickStyle, "minor");
    drawTick("y", y, visual, minorTickLength, yMinorTickStyle, true);
  });
  yTicks.forEach((y, index) => {
    if (shouldHideObscuredAxisTick(axisOptions, "y", y, finalRanges)) return;
    const visual = datavisTickVisual(axisOptions, "y", index, yMajorTickVisual, tickLength, yTickStyle);
    if (visual?.scopeStyle) commands.push(`{[${visual.scopeStyle}]`);
    const schoolBookOriginLabel = isDatavisualizationSchoolBookOriginLabel(axisOptions, "y", y, ranges);
    const { base, from, to } = drawTick("y", y, visual, tickLength, yTickStyle, false, schoolBookOriginLabel);
    const shouldShowYLabel = !(hideOutOfRangeTickLabels && autoTickOutsideRange(y, ranges.yMin, ranges.yMax));
    if (visual && shouldShowYLabel) {
      const specs = schoolBookOriginLabel ? [{ point: base, anchor: "north east" }] : axisTickVisualLabelSpecs(visual, from, to);
      for (const spec of specs) {
        const labelStyle = joinOptions([
          "axis tick label",
          numericTextOption("y"),
          "tikzkit skip implicit node bbox",
          `anchor=${axisTickLabelAnchor(yTickLabelStyle, spec.anchor, "y")}`,
          axisTickLabelRotation(yTickLabelStyle),
          axisTickLabelAlignment(yTickLabelStyle),
          ...axisTickLabelPositionOptions(yTickLabelStyle),
          `font=${yTickLabelFont}`,
          pgfplotsTickLabelTextWidthScale(yTickLabelFont, axisOptions, yLabels[index]),
          tickLabelNeedsLayoutBox(axisOptions, "y", yLineMode) ? "tikzkit layout bbox" : "",
          yTickLabelInnerSep !== undefined ? `inner sep=${yTickLabelInnerSep}` : "",
          axisTickLabelTextOption(yTickLabelStyle, yTickLabelColor),
          visual.nodeStyle
        ]);
        if (yLabels[index] !== "") commands.push(`\\node[${labelStyle}] at ${tickPoint(spec.point)} {${yLabels[index]}};`);
      }
    } else if (!visual && shouldShowYLabel && yLabels[index] !== "") {
      const rightSide = datavis ? yLineMode === "right" || (isBoxAxis(axisOptions) && yTickLabelsOnUpperSide) : yTickLabelsOnUpperSide;
      const labelBase = !datavis ? frameLabelBase("y", yTicks, index) : rightSide && isBoxAxis(axisOptions)
        ? geometry.mapPoint({ x: boxRanges.xMax, y })
        : base;
      const labelStyle = joinOptions([
        "axis tick label",
        numericTextOption("y"),
        "tikzkit skip implicit node bbox",
        `anchor=${axisTickLabelAnchor(yTickLabelStyle, schoolBookOriginLabel ? "north east" : rightSide ? "west" : "east", "y")}`,
        axisTickLabelRotation(yTickLabelStyle),
        axisTickLabelAlignment(yTickLabelStyle),
        ...axisTickLabelPositionOptions(yTickLabelStyle),
        `font=${yTickLabelFont}`,
        pgfplotsTickLabelTextWidthScale(yTickLabelFont, axisOptions, yLabels[index]),
        tickLabelNeedsLayoutBox(axisOptions, "y", yLineMode) ? "tikzkit layout bbox" : "",
        yTickLabelInnerSep !== undefined ? `inner sep=${yTickLabelInnerSep}` : "",
        axisTickLabelTextOption(yTickLabelStyle, yTickLabelColor)
      ]);
      const labelDistance = Number.isFinite(yTickLabelDistance) ? yTickLabelDistance : defaultTickLabelDistance(axisOptions, "y", tickLength, yTickAlignment);
      const labelPoint = schoolBookOriginLabel
        ? labelBase
        : offsetPoint(labelBase, rightSide ? labelDistance : -labelDistance, 0);
      commands.push(`\\node[${labelStyle}] at ${formatAxisPoint(labelPoint)} {${yLabels[index]}};`);
    }
    if (visual?.scopeStyle) commands.push("}");
  });
  commands.push(...renderTickScaleLabel(axisOptions, "x", xTicks, geometry, xTickLabelsOnUpperSide ? "top" : xLineMode));
  commands.push(...renderTickScaleLabel(axisOptions, "y", yTicks, geometry, yTickLabelsOnUpperSide ? "right" : yLineMode));
  return commands;
}

function renderExtraAxisTickPasses(axisOptions = {}, addplots = [], ranges = {}, geometry = {}) {
  const commands = [];
  for (const axis of ["x", "y"]) {
    const pass = extraAxisTickPassOptions(axisOptions, axis, addplots, ranges);
    if (!pass) continue;
    commands.push(...renderExtraAxisGrid(pass, axis, ranges, geometry));
    commands.push(...renderAxisTickPass(pass, addplots, ranges, geometry));
  }
  return commands;
}

export function extraAxisTickPassOptions(axisOptions = {}, axis = "x", addplots = [], ranges = {}) {
  const rawTicks = axisOptions[`extra ${axis} ticks`];
  if (!hasExplicitTickOption(rawTicks) || ticksDisabled(rawTicks)) return null;
  const min = Number(ranges[`${axis}Min`]);
  const max = Number(ranges[`${axis}Max`]);
  const values = axisTickValues(rawTicks, axis, addplots).filter((value) =>
    Number.isFinite(value) && (!Number.isFinite(min) || value >= min - 1e-9) && (!Number.isFinite(max) || value <= max + 1e-9)
  );
  if (!values.length) return null;

  const pass = mergeExtraTickScope(axisOptions, axis);
  pass[`${axis}tick`] = `{${values.join(",")}}`;
  for (const other of ["x", "y", "z"].filter((candidate) => candidate !== axis)) {
    pass[`${other}tick`] = "\\empty";
  }
  for (const candidate of ["x", "y", "z"]) pass[`minor ${candidate} tick num`] = 0;
  pass["pgfplots disable minor ticks"] = true;
  pass[`hide obscured ${axis} ticks`] = false;
  pass["scaled ticks"] = false;
  pass["scaled x ticks"] = false;
  pass["scaled y ticks"] = false;
  delete pass[`pgfplots symbolic ${axis} labels`];
  delete pass[`${axis}ticklabels`];
  const explicitLabels = axisOptions[`extra ${axis} tick labels`];
  if (explicitLabels !== undefined) pass[`${axis}ticklabels`] = explicitLabels;
  const explicitTemplate = axisOptions[`extra ${axis} tick label`];
  if (explicitTemplate !== undefined) pass[`${axis}ticklabel`] = explicitTemplate;
  if (axisTickNumberFormat(pass, axis).precision === undefined) {
    pass["tick label style"] = joinOptions([
      pass["tick label style"] || "",
      "/pgf/number format/precision=2"
    ]);
  }
  pass["pgfplots extra tick pass"] = axis;
  pass["pgfplots extra tick values"] = values;
  return pass;
}

function mergeExtraTickScope(axisOptions, axis) {
  const merged = { ...axisOptions };
  for (const rawStyle of [axisOptions["extra tick style"], axisOptions[`extra ${axis} tick style`]]) {
    for (const value of Array.isArray(rawStyle) ? rawStyle : [rawStyle]) {
      if (value === undefined || value === null || value === true || value === false || String(value).trim() === "") continue;
      const parsed = parseOptions(stripBalancedOuterBracesForList(String(value).trim()));
      for (const [key, styleValue] of Object.entries(parsed)) {
        if (isComposableAxisStyle(key) && merged[key] !== undefined) {
          merged[key] = joinOptions([String(merged[key]), String(styleValue)]);
        } else {
          merged[key] = styleValue;
        }
      }
    }
  }
  return merged;
}

function isComposableAxisStyle(key) {
  return /(?:^|\s)(?:style|ticklabel style)$/.test(String(key));
}

function renderExtraAxisGrid(axisOptions, axis, ranges, geometry) {
  if (!axisGridEnabled(axisOptions, axis)) return [];
  const values = axisOptions["pgfplots extra tick values"] || [];
  const spanRanges = geometry.lineRanges || geometry.transformRanges || ranges;
  const style = joinOptions([
    "axis grid",
    axisOptions["axis grid color"] || "black!25",
    `line width=${axisOptions["axis grid line width"] || "0.4pt"}`,
    axisOptions["grid style"] || axisOptions["major grid style"] || "",
    axisOptions[`${axis} major grid style`] || ""
  ]);
  return values.map((value) => {
    const from = axis === "x"
      ? geometry.mapPoint({ x: value, y: spanRanges.yMin })
      : geometry.mapPoint({ x: spanRanges.xMin, y: value });
    const to = axis === "x"
      ? geometry.mapPoint({ x: value, y: spanRanges.yMax })
      : geometry.mapPoint({ x: spanRanges.xMax, y: value });
    return `\\draw[${style}] ${formatAxisPoint(from)} -- ${formatAxisPoint(to)};`;
  });
}

function axisGridEnabled(axisOptions, axis) {
  const specific = axis === "x"
    ? axisOptions["x grid"] ?? axisOptions.xgrid ?? axisOptions.xmajorgrids
    : axisOptions["y grid"] ?? axisOptions.ygrid ?? axisOptions.ymajorgrids;
  const raw = specific === undefined || specific === null || specific === "" ? axisOptions.grid : specific;
  const value = String(raw || "").trim().toLowerCase();
  return Boolean(value) && !["false", "none", "minor", "off"].includes(value);
}

function automaticTickPlanningRange(axisOptions = {}, axis, ranges = {}, geometry = {}) {
  const min = Number(ranges[`${axis}Min`]);
  const max = Number(ranges[`${axis}Max`]);
  if (!isMiddleAxis(axisOptions) || !axisTransformRangeIsEnlarged(geometry, axis, min, max)) {
    return { min, max };
  }
  const transformedMin = Number(geometry.transformRanges?.[`${axis}Min`]);
  const transformedMax = Number(geometry.transformRanges?.[`${axis}Max`]);
  return Number.isFinite(transformedMin) && Number.isFinite(transformedMax) && transformedMax > transformedMin
    ? { min: transformedMin, max: transformedMax }
    : { min, max };
}

function axisTickLabelFontOption(axisOptions = {}, axis) {
  const candidates = [
    axisOptions["axis tick label font"],
    fontFromStyle(axisOptions["tick label style"]),
    fontFromStyle(axisOptions["ticklabel style"]),
    fontFromStyle(axisOptions.ticklabelStyle),
    axisOptions[`${axis} tick label font`],
    axisOptions[`${axis}ticklabel font`],
    fontFromStyle(axisOptions[`${axis} tick label style`]),
    fontFromStyle(axisOptions[`${axis}ticklabel style`])
  ];
  return candidates.filter((value) => value !== undefined && value !== null && String(value).trim()).at(-1) || "";
}

function pgfplotsTickLabelTextWidthScale(fontCommand = "", axisOptions = {}, label = "") {
  if (axisOptions["datavis axis label placement"]) return "tikzkit text width scale=1";
  // A fitted width disables native literal-text painting, leaving its SVG
  // middle baseline inconsistent with the TeX box used by the node anchor.
  // Literal and multiline CM hboxes now share measurement with painting.
  // Optical font selection is already in that box, so never fit it again.
  if (pgfplotsUsesNative2DText(axisOptions)) {
    return "tikzkit text width scale=1";
  }
  const scale = /\\scriptsize\b/.test(String(fontCommand || ""))
    ? PGFPLOTS_SCRIPTSIZE_TICK_LABEL_TEXT_WIDTH_SCALE
    : PGFPLOTS_TICK_LABEL_TEXT_WIDTH_SCALE;
  return `tikzkit text width scale=${scale}`;
}

export function axisTickLabelAnchor(style = {}, fallback = "center", axis = "") {
  if (style.anchor !== undefined && style.anchor !== null) {
    const explicit = String(style.anchor).trim().replace(/^\{([\s\S]*)\}$/, "$1").trim();
    if (explicit) return explicit;
  }
  if (axisTickLabelRotation(style)) {
    if (axis === "x" && (fallback === "north" || fallback === "south")) {
      return fallback === "north" ? "near xticklabel" : "near xticklabel opposite";
    }
    if (axis === "y" && (fallback === "east" || fallback === "west")) {
      return fallback === "east" ? "near yticklabel" : "near yticklabel opposite";
    }
  }
  return fallback;
}

export function axisTickLabelRotation(style = {}) {
  const value = style.rotate;
  if (value === undefined || value === null || value === true || String(value).trim() === "") return "";
  return `rotate=${String(value).trim()}`;
}

export function axisTickLabelAlignment(style = {}) {
  const explicit = String(style.align || "").trim().replace(/^\{([\s\S]*)\}$/, "$1").trim().toLowerCase();
  if (!["left", "flush left", "right", "flush right", "center", "flush center", "justify", "none"].includes(explicit)) {
    return "";
  }
  return `align=${explicit}`;
}

export function axisTickLabelPositionOptions(style = {}) {
  return ["shift", "xshift", "yshift", "outer sep", "inner xsep", "inner ysep"]
    .filter((key) => style[key] !== undefined && style[key] !== null && style[key] !== true && String(style[key]).trim() !== "")
    .map((key) => `${key}=${String(style[key]).trim()}`);
}

export function axisTickLabelTextOption(style = {}, fallback = "") {
  const value = style.text !== undefined && style.text !== null && style.text !== true ? style.text : fallback;
  return value === undefined || value === null || String(value).trim() === "" ? "" : `text=${String(value).trim()}`;
}

function axisTickDrawStyle(axisOptions = {}, axis = "x", kind = "major") {
  return joinOptions([
    axisOptions["tick style"] || "",
    axisOptions[`${kind} tick style`] || "",
    axisOptions[`${axis} tick style`] || axisOptions[`${axis}tick style`] || "",
    axisOptions[`${axis} ${kind} tick style`] || ""
  ]);
}

function fontFromStyle(rawStyle) {
  if (rawStyle === undefined || rawStyle === null || rawStyle === true || rawStyle === false) return "";
  return parseOptions(stripBalancedOuterBracesForList(String(rawStyle).trim())).font || "";
}

export function majorTickValues(min, max, maxTicks = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return [];
  const step = majorTickStep(min, max, maxTicks);
  const start = Math.ceil(min / step) * step;
  const values = [];
  for (let value = start; value <= max + step * 0.2; value += step) {
    values.push(roundAxis(value));
    if (values.length >= 200) break;
  }
  return values;
}

function majorTickStep(min, max, maxTicks) {
  const span = max - min;
  const rawStep = Math.abs(span) / Math.max(1, maxTicks - 1);
  const exponent = Math.floor(Math.log10(rawStep));
  const base = 10 ** exponent;
  const fraction = rawStep / base;
  const tolerance = 1e-9;
  const niceFraction =
    fraction < 1.5 - tolerance ? 1 : fraction < 3.5 - tolerance ? 2 : fraction < 7.5 - tolerance ? 5 : 10;
  return niceFraction * base;
}

export function axisMajorTickValues(axisOptions = {}, axis, min, max, maxTicks = 5) {
  return isLogAxis(axisOptions, axis)
    ? axisLogMajorTickValues(axisOptions, axis, min, max, maxTicks)
    : majorTickValues(min, max, maxTicks);
}

export function axisAutoMajorTickCount(axis, geometry = {}, fallback = 6, maxSpacing = PGFPLOTS_DEFAULT_MAX_SPACE_BETWEEN_TICKS) {
  const length = Number(axis === "x" ? geometry.width : geometry.height);
  if (!Number.isFinite(length) || length <= 0) return fallback;
  const targetSpacing = Number(maxSpacing);
  if (!Number.isFinite(targetSpacing) || targetSpacing <= 0) return fallback;
  return Math.max(2, Math.floor(length / targetSpacing) + 1);
}

export function axisAutoMajorTickCountForOptions(axisOptions = {}, axis, min, max, geometry = {}, fallback = 6) {
  // PGF divides a dimension by this integer, so a bare value is in pt, not cm.
  const spacing = String(axisOptions["max space between ticks"] ?? "35pt").trim();
  const configuredSpacing = parseDimension(Number.isFinite(Number(spacing)) ? `${spacing}pt` : spacing, {});
  const automaticCount = axisAutoMajorTickCount(axis, geometry, fallback, configuredSpacing);
  if (usesBoundedMiddleFrame(axisOptions)) return Math.max(automaticCount, minimumLinearTickCount(axisOptions));
  const scaledCount = axis === "y" && axisTickScale(axisOptions, "y", [min, max])
    ? Math.min(automaticCount, 6)
    : automaticCount;
  const requestedMinimum = isLogAxis(axisOptions, axis)
    ? Math.floor(Number(axisOptions["try min ticks"]))
    : minimumLinearTickCount(axisOptions);
  const count = Number.isFinite(requestedMinimum) && requestedMinimum >= 2
    ? Math.max(scaledCount, requestedMinimum)
    : scaledCount;
  const span = Number(max) - Number(min);
  if (
    axis === "x" &&
    isMiddleAxis(axisOptions) &&
    axisTransformRangeIsEnlarged(geometry, "x", min, max) &&
    Number.isFinite(span) &&
    span > 0 &&
    span <= 4
  ) {
    return Math.max(count, 7);
  }
  return count;
}

function axisTransformRangeIsEnlarged(geometry = {}, axis, min, max) {
  const transformedMin = Number(geometry.transformRanges?.[`${axis}Min`]);
  const transformedMax = Number(geometry.transformRanges?.[`${axis}Max`]);
  const rawMin = Number(min);
  const rawMax = Number(max);
  if (![transformedMin, transformedMax, rawMin, rawMax].every(Number.isFinite)) return false;
  const spanScale = Math.max(Math.abs(rawMax - rawMin), Math.abs(transformedMax - transformedMin));
  const tolerance = spanScale * 1e-6;
  return transformedMin < rawMin - tolerance || transformedMax > rawMax + tolerance;
}

function axisTickDistance(axisOptions, axis) {
  const raw = axisOptions?.[`${axis}tick distance`] ?? axisOptions?.[`${axis} tick distance`];
  return axisNumber(raw, NaN);
}

export function tickDistanceValues(axisOptions = {}, axis, min, max) {
  const step = axisTickDistance(axisOptions, axis);
  if (!Number.isFinite(step) || step <= 0 || !Number.isFinite(min) || !Number.isFinite(max) || min > max) return [];
  const values = [];
  const epsilon = Math.max(1e-9, Math.abs(max - min) * 1e-10);
  for (let value = Math.ceil((min - epsilon) / step) * step; value <= max + epsilon; value += step) {
    values.push(roundAxis(value));
    if (values.length > 200) break;
  }
  return values;
}

function explicitMinorTickValues(axisOptions = {}, axis, addplots = []) {
  const raw =
    axisOptions[`${axis} minor tick values`] ??
    axisOptions[`minor ${axis}tick`] ??
    axisOptions[`minor ${axis} tick`];
  return hasExplicitTickOption(raw) ? axisTickValues(raw, axis, addplots) : null;
}

// pgfplotsticks.code.tex replays the same prepared positions for 2D minor
// ticks and grids, including the first subdivision on a logarithmic decade.
export function axisMinorTickValues2D(options, axis, majorTicks, min, max, addplots) {
  return axisMinorTickValues(options, axis, majorTicks, min, max, addplots,
    !usesDatavisTicks(options) && !options[`${axis} minor tick visualized`]);
}

function usesDatavisTicks(options) {
  return Boolean(options["datavis axis label placement"] || options["datavis boxed axes"] || options["datavis clean axes"]);
}

export function axisMinorTickValues(axisOptions = {}, axis, majorTicks = [], min, max, addplots = [], nativePositions = false) {
  const explicit = explicitMinorTickValues(axisOptions, axis, addplots);
  if (explicit) return explicit;
  return isLogAxis(axisOptions, axis)
    ? axisLogMinorTickValues(axisOptions, axis, majorTicks, min, max, nativePositions)
    : automaticMinorTickValues(axisOptions, axis, majorTicks, min, max);
}

function automaticMinorTickValues(axisOptions = {}, axis, majorTicks = [], min, max) {
  const raw = axisOptions[`minor ${axis} tick num`] ?? axisOptions["minor tick num"];
  if (!hasExplicitTickOption(raw)) return [];
  const minorTickNum = Number(raw);
  if (!Number.isInteger(minorTickNum) || minorTickNum === 0 || majorTicks.length < 2) return [];
  const values = [];
  const seen = new Set();
  const minNumber = Number(min);
  const maxNumber = Number(max);
  const tolerance = 1e-9;
  const numericMajorTicks = majorTicks.map(Number).filter(Number.isFinite);
  const firstStep = numericMajorTicks[1] - numericMajorTicks[0];
  const lastStep = numericMajorTicks.at(-1) - numericMajorTicks.at(-2);
  const intervalPairs = [
    [numericMajorTicks[0] - firstStep, numericMajorTicks[0]],
    ...numericMajorTicks.slice(0, -1).map((current, index) => [current, numericMajorTicks[index + 1]]),
    [numericMajorTicks.at(-1), numericMajorTicks.at(-1) + lastStep]
  ];
  for (const [current, next] of intervalPairs) {
    if (!Number.isFinite(current) || !Number.isFinite(next)) continue;
    const distance = (next - current) / (minorTickNum + 1);
    if (!Number.isFinite(distance) || Math.abs(distance) < 1e-12) continue;
    for (const minorIndex of foreachIntegerSequence(1, minorTickNum)) {
      const value = roundAxis(current + minorIndex * distance);
      if (Number.isFinite(minNumber) && value < minNumber - tolerance) continue;
      if (Number.isFinite(maxNumber) && value > maxNumber + tolerance) continue;
      const key = tickValueKey(value);
      if (seen.has(key)) continue;
      seen.add(key);
      values.push(value);
    }
  }
  return values;
}

function tickValueKey(value) {
  return Number(value).toFixed(12);
}

function foreachIntegerSequence(start, end) {
  const step = start <= end ? 1 : -1;
  const values = [];
  for (let value = start; step > 0 ? value <= end : value >= end; value += step) values.push(value);
  return values;
}

export function axisTickValues(raw, axis, addplots = []) {
  const text = String(raw || "").trim().replace(/^\{([\s\S]*)\}$/, "$1").trim();
  if (!text || text === "\\empty" || text === "empty") return [];
  if (text === "data") {
    // PGFPlots records ticks only in the first plot's coordinate stream.
    // Box limits are surveyed separately; only actual outliers enter that stream.
    const first = addplots[0];
    const values = (first?.dataTickPoints ?? first?.points ?? []).map((point) => point[axis]).filter(Number.isFinite);
    return [...new Set(values)];
  }
  return axisNumberList(text);
}

function hasExplicitTickOption(raw) {
  if (raw === undefined || raw === null) return false;
  if (raw === true || raw === false) return true;
  return String(raw).trim() !== "";
}

function ticksDisabled(raw) {
  if (raw === undefined || raw === null || raw === false) return false;
  const text = String(raw).trim().toLowerCase();
  return text === "none" || text === "false" || text === "off" || text === "\\empty" || text === "empty";
}

function axisTickVisualRenderConfig(axisOptions = {}, axis = "x", kind = "major", defaultLength = 0, defaultStyle = "") {
  const prefix = `${axis} ${kind} tick`;
  if (!axisOptions[`${prefix} visualized`]) return null;
  const low = axisVisualTickDimension(axisOptions[`${prefix} low`], -defaultLength);
  const high = axisVisualTickDimension(axisOptions[`${prefix} high`], defaultLength);
  return {
    low,
    high,
    direction: axisVisualTickDirection(axisOptions[`${prefix} direction axis`], axis),
    style: joinOptions([defaultStyle, axisOptions[`${prefix} style`] || ""]),
    tickTextAtLow: axisOptions[`${prefix} text at low`] === true,
    tickTextAtHigh: axisOptions[`${prefix} text at high`] === true,
    xAxisGoto: axisOptions[`${prefix} x axis goto`],
    yAxisGoto: axisOptions[`${prefix} y axis goto`]
  };
}

function axisVisualTickDimension(raw, fallback) {
  if (raw === undefined || raw === null || raw === true || raw === false || raw === "") return fallback;
  const parsed = parseDimension(String(raw), {});
  return Number.isFinite(parsed) ? parsed : fallback;
}

function axisVisualTickDirection(raw, tickAxis) {
  const text = String(raw || "").trim().toLowerCase();
  if (/\bx\s+axis\b|\bx\b/.test(text)) return "x";
  if (/\by\s+axis\b|\by\b/.test(text)) return "y";
  return tickAxis === "x" ? "y" : "x";
}

function axisTickSegment(base, visual, tickAxis, defaultDx, defaultDy) {
  if (!visual) return [base, offsetPoint(base, defaultDx, defaultDy)];
  const direction = visual.direction || (tickAxis === "x" ? "y" : "x");
  const from = direction === "x" ? offsetPoint(base, visual.low, 0) : offsetPoint(base, 0, visual.low);
  const to = direction === "x" ? offsetPoint(base, visual.high, 0) : offsetPoint(base, 0, visual.high);
  return [from, to];
}

export function normalizedTickAlignment(axisOptions = {}, axis, middleAxis = false) {
  const keys = Object.keys(axisOptions);
  const alignment = latestOrderedOption(axisOptions, keys, ["tick align", `${axis} tick align`, `${axis}tick align`]);
  const openLine = latestOrderedNonBoxedAxisOption(axisOptions, keys, axis);
  if (openLine.index > alignment.index) return "center";
  const raw = alignment.value;
  const normalized = String(raw || "").trim().toLowerCase();
  if (normalized === "inside" || normalized === "outside" || normalized === "center") return normalized;
  return middleAxis ? "center" : "inside";
}

function latestOrderedOption(options, keys, candidates) {
  let latest = { index: -1, value: undefined };
  for (const key of candidates) {
    const index = keys.indexOf(key);
    if (index > latest.index) latest = { index, value: options[key] };
  }
  return latest;
}

function latestOrderedNonBoxedAxisOption(axisOptions, keys, axis) {
  let latest = { index: -1, value: undefined };
  for (const key of ["axis", "axis lines", `axis ${axis} line`]) {
    const index = keys.indexOf(key);
    const value = String(axisOptions[key] || "").trim().toLowerCase();
    if (index > latest.index && ["middle", "center", "left", "bottom", "right", "top"].includes(value)) {
      latest = { index, value };
    }
  }
  return latest;
}

function tickAlignmentOffsetFactor(alignment) {
  if (alignment === "outside") return 1;
  if (alignment === "center") return 0.5;
  return 0;
}

function alignedMiddleAxisTickSegment(base, tickAxis, tickLength, alignment) {
  const offset = tickLength * tickAlignmentOffsetFactor(alignment);
  const start = -offset;
  const end = tickLength - offset;
  if (tickAxis === "x") return [offsetPoint(base, 0, start), offsetPoint(base, 0, end)];
  return [offsetPoint(base, start, 0), offsetPoint(base, end, 0)];
}

// PGFPlots `tick align` on a box axis: `inside` ticks point into the plot box,
// `outside` ticks point away from it and `center` ticks straddle the frame.
// `inward` is +1 on the lower/left frame edge and -1 on the upper/right edge.
function alignedBoxAxisTickSegment(base, tickAxis, tickLength, alignment, inward) {
  const outward = tickLength * tickAlignmentOffsetFactor(alignment);
  const start = -outward * inward;
  const end = (tickLength - outward) * inward;
  if (tickAxis === "x") return [offsetPoint(base, 0, start), offsetPoint(base, 0, end)];
  return [offsetPoint(base, start, 0), offsetPoint(base, end, 0)];
}

function usesPgfplotsBoxTickAlignment(axisOptions = {}) {
  return (isBoxAxis(axisOptions) || pgfplotsUsesNative2DText(axisOptions)) && !axisOptions["datavis boxed axes"];
}

function axisTickVisualLabelSpecs(visual, lowPoint, highPoint) {
  if (!visual) return [];
  const specs = [];
  if (visual.tickTextAtLow) specs.push({ point: lowPoint, anchor: axisTickVisualLabelAnchor(visual, "low") });
  if (visual.tickTextAtHigh) specs.push({ point: highPoint, anchor: axisTickVisualLabelAnchor(visual, "high") });
  return specs;
}

function axisTickVisualLabelAnchor(visual, endpoint) {
  const direction = visual.direction || "y";
  if (direction === "x") return endpoint === "high" ? "west" : "east";
  return endpoint === "high" ? "south" : "north";
}

function axisTickBaseValue(visual, axis, fallback, ranges) {
  const raw = axis === "x" ? visual?.xAxisGoto : visual?.yAxisGoto;
  const value = String(raw || "").trim().toLowerCase();
  if (value === "min" || value === "padded min") return axis === "x" ? ranges.xMin : ranges.yMin;
  if (value === "max" || value === "padded max") return axis === "x" ? ranges.xMax : ranges.yMax;
  return fallback;
}

function axisTickColor(axisOptions = {}, fallback) {
  if (axisOptions["x axis tick color"] || axisOptions["y axis tick color"] || axisOptions["axis tick color"]) return fallback;
  return isBoxAxis(axisOptions) ? "gray" : fallback;
}

function axisTickLineWidth(axisOptions = {}) {
  if (axisOptions["axis tick line width"]) return axisOptions["axis tick line width"];
  return "0.2pt";
}

function shouldRenderBoxOppositeTicks(axisOptions = {}, axis = "x") {
  if (specificAxisLineMode(axisOptions, axis)) return false;
  if (axisOptions["datavis boxed axes"]) return String((axisOptions["axis lines"] ?? axisOptions.axis) || "").trim().toLowerCase() === "box";
  return isBoxAxis(axisOptions);
}

function shouldRenderInsideBoxTicks(axisOptions = {}) {
  if (axisOptions["datavis boxed axes"]) return axisOptions["datavis tick direction"] === "inner";
  return isBoxAxis(axisOptions);
}

function defaultTickLabelDistance(axisOptions = {}, axis = "x", tickLength = 0, alignment = "inside") {
  // The datavis tick node is anchored at the low endpoint. Its 1pt inner
  // separation and .1666em outer separation supply the remaining clearance.
  if (axisOptions["datavis axis label placement"]) return tickLength;
  if (isMiddleAxis(axisOptions)) return tickLength * tickAlignmentOffsetFactor(alignment);
  // Native rectangle anchors already include height, depth and outer sep.
  // Applying the old visual-baseline offset would count that clearance twice.
  if (pgfplotsUsesNative2DText(axisOptions)) return tickLength * tickAlignmentOffsetFactor(alignment);
  if (!isBoxAxis(axisOptions)) return tickLength * 1.55;
  // A near-ticklabel anchor places the node's layout boundary on the axis.
  // The x label needs the small TeX baseline/depth compensation measured by
  // the native text box. Outside/centered tick protrusion remains geometric.
  const baselineShift = axis === "x"
    ? PGFPLOTS_BOX_X_TICKLABEL_BASELINE_SHIFT
    : 0;
  return baselineShift + tickLength * tickAlignmentOffsetFactor(alignment);
}

function explicitNonnegativeDimension(raw) {
  if (raw === undefined || raw === null || raw === true || raw === false || String(raw).trim() === "") return NaN;
  const text = String(raw).trim().replace(/^\{([\s\S]*)\}$/, "$1").trim();
  const value = parseDimension(text, {});
  if (!Number.isFinite(value) || value < 0) return NaN;
  if (value > 0) return value;
  return /^[+\-]?(?:0+(?:\.0*)?|\.0+)\s*(?:cm|mm|pt|em|ex|in)?$/i.test(text) ? 0 : NaN;
}

export function axisTickLabelInnerSep(axisOptions = {}, axis = "x") {
  if (axisOptions["axis tick label inner sep"] !== undefined) return axisOptions["axis tick label inner sep"];
  const styles = [
    axisOptions["tick label style"],
    axisOptions["ticklabel style"],
    axisOptions.ticklabelStyle,
    axisOptions[`${axis} tick label style`],
    axisOptions[`${axis}ticklabel style`]
  ];
  let innerSep;
  for (const style of styles) {
    if (style === undefined || style === null || style === true || style === false) continue;
    const value = parseOptions(stripBalancedOuterBracesForList(String(style).trim()))["inner sep"];
    if (value !== undefined) innerSep = value;
  }
  return innerSep;
}

function isBoxAxis(axisOptions = {}) {
  if (axisOptions["hide axis"] || axisOptions.hide) return false;
  if (isMiddleAxis(axisOptions)) return false;
  const raw = axisOptions["axis lines"] ?? axisOptions.axis;
  if (raw === undefined || raw === null || raw === "" || raw === true) return true;
  return String(raw).trim().toLowerCase() === "box";
}

export function pgfplotsTickSides(options, axis) {
  const keys = Object.keys(options);
  const line = latestOrderedOption(options, keys, ["axis", "axis lines", "axis lines*", `axis ${axis} line`, `axis ${axis} line*`]);
  const mode = String(line.value ?? "box").toLowerCase();
  const middle = mode === "middle" || mode === "center";
  const tick = latestOrderedOption(options, keys, ["tickpos", "tick pos", `${axis}tick pos`]);
  const pos = tick.index > line.index ? tick.value : mode === "box" ? "both" : middle ? "middle"
    : mode === "right" || mode === "top" ? "right" : "left";
  const primary = pos === "right" ? "upper" : pos === "middle" ? "middle" : "lower";
  const label = latestOrderedOption(options, keys, ["ticklabelpos", "ticklabel pos", "tick label pos",
    `${axis}ticklabel pos`, `${axis} tick label pos`]).value;
  const labelUpper = mode === "box" && label && label !== "default" ? ["upper", "top", "right"].includes(label) : pos === "right";
  return { primary, both: mode === "box" && pos === "both", labelUpper, labelSide: middle ? "middle" : labelUpper ? "upper" : "lower" };
}

function tickLabelNeedsLayoutBox(axisOptions = {}, axis, lineMode = "", labelStyle = {}) {
  if (axisOptions["datavis axis label placement"]) return true;
  if (pgfplotsUsesNative2DText(axisOptions)) return true;
  if (isBoxAxis(axisOptions)) return true;
  if (axisHasExplicitDescriptionPlacement(axisOptions)) return true;
  // Middle-axis pictures use measured TeX node boxes rather than estimated
  // gutters. The x labels can protrude past either end of the plot as well.
  if (isMiddleAxis(axisOptions) && !axisOptions["pgfplots 3d surface"]) return true;
  // TeX includes the complete rotated node rectangle (including inner sep)
  // in the picture bounding box, even where the painted glyphs are smaller.
  if (axis === "x" && axisTickLabelRotation(labelStyle)) return true;
  // TeX keeps the node's invisible inner sep in the picture bounding box.
  // For a left-side y scale this is what reserves the space before the
  // leftmost glyph, even when the visible text itself is already aligned.
  return axis === "y" && lineMode !== "right" && lineMode !== "none";
}

function specificAxisLineMode(axisOptions = {}, axis) {
  const raw = axisOptions[`axis ${axis} line`] ?? axisOptions[`axis ${axis} line*`];
  if (raw === undefined || raw === null || raw === "") return "";
  if (raw === false) return "none";
  const value = String(raw).trim().toLowerCase();
  if (value === "none" || value === "false" || value === "off" || value === "0") return "none";
  if (value === "top" || value === "right" || value === "bottom" || value === "left") return value;
  return value;
}

function symbolicAxisTickLabels(labels, ticks) {
  return ticks.map((tick) => {
    const index = Math.round(Number(tick));
    return Math.abs(Number(tick) - index) < 1e-8 ? labels[index] ?? "" : "";
  });
}

function scaledAxisTicks(axisOptions, axis, ticks) {
  const scale = axisTickScale(axisOptions, axis, ticks);
  if (!scale) return ticks;
  return ticks.map((tick) => roundAxis(tick * scale.factor));
}

function renderTickScaleLabel(axisOptions, axis, ticks, geometry, lineMode) {
  if (!ticks.length) return [];
  const scale = axisTickScale(axisOptions, axis, ticks);
  if (!scale || scale.displayExponent === 0) return [];
  const origin = geometry.origin || { x: 0, y: 0 };
  const width = Number(geometry.width) || 0;
  const height = Number(geometry.height) || 0;
  const centeredYAxis = axis === "y" && (lineMode === "middle" || lineMode === "center");
  const tickLength = parseDimension(String(axisOptions["major tick length"] || axisOptions.tickwidth || "0.15cm"), {});
  const yTickAlignment = normalizedTickAlignment(axisOptions, "y", isMiddleAxis(axisOptions));
  const middleYAxisScaleOffset = tickLength * tickAlignmentOffsetFactor(yTickAlignment)
    + PGFPLOTS_MIDDLE_Y_SCALE_LABEL_NORMAL_OFFSET;
  let point = axis === "x"
    ? { x: origin.x + width, y: lineMode === "top" ? origin.y + height + 0.12 : origin.y - 0.48 }
    : centeredYAxis
      ? {
          x: origin.x - middleYAxisScaleOffset,
          y: origin.y + height * 1.03
        }
      : {
          x: lineMode === "right" ? origin.x + width : origin.x,
          y: origin.y + height + PGFPLOTS_LEGACY_Y_SCALE_LABEL_SHIFT
        };
  let anchor = axis === "x"
    ? "north east"
    : lineMode === "right"
      ? "south east"
      : centeredYAxis
        ? "south east"
        : "south west";
  const font = pgfplotsRoleFontCommand("tick", axisOptions, axisTickLabelFontOption(axisOptions, axis));
  if (centeredYAxis && !axisOptions["datavis axis label placement"] &&
      !pgfplotsCompatAtLeast(pgfplotsCompatLevel(axisOptions), "1.3")) {
    // Legacy "ylabel absolute" keeps its multiplier above-right of the
    // frame corner, not outside the middle tick labels (the modern style).
    const corner = geometry.mapAxisDescriptionPoint?.({ x: 0, y: 1 }) ?? { x: origin.x, y: origin.y + height };
    point = { x: corner.x, y: corner.y + parseDimension("0.3em", {}) };
    anchor = "south west";
  }
  if (axis === "y" && isBoxAxis(axisOptions) && pgfplotsUsesNative2DText(axisOptions) &&
    pgfplotsCompatAtLeast(pgfplotsCompatLevel(axisOptions), "1.3")) {
    // yticklabel* cs:1.03,-0.3em is measured from the tick axis itself;
    // the starred form does not add the tick-label boxes to the normal.
    const right = lineMode === "right";
    const inset = PGFPLOTS_MIDDLE_Y_SCALE_LABEL_NORMAL_OFFSET;
    point = { x: right ? origin.x + width - inset : origin.x + inset, y: origin.y + 1.03 * height };
    anchor = right ? "south east" : "south west";
  }
  if (axis === "x" && !isMiddleAxis(axisOptions) &&
    pgfplotsCompatAtLeast(pgfplotsCompatLevel(axisOptions), "1.3")) {
    // xlabel near ticks places the scale at xticklabel cs:0.9,5pt.
    // The outward normal flips with upper tick labels, not with tick strokes.
    const upper = lineMode === "top";
    const align = normalizedTickAlignment(axisOptions, "x", false);
    const extent = axisTickLabelNormalExtent(axisOptions, "x", geometry.transformRanges, geometry);
    const offset = tickLength * tickAlignmentOffsetFactor(align) + extent + parseDimension("5.2pt", {});
    point = { x: origin.x + .9 * width, y: upper ? origin.y + height + offset : origin.y - offset };
    anchor = upper ? "south" : "north";
  }
  return [`\\node[${joinOptions(["axis tick scale label", `anchor=${anchor}`, `font=${font}`, "inner sep=0pt"])}] at ${formatAxisPoint(point)} {$\\cdot 10^{${scale.displayExponent}}$};`];
}

function axisTickScale(axisOptions = {}, axis, ticks = []) {
  if (isLogAxis(axisOptions, axis)) return null;
  const labelStyle = axisTickLabelStyleOptions(axisOptions, axis);
  const raw = axisOptions[`scaled ${axis} ticks`] ?? axisOptions["scaled ticks"] ?? labelStyle[`scaled ${axis} ticks`] ?? labelStyle["scaled ticks"];
  if (raw === false) return null;
  const text = String(raw ?? "true").trim().toLowerCase();
  if (text === "false" || text === "none" || text === "off" || text === "0") return null;
  const baseMatch = text.match(/^base\s+10\s*:\s*([-+]?\d+)$/);
  if (!baseMatch) return text === "true" || !text ? automaticAxisTickScale(axisOptions, ticks) : null;
  const exponent = Number(baseMatch[1]);
  if (!Number.isFinite(exponent)) return null;
  return { factor: 10 ** exponent, displayExponent: -exponent };
}

function automaticAxisTickScale(axisOptions = {}, ticks = []) {
  const maxAbs = Math.max(0, ...ticks.map((tick) => Math.abs(Number(tick))).filter(Number.isFinite));
  if (!(maxAbs > 0)) return null;
  const exponent = Math.floor(Math.log10(maxAbs));
  const above = Number(axisOptions["scale ticks above exponent"] ?? 3);
  const below = Number(axisOptions["scale ticks below exponent"] ?? -1);
  if (!(exponent > (Number.isFinite(above) ? above : 3) || exponent < (Number.isFinite(below) ? below : -1))) {
    return null;
  }
  return { factor: 10 ** -exponent, displayExponent: exponent };
}

export function shouldHideObscuredAxisTick(axisOptions, axis, value, ranges) {
  if (isDatavisualizationSchoolBookOriginLabel(axisOptions, axis, value, ranges)) return false;
  if (!obscuredAxisTicksEnabled(axisOptions, axis)) return false;
  const ownMode = effectiveAxisLineMode(axisOptions, axis);
  if (ownMode !== "middle" && ownMode !== "center") return false;

  const otherAxis = axis === "x" ? "y" : "x";
  const otherMode = effectiveAxisLineMode(axisOptions, otherAxis);
  const min = Number(ranges[`${axis}Min`]);
  const max = Number(ranges[`${axis}Max`]);
  const tick = Number(value);
  if (![min, max, tick].every(Number.isFinite)) return false;
  const tolerance = Math.max(Math.abs(max - min) * 1e-9, 1e-9);
  const touches = (target) => Math.abs(tick - target) <= tolerance;

  if (otherMode === "middle" || otherMode === "center") {
    const crossing = axisZeroValue(ranges, axis);
    return touches(crossing);
  }
  if (otherMode === "left" || otherMode === "bottom") return touches(min);
  if (otherMode === "right" || otherMode === "top") return touches(max);
  if (otherMode === "none") return false;
  return touches(min) || touches(max);
}

function isDatavisualizationSchoolBookOriginLabel(axisOptions = {}, axis, value, ranges = {}) {
  if (axis !== "y" || !axisOptions["datavis school book y origin label"]) return false;
  const min = Number(ranges.yMin);
  const max = Number(ranges.yMax);
  const tick = Number(value);
  if (![min, max, tick].every(Number.isFinite) || !(min <= 0 && max >= 0)) return false;
  const tolerance = Math.max(Math.abs(max - min) * 1e-9, 1e-9);
  return Math.abs(tick) <= tolerance;
}

function obscuredAxisTicksEnabled(axisOptions, axis) {
  const raw = axisOptions[`hide obscured ${axis} ticks`];
  if (raw === undefined || raw === null || raw === "") return true;
  if (raw === false) return false;
  return !["false", "0", "off", "no"].includes(String(raw).trim().toLowerCase());
}

function effectiveAxisLineMode(axisOptions, axis) {
  const specific = specificAxisLineMode(axisOptions, axis);
  if (specific) return specific;
  const raw = axisOptions["axis lines"] ?? axisOptions.axis;
  if (raw === false) return "none";
  const common = String(raw ?? "box").trim().toLowerCase() || "box";
  if (common === "left") return axis === "x" ? "bottom" : "left";
  if (common === "right") return axis === "x" ? "top" : "right";
  return common;
}

function autoMajorTickValues(axisOptions, axis, min, max, maxTicks) {
  // pgfplotsticks.code.tex: autoadjust increases try min ticks when the
  // rounded step cannot reach the next candidate. Its seed uses truncation
  // toward zero, so a negative interval intentionally differs from its mirror.
  let count = maxTicks;
  if (!isLogAxis(axisOptions, axis) && !axisOptions["datavis axis label placement"]) {
    const minimum = minimumLinearTickCount(axisOptions);
    for (let attempt = 0; attempt < 15; attempt++) {
      count = Math.max(maxTicks, minimum + attempt);
      const step = majorTickStep(min, max, count);
      if (!(step > 0) || max + step * 1e-9 >= (Math.trunc(min / step) + 1) * step) break;
    }
  }
  const values = axisMajorTickValues(axisOptions, axis, min, max, count);
  return shouldTrimAutoTerminalTicks(axisOptions) ? trimAutoTerminalTicks(values, min, max) : values;
}

function minimumLinearTickCount(axisOptions) {
  const explicit = Number(axisOptions["try min ticks"]);
  if (Number.isFinite(explicit) && explicit >= 2) return Math.floor(explicit);
  // Data visualization has its own tick planner; these defaults are PGFPlots'.
  // `every 3d description` also applies when a top view uses this 2D planner.
  return axisOptions["datavis axis label placement"] ? 2 : axisOptions["pgfplots 3d surface"] ? 3 : 4;
}

function shouldTrimAutoTerminalTicks(axisOptions = {}) {
  return Boolean(axisOptions["datavis clean axes"]);
}

export function autoTickOutsideRange(value, min, max) {
  const low = Number(min);
  const high = Number(max);
  const tick = Number(value);
  if (![low, high, tick].every(Number.isFinite)) return false;
  const span = Math.abs(high - low) || 1;
  // PGFPlots may generate a convenient candidate just beyond the range, but
  // its tick preparation suppresses it before drawing. Keep enough leeway
  // for floating-point reconstruction only, never a visible fraction of a
  // major step.
  const epsilon = Math.max(span * 1e-10, Number.EPSILON * 16 * Math.max(1, Math.abs(low), Math.abs(high)));
  return tick < low - epsilon || tick > high + epsilon;
}

function trimAutoTerminalTicks(values, min, max) {
  const span = Math.abs(max - min) || 1;
  const rangeEpsilon = span * 1e-10;
  const steps = [];
  for (let index = 1; index < values.length; index += 1) {
    const step = Math.abs(values[index] - values[index - 1]);
    if (step > 1e-9) steps.push(step);
  }
  const step = Math.min(...steps);
  const terminalTolerance = Number.isFinite(step) && step > 0 ? Math.max(rangeEpsilon, step * 0.2) : rangeEpsilon;
  const ticks = values.filter((value) => value >= min - terminalTolerance && value <= max + terminalTolerance);
  if (ticks.length < 2) return ticks;
  if (!Number.isFinite(step) || step <= 0) return ticks;
  if (ticks.length > 1 && max - ticks.at(-1) >= 0 && max - ticks.at(-1) < step * 0.12) ticks.pop();
  return ticks;
}

function axisTickLabels(raw, ticks, formatOptions = {}, template = "", interval = false) {
  if (isEmptyTickLabelList(raw)) return ticks.map(() => "");
  const labels = splitBracedList(raw);
  if (labels.length) return ticks.map((_, index) => labels[index] ?? "");
  if (hasTickLabelTemplate(template)) {
    return ticks.map((tick, i) => renderTickLabelTemplate(template, tick, formatOptions, interval ? ticks[i + 1] : undefined));
  }
  return ticks.map((tick) => formatAxisTickLabel(tick, formatOptions));
}

function intervalTickLabelsEnabled(options, axis) {
  return pgfplotsOptionEnabled(options[axis + " tick label as interval"]);
}

export function axisRenderedTickLabels(axisOptions, axis, raw, ticks, formatOptions = {}, template = "") {
  const interval = intervalTickLabelsEnabled(axisOptions, axis);
  const symbolic = axisOptions["pgfplots symbolic " + axis + " labels"];
  const log = isLogAxis(axisOptions, axis);
  let labels;
  if (symbolic) labels = symbolicAxisTickLabels(symbolic, ticks);
  else if (log && !isEmptyTickLabelList(raw) && !splitBracedList(raw).length && !hasTickLabelTemplate(template)) {
    labels = ticks.map(tick => axisLogTickLabel(axisOptions, axis, tick));
  } else {
    // PGF exposes the display logarithm as \tick, not the original data value.
    const values = log && hasTickLabelTemplate(template)
      ? ticks.map(tick => Math.log(tick) / Math.log(axisLogBase(axisOptions, axis)))
      : scaledAxisTicks(axisOptions, axis, ticks);
    labels = axisTickLabels(raw, values, formatOptions, template, interval);
  }
  if (interval && labels.length) labels[labels.length - 1] = "";
  return labels;
}

function hasTickLabelTemplate(template) {
  const text = String(template ?? "").trim();
  return Boolean(text) && text !== "true" && text !== "false";
}

export function renderTickLabelTemplate(template, tick, formatOptions = {}, nextTick) {
  const text = stripBalancedOuterBracesForList(String(template).trim());
  const print = (match, name, local) => {
    const value = name === "tick" ? tick : nextTick;
    if (value === undefined) return match;
    return formatAxisTickLabel(value, local === undefined ? formatOptions
      : pgfNumberFormatOptions(parseOptions(local), formatOptions));
  };
  return text
    .replace(
      /\\pgfmathprintnumber\s*(?:\[([^\]]*)\])?\s*(?:\{\s*\\(tick|nexttick)\s*\}|\\(tick|nexttick)\b)/g,
      (match, local, braced, bare) => print(match, braced || bare, local)
    )
    .replace(/\\(tick|nexttick)\b/g, (match, name) => print(match, name));
}

export function axisTickNumberFormat(axisOptions = {}, axis) {
  return pgfNumberFormatOptions(axisTickLabelStyleOptions(axisOptions, axis));
}

function isEmptyTickLabelList(raw) {
  if (raw === undefined || raw === null || raw === false) return false;
  const text = String(raw || "").trim().replace(/^\{([\s\S]*)\}$/, "$1").trim();
  return text === "" || text === "\\empty" || text.toLowerCase() === "empty";
}

function parseAxisCleanPadding(axisOptions = {}) {
  const raw = axisOptions["datavis clean padding"] || "0.175cm";
  const parsed = parseDimension(String(raw), {});
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0.175;
}

function offsetPoint(point, x, y) {
  return { x: point.x + x, y: point.y + y };
}

function splitBracedList(raw) {
  const text = stripBalancedOuterBracesForList(String(raw || "").trim());
  if (!text) return [];
  if (text === "\\empty" || text.toLowerCase() === "empty") return [];
  // Unlike general TikZ option lists, PGFPlots tick-label lists are positional:
  // `{0,$a$,, $b$,}` intentionally has five entries. Keep blank entries so a
  // later label cannot slide onto the wrong tick.
  return splitTopLevelPreservingEmpty(text, ",").map((part) => stripBalancedOuterBracesForList(part.trim()));
}

function splitTopLevelPreservingEmpty(input, delimiter = ",") {
  const parts = [];
  let current = "";
  let paren = 0;
  let bracket = 0;
  let brace = 0;

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (char === "(") paren += 1;
    if (char === ")") paren = Math.max(0, paren - 1);
    if (char === "[") bracket += 1;
    if (char === "]") bracket = Math.max(0, bracket - 1);
    if (char === "{") brace += 1;
    if (char === "}") brace = Math.max(0, brace - 1);

    if (char === delimiter && !isEscapedListDelimiter(input, index) && paren === 0 && bracket === 0 && brace === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }

  parts.push(current.trim());
  return parts;
}

function isEscapedListDelimiter(input, index) {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && input[cursor] === "\\"; cursor -= 1) backslashes += 1;
  return backslashes % 2 === 1;
}

function stripBalancedOuterBracesForList(raw) {
  const text = String(raw || "").trim();
  if (!text.startsWith("{") || !text.endsWith("}")) return text;
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0 && index < text.length - 1) return text;
    }
    if (depth < 0) return text;
  }
  return depth === 0 ? text.slice(1, -1).trim() : text;
}
