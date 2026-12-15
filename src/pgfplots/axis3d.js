import { createScaledTickFormat, formatAxisNumber, formatAxisPoint, formatScaledAxisTickLabel, joinOptions } from "./format.js";
import { createAxisGeometry, pgfplotsViewDirection } from "./geometry.js";
import { colorbarBox } from "./colorbarGeometry.js";
import { pgfplotsSurfaceColor } from "./surface.js";
import {
  axisAutoMajorTickCount,
  axisMinorTickValues,
  axisRenderedTickLabels,
  axisTickLabelAlignment,
  axisTickLabelAnchor,
  axisTickLabelInnerSep,
  axisTickLabelPositionOptions,
  axisTickLabelRotation,
  axisTickLabelStyleOptions,
  axisTickLabelTextOption,
  axisTickNumberFormat,
  axisTickValues,
  extraAxisTickPassOptions,
  renderAxisTicks,
  tickDistanceValues as axisTickDistanceValues
} from "./ticks.js";
import { parseDimension } from "../engine/math.js";
import { pgfDimension, pgfFixedDivide, pgfFixedMultiply } from "../engine/pgf-fixed-point.js";
import { parseOptions } from "../engine/options.js";
import { shouldRenderAnyAxisGrid } from "./grid.js";
import { isLogAxis } from "./ranges.js";
import { axisLogBase, axisLogTickLabel, nativeLogRegisterBase } from "./logAxis.js";
import { surveyLogTransform } from "./surveyLog.js";
import { pgfplotsPictureFontScale, pgfplotsRoleFontCommand } from "./fonts.js";
import { pgfplotsCompatAtLeast, pgfplotsCompatLevel } from "./compat.js";
import { parseTikzFontPatch } from "../tex/fontSpec.js";
import { layoutNativeMath } from "../tex/mathBox.js";
import { layoutNativeTextRun } from "../tex/textBox.js";
import { axisDescriptionPoint, axisTitlePlacement, renderAxisLabels } from "./labels.js";
import {
  estimateFormulaBox,
  formulaTotalHeight,
  measurePlainTextTeXBoxPt,
  parseMathText
} from "../tikz/textMetrics.js";

export function renderAxis3DBox(axisOptions = {}, ranges, geometry) {
  const style = "axis line, black, line width=0.4pt";
  const axisLines = String(axisOptions["axis lines"] ?? axisOptions.axis ?? "box").trim().toLowerCase();
  if (axisLines === "none" || axisLines === "false") return [];
  if (["left", "middle", "center"].includes(axisLines)) {
    const openStyle = `${style}, -stealth`;
    const edges = axis3DTickLabelEdges(ranges, geometry);
    return ["x", "y", "z"].filter(axis => axis3DLineOnSurface(axisOptions, axis)).map((axis) =>
      `\\draw[${openStyle}] ${formatAxisPoint(edges[axis].from)} -- ${formatAxisPoint(edges[axis].to)};`
    );
  }
  const foreground = axis3DForegroundFaces(axisOptions, geometry);
  return axis3DBoxEdges(ranges, geometry)
    .filter(edge => axis3DLineOnSurface(axisOptions, edge.axis))
    .filter((edge) => !axis3DEdgeIsForeground(edge, foreground))
    .map((edge) => `\\draw[${style}] ${formatAxisPoint(edge.from)} -- ${formatAxisPoint(edge.to)};`);
}

function axis3DLineOnSurface(options, axis) {
  const surface = options["tikzkit 3d surface"];
  return !surface || (axis === "z" ? surface === "x" : surface === "z");
}

export function renderAxis3DBackground(axisOptions, ranges, geometry) {
  const commands = [];
  const plan = axis3DTickPlan(axisOptions, ranges, geometry);
  // pgfplots@draw@axis visits the xy, yz and xz faces in this order.
  // Later grids can cover earlier box edges; flattening all grids into
  // one background layer incorrectly leaves every box edge black.
  for (const surface of ["z", "x", "y"]) {
    const pass = { ...axisOptions, "tikzkit 3d surface": surface };
    commands.push(...renderAxis3DGrid(pass, ranges, geometry, plan));
    commands.push(...renderAxis3DTicks(pass, ranges, geometry, plan).filter(command => command.startsWith("\\draw")));
    commands.push(...renderAxis3DBox(pass, ranges, geometry));
  }
  commands.push(...renderAxis3DTicks(axisOptions, ranges, geometry, plan).filter(command => !command.startsWith("\\draw")));
  return commands;
}

export function renderAxis3DBoxForeground(axisOptions = {}, ranges, geometry) {
  const style = "axis line, black, line width=0.4pt";
  const axisLines = String(axisOptions["axis lines"] ?? axisOptions.axis ?? "box").trim().toLowerCase();
  if (axisLines === "none" || axisLines === "false" || ["left", "middle", "center"].includes(axisLines)) return [];
  if (axis3DBoxMode(axisOptions) === "background") return [];
  const foreground = axis3DForegroundFaces(axisOptions, geometry);
  return axis3DBoxEdges(ranges, geometry)
    .filter((edge) => axis3DEdgeIsForeground(edge, foreground))
    .map((edge) => `\\draw[${style}] ${formatAxisPoint(edge.from)} -- ${formatAxisPoint(edge.to)};`);
}

export function renderAxis3DGrid(axisOptions = {}, ranges, geometry, plan) {
  const background = axis3DBackgroundSides(axisOptions, ranges);
  const commands = [];
  if (shouldRenderAnyAxisGrid(axisOptions)) {
    const ticks = plan?.ticks ?? axis3DTickValues(axisOptions, ranges, geometry);
    const minorTicks = plan?.minorTicks ?? axis3DMinorTickValues(axisOptions, ranges, ticks);
    const style = axis3DGridStyle(axisOptions);
    appendAxis3DGridLines(commands, style, geometry, ranges, background, minorTicks, axisOptions, true);
    appendAxis3DGridLines(commands, style, geometry, ranges, background, ticks, axisOptions, false);
  }
  for (const axis of ["x", "y", "z"]) {
    const pass = extraAxisTickPassOptions(axisOptions, axis, [], ranges);
    if (!pass || !shouldRenderAnyAxisGrid(pass)) continue;
    const ticks = { x: [], y: [], z: [], [axis]: pass["pgfplots extra tick values"] || [] };
    appendAxis3DGridLines(
      commands,
      axis3DGridStyle(pass, axis),
      geometry,
      ranges,
      background,
      ticks,
      pass,
      false
    );
  }
  return dedupeAdjacentCommands(commands);
}

function axis3DGridStyle(axisOptions = {}, axis = "") {
  return joinOptions([
    "axis 3d grid",
    axisOptions["axis grid color"] || "black!25",
    `line width=${axisOptions["axis grid line width"] || "0.4pt"}`,
    axisOptions["grid style"] || axisOptions["major grid style"] || "",
    axis ? axisOptions[`${axis} major grid style`] || "" : ""
  ]);
}

// PGF draws ordinary and extra ticks in distinct scopes. Keep the scoped
// font, rotation and anchor with each position so painting, title clearance
// and the colorbar's parent bounds all use the same label geometry.
function axis3DTickPlan(options, ranges, geometry) {
  const layout = axis3DAnnotationLayout(options, ranges, geometry);
  const ticks = axis3DTickValues(options, ranges, geometry);
  const format = isLogAxis(options, "z") ? null : createScaledTickFormat(ticks.z, scaledTickOptions(options, "z"));
  const precision = format ? scaledTickLabelPrecision(ticks.z, format) : undefined;
  const labels = axis3DRenderedTickLabels(options, ticks, format, precision);
  const ordinary = ["x", "y", "z"].map(axis =>
    axis3DTickPass(options, axis, ticks[axis], labels[axis], layout[axis], geometry));
  const extra = [];
  appendExtraAxis3DTicks(extra, options, ranges, geometry, layout);
  const minorTicks = axis3DMinorTickValues(options, ranges, ticks);
  return { layout, ticks, minorTicks, ordinary, extra, zTickFormat: format };
}

function appendExtraAxis3DTicks(extra, axisOptions, ranges, geometry, layout) {
  for (const axis of ["x", "y", "z"]) {
    const options = extraAxisTickPassOptions(axisOptions, axis, [], ranges);
    if (!options) continue;
    const values = options["pgfplots extra tick values"];
    const labels = axisRenderedTickLabels(options, axis, options[`${axis}ticklabels`], values,
      axisTickNumberFormat(options, axis), options[`${axis}ticklabel`]);
    extra.push(axis3DTickPass(options, axis, values, labels, layout[axis], geometry));
  }
}

function axis3DTickPass(options, axis, values, labels, edge, geometry) {
  const style = axisTickLabelStyleOptions(options, axis);
  const length = parseDimension(String(options["major tick length"] || options.tickwidth || "0.15cm"), {});
  const pass = {
    options, axis, edge, style, length,
    protrusion: axis3DTickProtrusion(options, axis, length),
    shift: axisTickLabelShift(options, axis),
    font: pgfplotsRoleFontCommand("tick", options, axis3DFontOption(options, axis, "tick")),
    rotation: axis3DTickLabelRotationDegrees(style),
    innerSep: axisTickLabelInnerSep(options, axis) ?? defaultPerspectiveTickLabelInnerSep(options, axis),
    numeric: !options[`${axis}ticklabels`] && !options[`${axis}ticklabel`]
  };
  pass.entries = values.map((value, index) => {
    const base = axis3DTickPoint(geometry, edge, axis, value);
    const text = labels[index] ?? "";
    const placement = text === "" ? null : axis3DTickLabelPlacement(pass, base, text);
    return { value, base, text, placement };
  });
  return pass;
}

function axis3DTickPoint(geometry, edge, axis, value) {
  return geometry.mapPoint3d({ x: edge.x, y: edge.y, z: edge.z, [axis]: value });
}

function axis3DTickLabelCommand(pass, text, placement) {
  const { style, font, innerSep, numeric } = pass;
  const options = joinOptions([
    "axis tick label",
    "tikzkit native math, tikzkit tex node anchors, tikzkit layout bbox",
    numeric ? "tikzkit math number" : "",
    `anchor=${placement.anchor}`,
    axisTickLabelRotation(style),
    axisTickLabelAlignment(style),
    ...axisTickLabelPositionOptions(style),
    `font=${font}`,
    `inner sep=${innerSep}`,
    axisTickLabelTextOption(style)
  ]);
  return `\\node[${options}] at ${formatAxisPoint(placement.point)} {${text}};`;
}

export function renderAxis3DTicks(axisOptions, ranges, geometry, plan = axis3DTickPlan(axisOptions, ranges, geometry)) {
  const commands = [];
  const { layout, ordinary, extra, minorTicks, zTickFormat } = plan;
  const boxTickEdges = ordinary.some(({ axis }) => shouldRenderOpposite3DTicks(axisOptions, axis))
    ? axis3DBoxTickEdges(axisOptions, ranges, geometry) : {};
  const appendStrokes = (options, axis, value, base, style, length) => {
    const edge = layout[axis];
    commands.push(...axis3DEdgeTickCommands(options, axis, base, edge, style, length));
    if (shouldRenderOpposite3DTicks(options, axis)) {
      commands.push(...additionalBoxTickCommands(options, axis, value, edge, boxTickEdges[axis], geometry, style, length));
    }
  };
  const minorTickLength = parseDimension(String(axisOptions["minor tick length"] || axisOptions.subtickwidth || "0.1cm"), {});
  for (const [axis, values] of Object.entries(minorTicks)) {
    const style = axis3DTickStyle(axisOptions, axis, "minor");
    for (const value of values) {
      appendStrokes(axisOptions, axis, value, axis3DTickPoint(geometry, layout[axis], axis, value), style, minorTickLength);
    }
  }
  const appendPass = pass => {
    const { axis, length } = pass;
    const surface = axisOptions["tikzkit 3d surface"];
    const options = surface ? { ...pass.options, "tikzkit 3d surface": surface } : pass.options;
    const style = axis3DTickStyle(options, axis);
    for (const { value, base, text, placement } of pass.entries) {
      appendStrokes(options, axis, value, base, style, length);
      if (placement) commands.push(axis3DTickLabelCommand(pass, text, placement));
    }
  };
  ordinary.forEach(appendPass);
  if (zTickFormat?.scaled) {
    const text = `$${zTickFormat.scaleLabel}$`;
    const placement = axis3DTickScaleLabelPlacement(axisOptions, layout.z, text);
    commands.push(`\\node[axis tick scale label, tikzkit native math, tikzkit tex node anchors, tikzkit layout bbox, anchor=center, font=${placement.font}, inner sep=0pt] at ${formatAxisPoint(placement.point)} {${text}};`);
  }
  extra.forEach(appendPass);
  return dedupeAdjacentCommands(commands.filter(Boolean));
}

function axis3DTickStyle(axisOptions = {}, axis = "x", kind = "major") {
  return joinOptions([
    kind === "minor" ? "axis minor tick" : "axis tick",
    axisOptions[`${axis} axis tick color`] || axisOptions["axis tick color"] || "gray",
    `line width=${axisOptions["axis tick line width"] || "0.2pt"}`,
    axisOptions["tick style"] || "",
    axisOptions[`${kind} tick style`] || "",
    axisOptions[`${axis} tick style`] || axisOptions[`${axis}tick style`] || "",
    axisOptions[`${axis} ${kind} tick style`] || ""
  ]);
}

function shouldRenderOpposite3DTicks(axisOptions = {}, axis) {
  const raw = axisOptions[`axis ${axis} line`] ?? axisOptions[`axis ${axis} line*`] ?? axisOptions["axis lines"] ?? axisOptions.axis ?? "box";
  return String(raw).trim().toLowerCase() === "box";
}

function defaultPerspectiveTickLabelInnerSep(axisOptions = {}, axis) {
  return ".3333em";
}

function axis3DTickValues(axisOptions = {}, ranges = {}, geometry = {}) {
  const xTicks = axisTickValues(axisOptions.xtick, "x", []);
  const yTicks = axisTickValues(axisOptions.ytick, "y", []);
  const zTicks = axisTickValues(axisOptions.ztick, "z", []);
  const xDistanceTicks = axisTickDistanceValues(axisOptions, "x", ranges.xMin, ranges.xMax);
  const yDistanceTicks = axisTickDistanceValues(axisOptions, "y", ranges.yMin, ranges.yMax);
  const zDistanceTicks = axisTickDistanceValues(axisOptions, "z", ranges.zMin, ranges.zMax);
  return {
    x: axis3DTicksExplicitlyEmpty(axisOptions.xtick) ? [] : xTicks.length ? xTicks : xDistanceTicks.length ? xDistanceTicks : automaticAxis3DTickValuesForAxis(axisOptions, "x", ranges, geometry),
    y: axis3DTicksExplicitlyEmpty(axisOptions.ytick) ? [] : yTicks.length ? yTicks : yDistanceTicks.length ? yDistanceTicks : automaticAxis3DTickValuesForAxis(axisOptions, "y", ranges, geometry),
    z: axis3DTicksExplicitlyEmpty(axisOptions.ztick) ? [] : zTicks.length ? zTicks : zDistanceTicks.length ? zDistanceTicks : automaticAxis3DTickValuesForAxis(axisOptions, "z", ranges, geometry)
  };
}

function axis3DMinorTickValues(axisOptions = {}, ranges = {}, majorTicks = {}) {
  return Object.fromEntries(["x", "y", "z"].map(axis => {
    const major = majorTicks[axis] || [];
    const values = axisMinorTickValues(axisOptions, axis, major, ranges[`${axis}Min`], ranges[`${axis}Max`]);
    const explicit = [`${axis} minor tick values`, `minor ${axis}tick`, `minor ${axis} tick`]
      .some(key => axisOptions[key] !== undefined);
    if (!explicit && isLogAxis(axisOptions, axis) && axisLogBase(axisOptions, axis) === 10 &&
        major.length >= 2 && major.every((value, i) => !i || Math.abs(Math.log10(value / major[i - 1]) - 1) < 1e-8)) {
      // pgfplotsticks loops over factors 1..9, except at the final seed.
      // The shorter tick at factor 1 is visible on the box's other faces.
      values.push(...major.slice(0, -1));
      values.sort((a, b) => a - b);
    }
    return [axis, values];
  }));
}

function axis3DTicksExplicitlyEmpty(raw) {
  if (raw === undefined || raw === null || raw === false) return false;
  const value = String(raw).trim().replace(/^\{([\s\S]*)\}$/, "$1").trim().toLowerCase();
  return value === "" || value === "none" || value === "\\empty" || value === "empty";
}

function automaticAxis3DTickValuesForAxis(axisOptions, axis, ranges, geometry) {
  const min = ranges[`${axis}Min`], max = ranges[`${axis}Max`];
  const count = axis3DAutoMajorTickCount(axisOptions, axis, ranges, geometry);
  const length = axis3DProjectedAxisLength(axis, ranges, geometry);
  const tolerance = axis3DTickPlacementTolerance(axisOptions, axis, max - min, length);
  return isLogAxis(axisOptions, axis)
    ? automaticLogAxis3DTickValues(axisOptions, axis, min, max, count, length)
    : automaticAxis3DTickValues(min, max, count, axis3DMinimumTickCount(axisOptions), tolerance);
}

function axis3DTickPlacementTolerance(options, axis, span, length) {
  // Native tick placement tolerance is a physical distance, converted back
  // to data coordinates using the final projected axis basis.
  const cm = parseDimension(String(options[`${axis}tick placement tolerance`] ?? options["tick placement tolerance"] ?? "0.05pt"), {});
  return length > 0 ? Math.abs(span) * cm / length : 1e-10;
}

function axis3DLogTickInterval(registerBase, min, max, desired) {
  // pgfplotscoordprocessing uses ln registers but prints powers of ten by
  // default. Selecting a basis explicitly makes both conversions identities.
  const transform = surveyLogTransform(registerBase);
  const unit = registerBase === Math.E ? pgfDimension(2.3025851) : 1;
  const scale = registerBase === Math.E ? pgfDimension(.434294) : 1;
  const lower = pgfDimension(transform(min));
  const upper = pgfDimension(transform(max)) + pgfDimension(.001);
  const span = upper - lower;
  const low = pgfFixedMultiply(lower, scale);
  const raw = pgfFixedMultiply(pgfFixedDivide(span, desired - 1), scale);
  let step = Math.max(1, Math.floor(raw));
  // pgfplotsticks subtracts one even for exact negative integers. The
  // subsequent half-stride comparison is in registers, not display powers.
  const correction = low < 0 ? 1 : 0;
  let seed = Math.trunc(low) - correction;
  if (step > 1 && 2 * (lower - seed * unit) < step * unit) seed++;
  if (upper < (seed + 2 * step) * unit) {
    // A short range retries with the linear 1/2/5 rule in display powers.
    const intervals = desired > 3 ? desired - 2 : desired - 1;
    step = niceAxis3DTickStep(pgfFixedDivide(pgfFixedMultiply(span, scale), intervals));
    seed = (Math.trunc(pgfFixedDivide(low, step)) - correction) * step;
  }
  return { seed, step };
}

function automaticLogAxis3DTickValues(axisOptions, axis, min, max, count, length) {
  const base = axisLogBase(axisOptions, axis);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || min >= max) return [];
  const low = Math.log(min) / Math.log(base), high = Math.log(max) / Math.log(base);
  const { seed, step } = axis3DLogTickInterval(nativeLogRegisterBase(axisOptions, axis), min, max, Math.max(2, count));
  if (!Number.isFinite(seed) || !(step > 0)) return [];
  const tolerance = axis3DTickPlacementTolerance(axisOptions, axis, high - low, length);
  const values = [];
  for (let i = 0; i < 200; i += 1) {
    const exponent = seed + i * step;
    if (exponent > high + tolerance) break;
    if (exponent >= low - tolerance) values.push(Number((base ** exponent).toPrecision(12)));
  }
  return values;
}

function formatAxis3DTickLabel(axisOptions, axis, value) {
  return isLogAxis(axisOptions, axis) && value > 0
    ? axisLogTickLabel(axisOptions, axis, value)
    : formatAxisNumber(value);
}

function axis3DRenderedTickLabels(axisOptions, ticks, zTickFormat, zTickPrecision) {
  const defaults = {
    x: ticks.x.map((value) => typesetDefaultAxis3DTickLabel(formatAxis3DTickLabel(axisOptions, "x", value))),
    y: ticks.y.map((value) => typesetDefaultAxis3DTickLabel(formatAxis3DTickLabel(axisOptions, "y", value))),
    z: ticks.z.map((value) => isLogAxis(axisOptions, "z")
      ? formatAxis3DTickLabel(axisOptions, "z", value)
      : typesetDefaultAxis3DTickLabel(formatScaledAxisTickLabel(value, zTickFormat, { precision: zTickPrecision })))
  };
  for (const axis of ["x", "y", "z"]) {
    const raw = axisOptions[`${axis}ticklabels`];
    const template = axisOptions[`${axis}ticklabel`];
    if (!hasCustomAxis3DTickLabels(raw, template)) continue;
    defaults[axis] = axisRenderedTickLabels(
      axisOptions,
      axis,
      raw,
      ticks[axis],
      axisTickNumberFormat(axisOptions, axis),
      template
    );
  }
  return defaults;
}

function typesetDefaultAxis3DTickLabel(text) {
  const value = String(text ?? "").trim();
  if (!value || parseMathText(value) || !value.startsWith("-")) return value;
  return value.replace(/^-/, "\u2212");
}

function hasCustomAxis3DTickLabels(raw, template) {
  if (raw !== undefined && raw !== null && raw !== false) return true;
  const value = String(template ?? "").trim();
  return Boolean(value) && value !== "true" && value !== "false";
}

function automaticAxis3DTickValues(min, max, count, minimum, tolerance = 0) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) return [];
  let desired = count;
  // PGF retries when MAX < MIN_seed + 2H, where MIN_seed is
  // (trunc(min/H) - 1)H. Counting visible ticks is not equivalent for
  // positive ranges. Increase try-min-ticks, retaining the size-based count.
  for (let attempt = 0; attempt < 15; attempt += 1) {
    desired = Math.max(count, minimum + attempt);
    const step = majorAxis3DTickStep(min, max, desired);
    const next = (Math.trunc(min / step) + 1) * step;
    if (max + step * 1e-9 >= next) break;
  }
  return majorAxis3DTickValues(min, max, desired, tolerance)
    .filter((tick) => !autoAxis3DTickOutsideRange(tick, min, max, tolerance));
}

function majorAxis3DTickValues(min, max, maxTicks = 5, tolerance = 0) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return [];
  const step = majorAxis3DTickStep(min, max, maxTicks);
  const start = Math.ceil((min - tolerance) / step) * step;
  const values = [];
  for (let value = start; value <= max + step * 0.2; value += step) {
    values.push(roundAxis3DTick(value, min, max));
    if (values.length >= 200) break;
  }
  return values;
}

function majorAxis3DTickStep(min, max, maxTicks) {
  return niceAxis3DTickStep(Math.abs(max - min) / Math.max(1, maxTicks - 1));
}

function niceAxis3DTickStep(rawStep) {
  const exponent = Math.floor(Math.log10(rawStep));
  const base = 10 ** exponent;
  const fraction = rawStep / base;
  const tolerance = 1e-9;
  const niceFraction =
    fraction < 1.5 - tolerance ? 1 : fraction < 3.5 - tolerance ? 2 : fraction < 7.5 - tolerance ? 5 : 10;
  return niceFraction * base;
}

function axis3DAutoMajorTickCount(axisOptions = {}, axis, ranges = {}, geometry = {}) {
  const projectedLength = axis3DProjectedAxisLength(axis, ranges, geometry);
  if (projectedLength > 0) {
    const spacing = axis3DMaxSpaceBetweenTicks(axisOptions);
    const minimum = axis3DMinimumTickCount(axisOptions, axis);
    return Math.max(minimum, Math.floor(projectedLength / spacing) + 1);
  }
  if (axis === "z") return axisAutoMajorTickCount("y", geometry, 6);
  return axisAutoMajorTickCount(axis, geometry, 7);
}

function axis3DMaxSpaceBetweenTicks(axisOptions = {}) {
  const raw = axisOptions["max space between ticks"];
  const source = raw === undefined || raw === null || raw === "" ? "35pt" : /^[-+]?\d*\.?\d+$/.test(String(raw).trim()) ? `${String(raw).trim()}pt` : String(raw);
  const parsed = parseDimension(source, {});
  return Number.isFinite(parsed) && parsed > 0 ? parsed : parseDimension("35pt", {});
}

function axis3DMinimumTickCount(axisOptions = {}, axis) {
  const key = axis && isLogAxis(axisOptions, axis) ? "try min ticks log" : "try min ticks";
  const parsed = Math.floor(Number(axisOptions[key]));
  // PGFPlots applies `every 3d description` after the generic axis
  // defaults. That style lowers `try min ticks` from four to three so
  // compact projected axes do not become crowded with labels.
  return Number.isFinite(parsed) && parsed >= 2 ? parsed : 3;
}

function axis3DProjectedAxisLength(axis, ranges = {}, geometry = {}) {
  if (typeof geometry.mapPoint3d !== "function") return 0;
  const from = {
    x: Number.isFinite(ranges.xMin) ? ranges.xMin : 0,
    y: Number.isFinite(ranges.yMin) ? ranges.yMin : 0,
    z: Number.isFinite(ranges.zMin) ? ranges.zMin : 0
  };
  const to = { ...from };
  if (axis === "x") to.x = Number.isFinite(ranges.xMax) ? ranges.xMax : from.x + 1;
  if (axis === "y") to.y = Number.isFinite(ranges.yMax) ? ranges.yMax : from.y + 1;
  if (axis === "z") to.z = Number.isFinite(ranges.zMax) ? ranges.zMax : from.z + 1;
  const start = geometry.mapPoint3d(from);
  const end = geometry.mapPoint3d(to);
  return Math.hypot((end.x || 0) - (start.x || 0), (end.y || 0) - (start.y || 0));
}

function axis3DGridLine(style, geometry, from, to) {
  return `\\draw[${style}] ${formatAxisPoint(geometry.mapPoint3d(from))} -- ${formatAxisPoint(geometry.mapPoint3d(to))};`;
}

function appendAxis3DGridLines(commands, style, geometry, ranges, background, ticks, axisOptions, minor) {
  const append = (surface, from, to) => {
    if (!axisOptions["tikzkit 3d surface"] || axisOptions["tikzkit 3d surface"] === surface) {
      commands.push(axis3DGridLine(style, geometry, from, to));
    }
  };
  for (const axis of ["x", "y", "z"]) {
    if (minor && !shouldRenderMinor3DGrid(axisOptions, axis)) continue;
    for (const value of ticks[axis] || []) {
      if (axis === "x") {
        append("z", { x: value, y: ranges.yMin, z: background.z }, { x: value, y: ranges.yMax, z: background.z });
        append("y", { x: value, y: background.y, z: ranges.zMin }, { x: value, y: background.y, z: ranges.zMax });
      } else if (axis === "y") {
        append("z", { x: ranges.xMin, y: value, z: background.z }, { x: ranges.xMax, y: value, z: background.z });
        append("x", { x: background.x, y: value, z: ranges.zMin }, { x: background.x, y: value, z: ranges.zMax });
      } else {
        append("y", { x: ranges.xMin, y: background.y, z: value }, { x: ranges.xMax, y: background.y, z: value });
        append("x", { x: background.x, y: ranges.yMin, z: value }, { x: background.x, y: ranges.yMax, z: value });
      }
    }
  }
}

function shouldRenderMinor3DGrid(axisOptions = {}, axis) {
  const axisSpecific = axisOptions[`${axis}minorgrids`] ?? axisOptions[`${axis} minor grids`];
  if (axisSpecific !== undefined && axisSpecific !== null && axisSpecific !== "") {
    return !["false", "none", "off", "0"].includes(String(axisSpecific).trim().toLowerCase());
  }
  const grid = String(axisOptions.grid || "").trim().toLowerCase();
  return grid === "both" || grid === "minor";
}

function axis3DBackgroundSides(axisOptions, ranges) {
  const view = pgfplotsViewDirection(axisOptions);
  return {
    x: view.x >= 0 ? ranges.xMax : ranges.xMin,
    y: view.y >= 0 ? ranges.yMax : ranges.yMin,
    z: view.z >= 0 ? ranges.zMax : ranges.zMin
  };
}

function axis3DTickLabelEdges(ranges, geometry) {
  const candidates = axis3DParallelEdges(ranges, geometry);
  return {
    x: chooseProjectedEdge(candidates.x, "y"),
    y: chooseProjectedEdge(candidates.y, "y"),
    z: chooseProjectedEdge(candidates.z, "x")
  };
}

function axis3DBoxTickEdges(axisOptions, ranges, geometry) {
  const candidates = axis3DParallelEdges(ranges, geometry);
  const foreground = axis3DForegroundSides(axisOptions, ranges, geometry);
  return {
    x: candidates.x.filter((edge) => edge.y !== foreground.y || edge.z !== foreground.z),
    y: candidates.y.filter((edge) => edge.x !== foreground.x || edge.z !== foreground.z),
    z: candidates.z.filter((edge) => edge.x !== foreground.x || edge.y !== foreground.y)
  };
}

function axis3DParallelEdges(ranges, geometry) {
  return {
    x: [
      projectedEdge(geometry, ranges, { y: ranges.yMin, z: ranges.zMin }, { x: ranges.xMin, y: ranges.yMin, z: ranges.zMin }, { x: ranges.xMax, y: ranges.yMin, z: ranges.zMin }),
      projectedEdge(geometry, ranges, { y: ranges.yMin, z: ranges.zMax }, { x: ranges.xMin, y: ranges.yMin, z: ranges.zMax }, { x: ranges.xMax, y: ranges.yMin, z: ranges.zMax }),
      projectedEdge(geometry, ranges, { y: ranges.yMax, z: ranges.zMin }, { x: ranges.xMin, y: ranges.yMax, z: ranges.zMin }, { x: ranges.xMax, y: ranges.yMax, z: ranges.zMin }),
      projectedEdge(geometry, ranges, { y: ranges.yMax, z: ranges.zMax }, { x: ranges.xMin, y: ranges.yMax, z: ranges.zMax }, { x: ranges.xMax, y: ranges.yMax, z: ranges.zMax })
    ],
    y: [
      projectedEdge(geometry, ranges, { x: ranges.xMin, z: ranges.zMin }, { x: ranges.xMin, y: ranges.yMin, z: ranges.zMin }, { x: ranges.xMin, y: ranges.yMax, z: ranges.zMin }),
      projectedEdge(geometry, ranges, { x: ranges.xMin, z: ranges.zMax }, { x: ranges.xMin, y: ranges.yMin, z: ranges.zMax }, { x: ranges.xMin, y: ranges.yMax, z: ranges.zMax }),
      projectedEdge(geometry, ranges, { x: ranges.xMax, z: ranges.zMin }, { x: ranges.xMax, y: ranges.yMin, z: ranges.zMin }, { x: ranges.xMax, y: ranges.yMax, z: ranges.zMin }),
      projectedEdge(geometry, ranges, { x: ranges.xMax, z: ranges.zMax }, { x: ranges.xMax, y: ranges.yMin, z: ranges.zMax }, { x: ranges.xMax, y: ranges.yMax, z: ranges.zMax })
    ],
    z: [
      projectedEdge(geometry, ranges, { x: ranges.xMin, y: ranges.yMin }, { x: ranges.xMin, y: ranges.yMin, z: ranges.zMin }, { x: ranges.xMin, y: ranges.yMin, z: ranges.zMax }),
      projectedEdge(geometry, ranges, { x: ranges.xMin, y: ranges.yMax }, { x: ranges.xMin, y: ranges.yMax, z: ranges.zMin }, { x: ranges.xMin, y: ranges.yMax, z: ranges.zMax }),
      projectedEdge(geometry, ranges, { x: ranges.xMax, y: ranges.yMin }, { x: ranges.xMax, y: ranges.yMin, z: ranges.zMin }, { x: ranges.xMax, y: ranges.yMin, z: ranges.zMax }),
      projectedEdge(geometry, ranges, { x: ranges.xMax, y: ranges.yMax }, { x: ranges.xMax, y: ranges.yMax, z: ranges.zMin }, { x: ranges.xMax, y: ranges.yMax, z: ranges.zMax })
    ]
  };
}

function projectedEdge(geometry, ranges, edge, from, to) {
  const projectedFrom = finitePoint(geometry.mapPoint3d(from));
  const projectedTo = finitePoint(geometry.mapPoint3d(to));
  const transverse = projectedTransverseDirections(geometry, ranges, edge, from, to);
  const sum = Object.values(transverse).reduce((a, b) => ({ x: a.x + b.x, y: a.y + b.y }), { x: 0, y: 0 });
  return {
    ...edge,
    from: projectedFrom,
    to: projectedTo,
    outerNormal: normalizedVector({ x: 0, y: 0 }, sum),
    transverse,
    sides: Object.fromEntries(Object.entries(edge).map(([axis, value]) => [axis, value === ranges[`${axis}Min`] ? "lower" : "upper"])),
    midpoint: {
      x: (projectedFrom.x + projectedTo.x) / 2,
      y: (projectedFrom.y + projectedTo.y) / 2
    }
  };
}

function projectedTransverseDirections(geometry, ranges, edge, from, to) {
  const varyingAxis = ["x", "y", "z"].find((axis) => edge[axis] === undefined);
  const midpoint = {
    x: (from.x + to.x) / 2,
    y: (from.y + to.y) / 2,
    z: (from.z + to.z) / 2
  };
  const projectedMidpoint = finitePoint(geometry.mapPoint3d(midpoint));
  const components = {};
  for (const axis of ["x", "y", "z"]) {
    if (axis === varyingAxis) continue;
    const min = Number(ranges[`${axis}Min`]);
    const max = Number(ranges[`${axis}Max`]);
    if (!Number.isFinite(min) || !Number.isFinite(max) || Math.abs(max - min) < 1e-12) continue;
    const current = Number(edge[axis]);
    const interiorValue = Math.abs(current - min) <= Math.abs(current - max) ? max : min;
    const interiorPoint = { ...midpoint, [axis]: interiorValue };
    const inward = normalizedVector(projectedMidpoint, finitePoint(geometry.mapPoint3d(interiorPoint)));
    if (inward) components[axis] = { x: -inward.x, y: -inward.y };
  }
  return components;
}

function chooseProjectedEdge(edges, coordinate, direction = "min") {
  return edges.reduce((best, edge) => {
    const better = direction === "max"
      ? edge.midpoint[coordinate] > best.midpoint[coordinate]
      : edge.midpoint[coordinate] < best.midpoint[coordinate];
    return better ? edge : best;
  });
}

function additionalBoxTickCommands(axisOptions, axis, value, labelEdge, edges, geometry, style, length) {
  return (edges || [])
    .filter((edge) => !sameAxis3DEdge(axis, edge, labelEdge))
    .flatMap((edge) => boxTickCommands(axisOptions, axis, value, edge, geometry, style, length))
    .filter(Boolean);
}

function sameAxis3DEdge(axis, first, second) {
  if (!first || !second) return false;
  if (axis === "x") return first.y === second.y && first.z === second.z;
  if (axis === "y") return first.x === second.x && first.z === second.z;
  return first.x === second.x && first.y === second.y;
}

function boxTickCommands(axisOptions, axis, value, edge, geometry, style, length) {
  if (!edge) return [];
  return axis3DEdgeTickCommands(axisOptions, axis, axis3DTickPoint(geometry, edge, axis, value), edge, style, length);
}

function axis3DAnnotationLayout(axisOptions, ranges, geometry) {
  const edges = axis3DTickLabelEdges(ranges, geometry);
  const center = projectedBoxCenter(ranges, geometry);
  return Object.fromEntries(Object.entries(edges).map(([axis, edge]) => {
    // PGFPlots combines the projected transverse directions, also for open
    // axes. A screen-perpendicular normal misplaces shared-corner labels.
    const normal = annotationNormal(edge, center, axis, true);
    const transverse = axis === "y" ? "x" : "y";
    // draw@axis@insurface uses xy/z, yx/z and zy/x for tick labels.
    // The physical tick protrusion follows that plane's transverse vector;
    // the node's near-ticklabel anchor still uses the combined outer normal.
    const tickNormal = edge.transverse[transverse] || normal;
    return [axis, { ...edge, normal, tickNormal, anchor: anchorForOutwardNormal(normal) }];
  }));
}

function annotationNormal(edge, center, axis, useProjectedAxisNormal = false) {
  if (useProjectedAxisNormal && edge.outerNormal) return edge.outerNormal;
  const tangent = normalizedVector(edge.from, edge.to);
  const outward = normalizedVector(center, edge.midpoint);
  if (!tangent) return outward || axisFallbackNormal(axis);
  let normal = { x: -tangent.y, y: tangent.x };
  if (outward && dot2(normal, outward) < 0) normal = { x: -normal.x, y: -normal.y };
  return normal;
}

function projectedBoxCenter(ranges, geometry) {
  const corners = [
    { x: ranges.xMin, y: ranges.yMin, z: ranges.zMin },
    { x: ranges.xMin, y: ranges.yMin, z: ranges.zMax },
    { x: ranges.xMin, y: ranges.yMax, z: ranges.zMin },
    { x: ranges.xMin, y: ranges.yMax, z: ranges.zMax },
    { x: ranges.xMax, y: ranges.yMin, z: ranges.zMin },
    { x: ranges.xMax, y: ranges.yMin, z: ranges.zMax },
    { x: ranges.xMax, y: ranges.yMax, z: ranges.zMin },
    { x: ranges.xMax, y: ranges.yMax, z: ranges.zMax }
  ].map((corner) => finitePoint(geometry.mapPoint3d(corner)));
  return corners.reduce((center, point) => ({ x: center.x + point.x / corners.length, y: center.y + point.y / corners.length }), { x: 0, y: 0 });
}

function normalizedVector(from, to) {
  const vector = { x: to.x - from.x, y: to.y - from.y };
  const length = Math.hypot(vector.x, vector.y);
  return Number.isFinite(length) && length > 1e-9 ? { x: vector.x / length, y: vector.y / length } : null;
}

function dot2(a, b) {
  return a.x * b.x + a.y * b.y;
}

function anchorForOutwardNormal(normal, diagonalThreshold = 0.35) {
  const absX = Math.abs(normal.x);
  const absY = Math.abs(normal.y);
  const dominant = Math.max(absX, absY, 1e-9);
  const horizontal = absX >= dominant * diagonalThreshold ? (normal.x >= 0 ? "west" : "east") : "";
  const vertical = absY >= dominant * diagonalThreshold ? (normal.y >= 0 ? "south" : "north") : "";
  return [vertical, horizontal].filter(Boolean).join(" ") || "center";
}

function cardinalAnchorForOutwardNormal(normal) {
  if (Math.abs(normal.x) >= Math.abs(normal.y)) return normal.x >= 0 ? "west" : "east";
  return normal.y >= 0 ? "south" : "north";
}

function axisAnnotationAnchor(axisOptions, axis, normal) {
  return shouldRenderOpposite3DTicks(axisOptions, axis)
    ? cardinalAnchorForOutwardNormal(normal)
    : anchorForOutwardNormal(normal);
}

function axisTickAnnotationAnchor(axisOptions, axis, normal) {
  return shouldRenderOpposite3DTicks(axisOptions, axis)
    ? cardinalAnchorForOutwardNormal(normal)
    : anchorForOutwardNormal(normal, 0.1);
}

function axisFallbackNormal(axis) {
  if (axis === "x") return { x: 0, y: -1 };
  if (axis === "y") return { x: 1, y: 0 };
  return { x: -1, y: 0 };
}

function axis3DTickProtrusion(axisOptions = {}, axis, tickLength) {
  const axisLine = String(
    axisOptions[`axis ${axis} line`] ??
    axisOptions[`axis ${axis} line*`] ??
    axisOptions["axis lines"] ??
    axisOptions.axis ??
    "box"
  ).trim().toLowerCase();
  const defaultAlignment = axisLine === "box" ? "inside" : "center";
  const alignment = String(
    axisOptions[`${axis}tick align`] ??
    axisOptions[`${axis} tick align`] ??
    axisOptions["tick align"] ??
    defaultAlignment
  ).trim().toLowerCase();
  const factor = alignment === "outside" ? 1 : alignment === "center" ? 0.5 : 0;
  return tickLength * factor;
}

function axis3DEdgeTickCommands(axisOptions, axis, base, edge, style, length) {
  const protrusion = axis3DTickProtrusion(axisOptions, axis, length);
  const line = String(axisOptions[`axis ${axis} line`] ?? axisOptions[`axis ${axis} line*`] ?? axisOptions["axis lines"] ?? "box");
  const position = String(axisOptions[`${axis}tick pos`] ?? axisOptions["tick pos"] ?? (line === "box" ? "both" : "left"));
  const directions = Object.entries(edge.transverse || {}).filter(([transverse]) => {
    const surface = axisOptions["tikzkit 3d surface"];
    if (surface && (surface === axis || surface === transverse)) return false;
    // tickpos is tested in each oriented surface, independently of the
    // edge chosen for labels (which can lie at the upper data limit).
    if (position === "left" || position === "bottom") return edge.sides[transverse] === "lower";
    if (position === "right" || position === "top") return edge.sides[transverse] === "upper";
    return true;
  }).map(([, direction]) => direction);
  if (!Object.keys(edge.transverse || {}).length) directions.push(edge.normal || axisFallbackNormal(axis));
  // A box edge belongs to two oriented surfaces. PGF draws a tick in each
  // transverse direction; a single screen normal loses one of those marks.
  return directions.map(outward => {
    const from = offsetAlongNormal(base, outward, protrusion);
    const to = offsetAlongNormal(base, outward, protrusion - length);
    return `\\draw[${style}] ${formatAxisPoint(from)} -- ${formatAxisPoint(to)};`;
  });
}

function axis3DTickLabelPlacement(pass, base, text) {
  const { options, axis, edge, style, protrusion, shift, font, rotation, innerSep, numeric } = pass;
  const at = offsetAlongNormal(offsetAlongNormal(base, edge.tickNormal || edge.normal, protrusion), edge.normal, shift);
  if (explicitAxis3DAnchor(style)) {
    const fallback = axisTickAnnotationAnchor(options, axis, edge.normal);
    return { anchor: axisTickLabelAnchor(style, fallback, axis), point: at, at };
  }
  return {
    anchor: "center", at,
    point: axis3DNearTickLabelCenter(at, edge, edge.normal, text, font, rotation, innerSep, numeric)
  };
}

function axis3DTickScaleLabelPlacement(axisOptions, edge, text) {
  const font = pgfplotsRoleFontCommand("tick", axisOptions, axis3DFontOption(axisOptions, "z", "tick"));
  // every z tick scale label uses zticklabel* cs:1.2,-0.3em and the
  // near-zticklabel border anchor, not a cardinal east/west anchor.
  const shift = parseDimension("-0.3em", {}, { font: parseTikzFontPatch(font) });
  const at = offsetAlongNormal(pointAlongProjectedEdge(edge, 1.2), edge.normal, shift);
  return { font, point: axis3DNearTickLabelCenter(at, edge, edge.normal, text, font, 0, "0pt") };
}

function explicitAxis3DAnchor(style = {}) {
  if (style.anchor === undefined || style.anchor === null) return "";
  return String(style.anchor).trim().replace(/^\{([\s\S]*)\}$/, "$1").trim();
}

function axis3DNearTickLabelCenter(at, edge, outward, text, font, rotation, innerSep, numeric = false) {
  const size = axis3DTextNodeSize(text, font, innerSep, numeric);
  const radians = -(Number(rotation) || 0) * Math.PI / 180;
  const inward = rotateVector(invertVector(outward), radians);
  const tangent = rotateVector(normalizedVector(edge.from, edge.to) || { x: 1, y: 0 }, radians);
  const outerSep = parseDimension("0.2pt", {});
  const anchor = {
    x: Math.abs(inward.x) > 0.17 ? Math.sign(inward.x) * (size.width / 2 + outerSep) : 0,
    y: Math.abs(inward.y) > 0.17 ? Math.sign(inward.y) * (size.height / 2 + outerSep) : 0
  };
  const determinant = inward.x * tangent.y - tangent.x * inward.y;
  if (Math.abs(dot2(inward, tangent)) >= 0.8 || Math.abs(determinant) < 1e-9) {
    // PGF uses the snapped border anchor when the linear system would be
    // ill-conditioned, rather than pushing the label far along the normal.
    const offset = rotateVector(anchor, -radians);
    return { x: at.x - offset.x, y: at.y - offset.y };
  }
  const normalDistance = (anchor.x * tangent.y - tangent.x * anchor.y) / determinant;
  return offsetAlongNormal(at, outward, Math.max(0, normalDistance));
}

function rotateVector(vector, radians) {
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    x: vector.x * cos - vector.y * sin,
    y: vector.x * sin + vector.y * cos
  };
}

function axisTickLabelShift(axisOptions = {}, axis) {
  const raw = axisOptions[`${axis}ticklabel shift`] ?? axisOptions[`${axis} ticklabel shift`] ?? axisOptions["ticklabel shift"];
  if (raw === undefined || raw === null || raw === true || String(raw).trim() === "") return 0;
  const text = String(raw).trim();
  const dimension = /[a-zA-Z\\]/.test(text) ? text : `${text}pt`;
  const parsed = parseDimension(dimension, {});
  return Number.isFinite(parsed) ? parsed : 0;
}

function finitePoint(point = {}) {
  return {
    x: Number.isFinite(point.x) ? point.x : 0,
    y: Number.isFinite(point.y) ? point.y : 0
  };
}

function dedupeAdjacentCommands(commands) {
  const seen = new Set();
  return commands.filter((command) => {
    if (seen.has(command)) return false;
    seen.add(command);
    return true;
  });
}

export function renderAxisLabels3D(axisOptions, ranges, geometry) {
  const commands = [];
  const plan = axis3DTickPlan(axisOptions, ranges, geometry);
  for (const axis of ["x", "y", "z"]) {
    const text = axisOptions[`${axis}label`];
    if (!text) continue;
    const placement = axis3DAxisLabelPlacement(axisOptions, axis, text, geometry, plan.layout[axis], axis3DMaximumTickLabelExtent(plan, axis));
    commands.push(axis3DAxisLabelCommand(text, placement));
  }
  if (axisOptions.title) {
    const title = axis3DTitlePlacement(axisOptions, axis3DProjectedBounds(ranges, geometry));
    commands.push(axis3DAxisLabelCommand(axisOptions.title, title));
  }
  return commands;
}

function axis3DTitlePlacement(options, bounds) {
  // The top of the projected box is not the midpoint of the 3D top face.
  // Use this same TeX node for painting and the parent axis's outer anchors.
  const frame = { origin: { x: bounds.minX, y: bounds.minY }, width: bounds.width, height: bounds.height };
  const title = axisTitlePlacement(options, frame, () => ({ x: (bounds.minX + bounds.maxX) / 2, y: bounds.maxY }));
  return {
    ...title,
    font: roleFontOption("title", options, title.style.font || options["axis title font"]),
    rotation: axis3DLabelRotationDegrees(title.style),
    innerSep: title.style["inner sep"]
  };
}

function axis3DAxisLabelCommand(text, placement) {
  return `\\node[${joinOptions([
    "axis label",
    "tikzkit native math, tikzkit tex node anchors, tikzkit layout bbox",
    `anchor=${placement.anchor}`,
    placement.rotation ? `rotate=${placement.rotation}` : "",
    placement.font ? `font=${placement.font}` : "",
    ...axis3DLabelVisualOptions(placement.style)
  ])}] at ${formatAxisPoint(placement.point)} {${text}};`;
}

function axis3DAxisLabelPlacement(axisOptions, axis, text, geometry, edge, tickExtent) {
  const style = axis3DLabelStyleOptions(axisOptions, axis);
  const font = roleFontOption("axisLabel", axisOptions, style.font ||
    axisOptions[`${axis} label font`] || axisOptions["axis label font"]);
  const rotation = axis3DLabelRotationDegrees(style, axis === "z" ? 90 : 0);
  const innerSep = style["inner sep"] ?? ".3333em";
  const explicitAnchor = explicitAxis3DAnchor(style);

  let at = axisDescriptionPoint(style.at, geometry) ||
    offsetAlongNormal(pointAlongProjectedEdge(edge, 0.5), edge.normal, tickExtent + axis3DLabelShift(axisOptions, axis));
  at = offsetPoint(at, axis3DStyleShift(style.xshift), axis3DStyleShift(style.yshift));
  const point = explicitAnchor
    ? at
    : axis3DNearTickLabelCenter(at, edge, edge.normal, text, font, rotation, innerSep);
  return {
    point,
    anchor: explicitAnchor || "center",
    font,
    rotation,
    innerSep,
    style
  };
}

function axis3DMaximumTickLabelExtent(plan, axis, bounds) {
  let extent = 0;
  let shift = 0;
  for (const pass of [...plan.ordinary, ...plan.extra]) {
    if (pass.axis !== axis || !pass.entries.length) continue;
    const { font, innerSep, rotation, numeric, edge: { normal } } = pass;
    for (const { placement, text } of pass.entries) {
      if (!placement) continue;
      const { point, anchor, at } = placement;
      const box = axis3DTextNodeBounds(point, text, font, anchor, rotation, innerSep, numeric);
      if (bounds) includeBounds(bounds, box);
      // pgfplotsticks uses a corner of the picture-aligned bounding box,
      // not a corner of the rotated rectangle. They differ on oblique axes.
      const corner = {
        x: normal.x > 0 ? box.maxX : box.minX,
        y: normal.y > 0 ? box.maxY : box.minY
      };
      extent = Math.max(extent, dot2({ x: corner.x - at.x, y: corner.y - at.y }, normal));
    }
    // maxtickdimen@finish runs at the end of each pass without resetting
    // either register between ordinary and extra ticks on the same axis.
    shift += pass.protrusion + pass.shift;
    extent += shift;
  }
  return extent;
}

function axis3DLabelStyleOptions(axisOptions = {}, axis) {
  const common = {};
  let specific = { rotate: axis === "z" ? 90 : 0 };
  const modernBoxStyle = pgfplotsCompatAtLeast(pgfplotsCompatLevel(axisOptions), "1.8");
  for (const [key, raw] of Object.entries(axisOptions)) {
    // PGF's post-1.8 nonstarred box key reinstalls "label near ticks".
    // Implicit boxes and starred keys leave every 3d description untouched.
    if (modernBoxStyle && ["axis lines", `axis ${axis} line`].includes(key) && String(raw).trim() === "box") {
      specific = { rotate: axis === "x" ? 0 : 90 };
    }
    if (!["label style", `${axis} label style`, `${axis}label style`].includes(key)) continue;
    for (const value of Array.isArray(raw) ? raw : [raw]) {
      if (value === undefined || value === null || value === true || value === false) continue;
      appendAxis3DLabelStyle(key === "label style" ? common : specific,
        parseOptions(String(value).trim().replace(/^\{([\s\S]*)\}$/, "$1")));
    }
  }
  // every axis label runs before the axis-specific style, even when its
  // declaration appeared later. TikZ rotations compose instead of replacing.
  return appendAxis3DLabelStyle(common, specific);
}

function appendAxis3DLabelStyle(target, patch) {
  const rotation = axis3DLabelRotationDegrees(target) + axis3DLabelRotationDegrees(patch);
  Object.assign(target, patch);
  target.rotate = rotation;
  return target;
}

function axis3DLabelRotationDegrees(style = {}, fallback = 0) {
  const value = String(style.rotate ?? fallback).trim().replace(/^\{([\s\S]*)\}$/, "$1").trim();
  const rotation = Number(value);
  return Number.isFinite(rotation) ? rotation : fallback;
}

function axis3DLabelShift(axisOptions = {}, axis) {
  const raw = axisOptions[`${axis}label shift`] ?? axisOptions[`${axis} label shift`] ?? axisOptions["label shift"];
  return axis3DStyleShift(raw);
}

function axis3DStyleShift(raw) {
  if (raw === undefined || raw === null || raw === true || raw === false || String(raw).trim() === "") return 0;
  const parsed = parseDimension(String(raw), {});
  return Number.isFinite(parsed) ? parsed : 0;
}

function axis3DLabelVisualOptions(style = {}) {
  const textColor = style.text || style.color;
  return [
    textColor ? `text=${textColor}` : "",
    style.align ? `align=${style.align}` : "",
    style["inner sep"] !== undefined ? `inner sep=${style["inner sep"]}` : "",
    style["text width"] !== undefined ? `text width=${style["text width"]}` : ""
  ].filter(Boolean);
}

export function renderAxis3DColorbar(axisOptions = {}, ranges, geometry) {
  if (!axisColorbarEnabled(axisOptions)) return [];
  const bounds = axis3DProjectedBounds(ranges, geometry);
  const parentBounds = axis3DParentBounds(axisOptions, ranges, geometry);
  return renderColorbarInBounds(axisOptions, { ...ranges, ...(axisOptions["pgfplots surveyed color range"] || {}) },
    bounds, parentBounds, { projected3D: geometry });
}

export function renderColorbarInBounds(axisOptions, colorRanges, bounds, parentBounds, { projected3D, outerEdge, planTicks } = {}) {
  if (!axisColorbarEnabled(axisOptions)) return [];
  const orientation = colorbarOrientation(axisOptions);
  const styleOptions = parseColorbarStyle(axisOptions["colorbar style"]);
  const tickFont = pgfplotsRoleFontCommand(
    "colorbarTick",
    axisOptions,
    fontFromStyle(styleOptions["tick label style"]) || styleOptions["tick label font"]
  );
  const { xMin, xMax, yMin, yMax, width, height } = colorbarBox(
    axisOptions, styleOptions, orientation, bounds, outerEdge ?? (key => parentBounds[key])
  );
  const commands = [];
  const gradientStops = colorbarGradientStops(colorRanges, axisOptions);
  const horizontal = orientation === "horizontal";
  const reverse = !projected3D && styleOptions[horizontal ? "x dir" : "y dir"] === "reverse";
  const gradientAngle = horizontal ? (reverse ? 90 : 270) : (reverse ? 180 : 0);
  commands.push(
    `\\draw[axis colorbar, draw=none, shading=axis, shading angle=${gradientAngle}, tikzkit axis stops={${gradientStops}}, line width=0pt] ${formatAxisPoint({ x: xMin, y: yMin })} -- ${formatAxisPoint({ x: xMax, y: yMin })} -- ${formatAxisPoint({ x: xMax, y: yMax })} -- ${formatAxisPoint({ x: xMin, y: yMax })} -- cycle;`
  );
  commands.push(
    `\\draw[axis colorbar frame, black, line width=0.4pt] ${formatAxisPoint({ x: xMin, y: yMin })} -- ${formatAxisPoint({ x: xMax, y: yMin })} -- ${formatAxisPoint({ x: xMax, y: yMax })} -- ${formatAxisPoint({ x: xMin, y: yMax })} -- cycle;`
  );
  const ticks = projected3D ? colorbarTickValues(
    orientation === "horizontal" ? styleOptions.xtick : styleOptions.ytick,
    colorRanges,
    orientation === "horizontal" ? width : height,
    styleOptions
  ) : planTicks?.(styleOptions, orientation, width, height);
  // PGFPlots creates a separate 2D axis for the colorbar. Reuse its tick
  // placement, number formatting and TeX boxes instead of approximating
  // outward ticks and measuring the title with the surface-label renderer.
  const barOptions = {
    "axis lines": "box", "scale only axis": true, enlargelimits: false,
    "pgfplots compat": axisOptions["pgfplots compat"] ?? axisOptions.compat,
    "axis tick label font": tickFont,
    "axis title font": pgfplotsRoleFontCommand("title", axisOptions,
      fontFromStyle(styleOptions["title style"]) || styleOptions["title font"]),
    "yticklabel pos": orientation === "left" ? "left" : "right",
    "scaled ticks": axisOptions["scaled ticks"],
    ...styleOptions,
    width: `${width}cm`, height: `${height}cm`, at: `{(${xMin},${yMin})}`,
    xtick: horizontal ? (ticks ? `{${ticks.join(",")}}` : styleOptions.xtick) : "\\empty",
    ytick: horizontal ? "\\empty" : (ticks ? `{${ticks.join(",")}}` : styleOptions.ytick)
  };
  const barRanges = horizontal
    ? { xMin: colorRanges.zMin, xMax: colorRanges.zMax, yMin: 0, yMax: 1 }
    : { xMin: 0, xMax: 1, yMin: colorRanges.zMin, yMax: colorRanges.zMax };
  const barGeometry = createAxisGeometry(barOptions, barRanges);
  const native = command => command.replace(/^\\node\[([^,]+),/,
    "\\node[$1, tikzkit native math, tikzkit tex node anchors,");
  commands.push(...renderAxisTicks(barOptions, [], barRanges, barGeometry).map(command => native(command
    .replace("axis tick scale label", "axis colorbar tick scale label")
    .replace("axis tick label", "axis colorbar tick label")
    .replace("axis tick,", "axis colorbar tick,"))));
  commands.push(...renderAxisLabels(barOptions, barRanges, barGeometry)
    .map(command => native(command.replace("axis label,", "axis colorbar title,"))));
  return commands;
}

function colorbarGradientStops(ranges, axisOptions) {
  const stopCount = 16;
  return Array.from({ length: stopCount + 1 }, (_unused, index) => {
    const offset = index / stopCount;
    const z = ranges.zMin + (ranges.zMax - ranges.zMin) * offset;
    return `${roundColorbarNumber(offset)}/${pgfplotsSurfaceColor(z, ranges, 0, axisOptions)}`;
  }).join("|");
}

function roundColorbarNumber(value) {
  return Number(Number(value).toFixed(6));
}

function scaledTickOptions(axisOptions = {}, axis = "") {
  const axisSpecific = axis ? axisOptions[`scaled ${axis} ticks`] : undefined;
  return {
    "scaled ticks": axisSpecific ?? axisOptions["scaled ticks"],
    scaledTicks: axisOptions.scaledTicks,
    scaleTicksBelowExponent: axisOptions["scale ticks below exponent"],
    scaleTicksAboveExponent: axisOptions["scale ticks above exponent"]
  };
}

function axis3DBoxCorners(ranges, geometry) {
  return {
    c000: geometry.mapPoint3d({ x: ranges.xMin, y: ranges.yMin, z: ranges.zMin }),
    c100: geometry.mapPoint3d({ x: ranges.xMax, y: ranges.yMin, z: ranges.zMin }),
    c010: geometry.mapPoint3d({ x: ranges.xMin, y: ranges.yMax, z: ranges.zMin }),
    c110: geometry.mapPoint3d({ x: ranges.xMax, y: ranges.yMax, z: ranges.zMin }),
    c001: geometry.mapPoint3d({ x: ranges.xMin, y: ranges.yMin, z: ranges.zMax }),
    c101: geometry.mapPoint3d({ x: ranges.xMax, y: ranges.yMin, z: ranges.zMax }),
    c011: geometry.mapPoint3d({ x: ranges.xMin, y: ranges.yMax, z: ranges.zMax }),
    c111: geometry.mapPoint3d({ x: ranges.xMax, y: ranges.yMax, z: ranges.zMax })
  };
}

function axis3DBoxMode(axisOptions = {}) {
  const raw = axisOptions["3d box"];
  if (raw === true) return "complete";
  const value = String(raw ?? "background").trim().toLowerCase();
  if (value === "" || value === "true" || value === "complete") return "complete";
  if (value === "complete*") return "complete*";
  return "background";
}

function axis3DForegroundFaces(axisOptions = {}, geometry = {}) {
  const view = pgfplotsViewDirection(axisOptions);
  return Object.fromEntries(["x", "y", "z"].map((axis) => {
    const direction = Number(geometry.axisDirections?.[axis]) < 0 ? -1 : 1;
    return [axis, view[axis] * direction < 0 ? 1 : 0];
  }));
}

function axis3DForegroundSides(axisOptions, ranges, geometry) {
  const faces = axis3DForegroundFaces(axisOptions, geometry);
  return {
    x: faces.x ? ranges.xMax : ranges.xMin,
    y: faces.y ? ranges.yMax : ranges.yMin,
    z: faces.z ? ranges.zMax : ranges.zMin
  };
}

function axis3DBoxEdges(ranges, geometry) {
  const corners = axis3DBoxCorners(ranges, geometry);
  const edge = (axis, fixed, from, to) => ({ axis, fixed, from: corners[`c${from}`], to: corners[`c${to}`] });
  return [
    edge("x", { y: 0, z: 0 }, "000", "100"),
    edge("x", { y: 0, z: 1 }, "001", "101"),
    edge("x", { y: 1, z: 0 }, "010", "110"),
    edge("x", { y: 1, z: 1 }, "011", "111"),
    edge("y", { x: 0, z: 0 }, "000", "010"),
    edge("y", { x: 0, z: 1 }, "001", "011"),
    edge("y", { x: 1, z: 0 }, "100", "110"),
    edge("y", { x: 1, z: 1 }, "101", "111"),
    edge("z", { x: 0, y: 0 }, "000", "001"),
    edge("z", { x: 0, y: 1 }, "010", "011"),
    edge("z", { x: 1, y: 0 }, "100", "101"),
    edge("z", { x: 1, y: 1 }, "110", "111")
  ];
}

function axis3DEdgeIsForeground(edge, foreground) {
  return Object.entries(edge.fixed).every(([axis, side]) => foreground[axis] === side);
}

function axisColorbarEnabled(axisOptions = {}) {
  if (axisOptions["colorbar right"] || axisOptions["colorbar left"] || axisOptions["colorbar horizontal"]) return true;
  if (axisOptions.colorbar === true) return true;
  if (axisOptions.colorbar === undefined || axisOptions.colorbar === null || axisOptions.colorbar === false) return false;
  const value = String(axisOptions.colorbar ?? "").trim().toLowerCase();
  return ["", "true", "right", "left", "horizontal"].includes(value);
}

function colorbarOrientation(axisOptions = {}) {
  if (axisOptions["colorbar horizontal"] || String(axisOptions.colorbar || "").trim().toLowerCase() === "horizontal") return "horizontal";
  if (axisOptions["colorbar left"] || String(axisOptions.colorbar || "").trim().toLowerCase() === "left") return "left";
  return "right";
}

function parseColorbarStyle(raw) {
  if (raw === undefined || raw === null || raw === true) return {};
  const text = String(raw).trim().replace(/^\{([\s\S]*)\}$/, "$1");
  return parseOptions(text);
}

function axis3DFontOption(axisOptions = {}, axis, role) {
  if (role === "tick") {
    return lastFontOption([
      axisOptions["axis tick label font"],
      fontFromStyle(axisOptions["tick label style"]),
      fontFromStyle(axisOptions["ticklabel style"]),
      fontFromStyle(axisOptions.ticklabelStyle),
      fontFromStyle(axisOptions[`${axis} tick label style`]),
      fontFromStyle(axisOptions[`${axis}ticklabel style`]),
      axisOptions[`${axis} tick label font`],
      axisOptions[`${axis}ticklabel font`]
    ]);
  }
  return lastFontOption([
    axisOptions["axis label font"],
    fontFromStyle(axisOptions["label style"]),
    fontFromStyle(axisOptions[`${axis} label style`]),
    fontFromStyle(axisOptions[`${axis}label style`]),
    axisOptions[`${axis} label font`]
  ]);
}

function fontFromStyle(raw) {
  if (raw === undefined || raw === null || raw === true || raw === false) return "";
  return String(parseOptions(String(raw).trim().replace(/^\{([\s\S]*)\}$/, "$1")).font || "").trim();
}

function lastFontOption(values) {
  return values.filter((value) => value !== undefined && value !== null && String(value).trim()).at(-1) || "";
}

function roleFontOption(role, axisOptions, explicit) {
  if (pgfplotsPictureFontScale(axisOptions) === 1 && !String(explicit || "").trim() && !hasPgfplotsFontProfile(axisOptions)) return "";
  return pgfplotsRoleFontCommand(role, axisOptions, explicit);
}

export function axis3DParentBounds(axisOptions = {}, ranges = {}, geometry = {}) {
  const projected = axis3DProjectedBounds(ranges, geometry);
  // PGF's parent description box encloses the painted frame and actual
  // node hboxes. Layout allocation gutters are not an additional text box.
  const halfStroke = parseDimension("0.2pt", {});
  const bounds = {
    minX: projected.minX - halfStroke,
    maxX: projected.maxX + halfStroke,
    minY: projected.minY - halfStroke,
    maxY: projected.maxY + halfStroke
  };
  const plan = axis3DTickPlan(axisOptions, ranges, geometry);
  const { layout, zTickFormat } = plan;

  if (zTickFormat?.scaled) {
    const text = `$${zTickFormat.scaleLabel}$`;
    const placement = axis3DTickScaleLabelPlacement(axisOptions, layout.z, text);
    includeBounds(bounds, axis3DTextNodeBounds(
      placement.point,
      text,
      placement.font,
      "center",
      0,
      "0pt"
    ));
  }

  for (const axis of ["x", "y", "z"]) {
    const extent = axis3DMaximumTickLabelExtent(plan, axis, bounds);
    const text = axisOptions[`${axis}label`];
    if (!text) continue;
    const placement = axis3DAxisLabelPlacement(axisOptions, axis, text, geometry, layout[axis], extent);
    includeBounds(bounds, axis3DTextNodeBounds(
      placement.point,
      text,
      placement.font,
      placement.anchor,
      placement.rotation,
      placement.innerSep
    ));
  }
  if (axisOptions.title) {
    const title = axis3DTitlePlacement(axisOptions, projected);
    includeBounds(bounds, axis3DTextNodeBounds(title.point, axisOptions.title, title.font,
      title.anchor, title.rotation, title.innerSep));
  }
  return {
    ...bounds,
    width: bounds.maxX - bounds.minX,
    height: bounds.maxY - bounds.minY
  };
}

function axis3DTickLabelRotationDegrees(style = {}) {
  const value = String(style.rotate ?? "").trim().replace(/^\{([\s\S]*)\}$/, "$1").trim();
  const rotation = Number(value);
  return Number.isFinite(rotation) ? rotation : 0;
}

function axis3DTextNodeBounds(at, text, fontCommand, anchor = "center", rotation = 0, innerSep = ".3333em", numeric = false) {
  const { center, size } = axis3DTextNodeGeometry(at, text, fontCommand, anchor, rotation, innerSep, numeric);
  const radians = (Number(rotation) || 0) * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const halfWidth = Math.abs(size.width * cos) / 2 + Math.abs(size.height * sin) / 2;
  const halfHeight = Math.abs(size.width * sin) / 2 + Math.abs(size.height * cos) / 2;
  return {
    minX: center.x - halfWidth,
    maxX: center.x + halfWidth,
    minY: center.y - halfHeight,
    maxY: center.y + halfHeight
  };
}

function axis3DTextNodeGeometry(at, text, fontCommand, anchor = "center", rotation = 0, innerSep = ".3333em", numeric = false) {
  const size = axis3DTextNodeSize(text, fontCommand, innerSep, numeric);
  const radians = (Number(rotation) || 0) * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const normalizedAnchor = String(anchor || "center").trim().toLowerCase().replace(/-/g, " ");
  const outerSep = parseDimension("0.2pt", {});
  const anchorVector = {
    x: normalizedAnchor.includes("east") ? size.width / 2 + outerSep : normalizedAnchor.includes("west") ? -size.width / 2 - outerSep : 0,
    y: normalizedAnchor.includes("north") ? size.height / 2 + outerSep : normalizedAnchor.includes("south") ? -size.height / 2 - outerSep : 0
  };
  const rotatedAnchor = {
    x: anchorVector.x * cos - anchorVector.y * sin,
    y: anchorVector.x * sin + anchorVector.y * cos
  };
  const center = { x: at.x - rotatedAnchor.x, y: at.y - rotatedAnchor.y };
  return { center, size };
}

function axis3DTextNodeSize(text, fontCommand, innerSep, numeric = false) {
  const patch = parseTikzFontPatch(fontCommand || "");
  const fontSizePt = Number(patch.sizePt) || 10;
  const scale = fontSizePt / 10;
  const math = parseMathText(String(text || "").trim());
  const number = numeric && /^[+\-\u2212\d.,\s]+$/.test(String(text));
  const native = math || number
    ? layoutNativeMath(math?.tex ?? String(text).replaceAll("\u2212", "-"), {
      fontSizePt, mathVersion: patch.mathVersion, preferNativeMath: true
    })
    : layoutNativeTextRun({ raw: text, text }, patch);
  // TikZ applies 'font' inside the text hbox, not to the surrounding shape.
  // Resolve the padding in the same outer font as the emitted node.
  const sep = parseDimension(String(innerSep ?? "0pt"), {});
  if (native) return {
    width: native.width * 2.54 / 72.27 + 2 * sep,
    height: (native.height + native.depth) * 2.54 / 72.27 + 2 * sep
  };
  const measured = math
    ? estimateFormulaBox(math.tex, {
        scale,
        minWidth: 0.08 * scale,
        widthPadding: 0.08 * scale,
        texTextMetrics: true,
        mathVersion: patch.mathVersion
      })
    : measurePlainTextTeXBoxPt(String(text || ""), { fontSizePt, fontFamily: patch.family });
  const contentWidth = math
    ? measured.width
    : Number.isFinite(measured?.width)
      ? measured.width / 28.45274
      : Math.max(0.08 * scale, [...String(text || "")].length * 0.13 * scale);
  const contentHeight = math
    ? formulaTotalHeight(measured)
    : measured
      ? (measured.height + measured.depth) / 28.45274
      : 0.18 * scale;
  return {
    width: Math.max(0.08 * scale, contentWidth) + 2 * sep,
    height: Math.max(0.18 * scale, contentHeight) + 2 * sep
  };
}

function includeBounds(target, addition) {
  target.minX = Math.min(target.minX, addition.minX);
  target.maxX = Math.max(target.maxX, addition.maxX);
  target.minY = Math.min(target.minY, addition.minY);
  target.maxY = Math.max(target.maxY, addition.maxY);
}

function colorbarTickValues(raw, ranges, height, styleOptions = {}) {
  const explicit = axisTickValues(raw, "z", []);
  if (explicit.length) return explicit;
  const count = colorbarAutoTickCount(styleOptions, height);
  const span = Math.abs(ranges.zMax - ranges.zMin);
  const endpointPadding = Number.isFinite(span) ? span * 0.005 : 0;
  return majorAxis3DTickValues(ranges.zMin - endpointPadding, ranges.zMax + endpointPadding, count)
    .filter((tick) => !autoColorbarTickOutsideRange(tick, ranges.zMin, ranges.zMax));
}

function colorbarAutoTickCount(styleOptions = {}, height) {
  // PGFPlots realizes a colorbar as a standalone vertical axis.  Its tick
  // planner uses the bar's physical axis height, the generic 35pt spacing,
  // and the generic try-min-ticks=4 default rather than the parent's 3D
  // try-min-ticks=3 setting.  This is why a 50-unit range can correctly use
  // only -20, 0, and 20 while a compact -2..2 colorbar still uses unit ticks.
  const rawSpacing = styleOptions["max space between ticks"];
  const spacingSource = rawSpacing === undefined || rawSpacing === null || rawSpacing === ""
    ? "35pt"
    : /^[-+]?\d*\.?\d+$/.test(String(rawSpacing).trim())
      ? `${String(rawSpacing).trim()}pt`
      : String(rawSpacing);
  const spacing = parseDimension(spacingSource, {});
  const requestedMinimum = Math.floor(Number(styleOptions["try min ticks"]));
  const minimum = Number.isFinite(requestedMinimum) && requestedMinimum >= 2 ? requestedMinimum : 4;
  if (!Number.isFinite(height) || height <= 0 || !Number.isFinite(spacing) || spacing <= 0) return minimum;
  // The implemented colorbar renderer deliberately caps this subset at five
  // labels.  It matches the native examples we support while avoiding a long
  // chain of overlapping fractional labels when a caller constructs an
  // unusually tall standalone bar.
  return Math.min(5, Math.max(minimum, Math.floor(height / spacing) + 1));
}

function autoColorbarTickOutsideRange(tick, min, max) {
  const value = Number(tick);
  const lower = Number(min);
  const upper = Number(max);
  if (!Number.isFinite(value) || !Number.isFinite(lower) || !Number.isFinite(upper)) return false;
  const span = Math.abs(upper - lower);
  // A sampled surface may miss an analytic extremum by a tiny amount (for
  // example an even sample count around zero). Native PGFPlots still keeps
  // the rounded colorbar endpoint in that case.
  const tolerance = Math.max(1e-12, span * 0.005, Math.abs(value) * 1e-12);
  return value < lower - tolerance || value > upper + tolerance;
}

function hasPgfplotsFontProfile(axisOptions = {}) {
  return ["normalsize", "small", "footnotesize", "tiny"].some((name) => axisOptions[name]);
}

function autoAxis3DTickOutsideRange(tick, min, max, physicalTolerance = 0) {
  const value = Number(tick);
  const lower = Number(min);
  const upper = Number(max);
  if (!Number.isFinite(value) || !Number.isFinite(lower) || !Number.isFinite(upper)) return false;
  const span = Math.abs(upper - lower);
  const tolerance = Math.max(physicalTolerance, 1e-12, span * 1e-9, Math.abs(value) * 1e-12);
  return value < lower - tolerance || value > upper + tolerance;
}

function roundAxis3DTick(value, min, max) {
  const magnitude = Math.max(Math.abs(Number(value)), Math.abs(Number(min)), Math.abs(Number(max)));
  const decimals = magnitude < 0.1 ? 12 : 3;
  const factor = 10 ** decimals;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

function scaledTickLabelPrecision(ticks = [], tickFormat = {}) {
  if (!tickFormat.scaled) return undefined;
  const scaledTicks = ticks
    .map((tick) => Number(tick) / tickFormat.factor)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const differences = [];
  for (let index = 1; index < scaledTicks.length; index += 1) {
    const difference = Math.abs(scaledTicks[index] - scaledTicks[index - 1]);
    if (difference > 1e-12) differences.push(difference);
  }
  if (!differences.length) return undefined;
  const step = Math.min(...differences);
  for (let decimals = 0; decimals <= 8; decimals += 1) {
    const factor = 10 ** decimals;
    if (Math.abs(Math.round(step * factor) / factor - step) < 1e-8) return decimals;
  }
  return 8;
}

function axis3DProjectedBounds(ranges, geometry) {
  const corners = Object.values(axis3DBoxCorners(ranges, geometry));
  return {
    minX: Math.min(...corners.map((point) => point.x)),
    maxX: Math.max(...corners.map((point) => point.x)),
    minY: Math.min(...corners.map((point) => point.y)),
    maxY: Math.max(...corners.map((point) => point.y)),
    width: Math.max(...corners.map((point) => point.x)) - Math.min(...corners.map((point) => point.x)),
    height: Math.max(...corners.map((point) => point.y)) - Math.min(...corners.map((point) => point.y))
  };
}

function offsetPoint(point, x, y) {
  return { x: point.x + x, y: point.y + y };
}

function pointAlongProjectedEdge(edge, position) {
  return {
    x: edge.from.x + (edge.to.x - edge.from.x) * position,
    y: edge.from.y + (edge.to.y - edge.from.y) * position
  };
}

function offsetAlongNormal(point, normal, distance) {
  return offsetPoint(point, normal.x * distance, normal.y * distance);
}

function invertVector(vector) {
  return { x: -vector.x, y: -vector.y };
}
