import {
  arcBarbArrowGeometryFromLineWidth,
  createArrowTip,
  legacyLatexArrowGeometryFromLineWidth,
  latexArrowGeometryFromLineWidth,
  latexSlimArrowGeometryFromLineWidth,
  lineWidthFromPt,
  scalePointedMetaArrow,
  stealthArrowHalfWidthFromLength,
  stealthArrowLengthFromLineWidth,
  stealthMetaArrowGeometryFromLineWidth,
  stealthArrowShortenFromLength,
  straightBarbArrowGeometryFromLineWidth,
  teeBarbArrowGeometryFromLineWidth
} from "../../tikz/metrics.js";
import { doublePenWidths } from "../../tikz/doubleStroke.js";
import { blurShadowFilterId } from "./defs.js";
import { escapeAttribute } from "./escape.js";
import { formatSvgNumber as format } from "./format.js";
import { renderUnitScale, scaleStyleForRenderUnit } from "./layout.js";
import { svgPathData } from "./pathData.js";
import { styleAttributes } from "./style.js";
import { includePathCommandBounds } from "../../scene/index.js";
import { curvedArrowPaint, curvedArrowTransformAttribute, shortenCubicCurve } from "./arrowBending.js";
import { prepareArrowTerminals, terminalCurveForTip } from "./arrowTerminals.js";
import { computerModernArrowGeometry } from "../../tikz/libraries/arrows.meta.js";
import {
  legacyCircleArrowMetrics,
  legacyCapArrowMetrics,
  legacyDelimiterArrowMetrics,
  legacyDiamondArrowMetrics,
  legacyHookArrowMetrics,
  legacyImpliesArrowMetrics,
  legacyPrimeArrowMetrics,
  legacySerifCmArrowMetrics,
  legacySideToArrowMetrics,
  legacySquareArrowMetrics,
  legacyTriangleArrowMetrics,
  legacyToArrowMetrics,
  resolveDeclaredArrowGeometry
} from "../../tikz/libraries/arrows.js";
import {
  spacedAngleArrowMetrics,
  spacedCapArrowMetrics,
  spacedDelimiterArrowMetrics,
  spacedHookArrowMetrics,
  spacedImpliesArrowMetrics,
  spacedLegacyArrowMetrics,
  spacedSerifCmArrowMetrics,
  spacedSideToArrowMetrics,
  spacedShapeArrowMetrics,
  spacedTriangleArrowMetrics
} from "../../tikz/libraries/arrows.spaced.js";

export function renderPathWithShadows(item, unit) {
  const shadows = Array.isArray(item.shadows) ? item.shadows : [];
  if (!shadows.length) return renderPathElement(item, unit);
  return `${shadows.map((shadow) => renderPathShadow(item, shadow, unit)).join("")}${renderPathElement(item, unit)}`;
}

export function renderPathShadow(item, shadow, unit) {
  const bounds = pathCommandBounds(item.commands || [], item.tightBezierBounds);
  if (!bounds) return "";
  const scale = Number(shadow?.scale) > 0 ? Number(shadow.scale) : 1;
  const centerX = ((bounds.minX + bounds.maxX) / 2) * unit;
  const centerY = -((bounds.minY + bounds.maxY) / 2) * unit;
  const xshift = (Number(shadow?.xshift) || 0) * unit;
  const yshift = -(Number(shadow?.yshift) || 0) * unit;
  const shadowStyle = {
    ...(item.style || {}),
    ...scaleStyleForRenderUnit(shadow?.style || {}, renderUnitScale(unit)),
    filter: shadow?.blur ? `url(#${blurShadowFilterId(shadow)})` : shadow?.style?.filter,
    markerStart: undefined,
    markerEnd: undefined
  };
  const shadowItem = { ...item, style: shadowStyle, shadows: undefined };
  const transform = `translate(${format(xshift)} ${format(yshift)}) translate(${format(centerX)} ${format(centerY)}) scale(${format(scale)}) translate(${format(-centerX)} ${format(-centerY)})`;
  return `<g class="tikz-path-shadow" transform="${transform}">${renderPathElement(shadowItem, unit)}</g>`;
}

export function renderPathElement(item, unit) {
  if (!item.style?.markerStart && !item.style?.markerEnd) {
    if (item.style?.doubleColor !== undefined) {
      if (usesCompactDashedDoubleStroke(item.style)) {
        return renderCompactDashedDoublePath(item.commands || [], item.style, unit);
      }
      return renderDoublePath(item.commands || [], item.style, unit);
    }
    const options = item.subtype === "bagua-line" ? { lineCap: "butt", lineJoin: "miter" } : undefined;
    return renderSinglePath(item.commands, item.style, unit, options);
  }
  return renderArrowedPath(item, unit);
}

function paintPathData(commands = [], unit) {
  // A move-only subpath paints nothing but can become getPointAtLength(0).
  // Retain it in the scene for PGF bounds and terminal selection.
  return svgPathData(commands.filter((command, i) => command.type !== "moveTo" ||
    (i + 1 < commands.length && commands[i + 1].type !== "moveTo")), unit);
}

function renderSinglePath(commands, style, unit, options) {
  const data = paintPathData(commands, unit);
  return data ? `<path d="${data}"${styleAttributes(style, options)} />` : "";
}

function pathCommandBounds(commands = [], tightBezierBounds = false) {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  includePathCommandBounds(commands, (x, y) => {
    bounds.minX = Math.min(bounds.minX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxX = Math.max(bounds.maxX, x);
    bounds.maxY = Math.max(bounds.maxY, y);
  }, { tightBezierBounds });
  return Number.isFinite(bounds.minX) ? bounds : null;
}

export function renderArrowedPath(item, unit) {
  const style = item.style || {};
  const { commands, placements } = layoutArrowedPath(item, unit);
  const pathStyle = { ...style, markerStart: undefined, markerEnd: undefined };
  if (!placements.length) return renderPathElement({ ...item, commands, style: pathStyle }, unit);
  const pieces = [pathStyle.doubleColor !== undefined && pathStyle.stroke !== "none"
    ? renderDoublePath(commands, pathStyle, unit, { omitWrapper: true })
    : renderSinglePath(commands, pathStyle, unit, { omitMarkers: true })];
  for (const placed of placements) {
    const angle = svgAngle(placed.outward);
    pieces.push(renderInlineArrowTip(placed.tip, placed.point, angle === -180 ? 180 : angle, unit, {
      placed, terminal: placed.curve, side: placed.side
    }));
  }
  return `<g class="tikz-arrowed-path${pathStyle.doubleColor !== undefined ? " tikz-double-path" : ""}">${pieces.join("")}</g>`;
}

export function layoutArrowedPath(item, unit) {
  const style = item.style || {};
  const scale = renderUnitScale(unit);
  const start = resolveInlineArrowTipSequence(style.markerStart, style, "start", scale);
  const end = resolveInlineArrowTipSequence(style.markerEnd, style, "end", scale);
  const startOffset = Number(style.shortenStart) || 0;
  const endOffset = Number(style.shortenEnd) || 0;
  const options = (tips, offset) => ({
    distance: (offset + resolvedArrowSequenceShortening(tips)) / unit,
    precise: tips.some(tip => tip.bending)
  });
  const path = prepareArrowTerminals(item.commands || [], options(start, startOffset), options(end, endOffset));
  const placements = [];
  const place = (tips, frame, side, offset) => {
    if (!frame) return;
    const { endpoint, outward, curve } = frame;
    for (const placed of placeResolvedInlineArrowTips(tips, endpoint, -outward.x, -outward.y, unit, offset)) {
      placements.push({ ...placed, outward, curve: terminalCurveForTip(curve, side, placed), side });
    }
  };
  place(start, path.start, "start", startOffset);
  place(end, path.end, "end", endOffset);
  return { commands: path.commands, placements };
}

export function resolveInlineArrowTipSequence(rawTip, style = {}, side = "end", renderScale = 1) {
  const rawTokens = declaredArrowSequenceTokens(rawTip);
  const ordered = side === "start" ? [...rawTokens].reverse() : rawTokens;
  let afterLineEnd = false;
  const resolved = [];
  for (const token of ordered) {
    if (token?.lineEnd === true) {
      afterLineEnd = true;
      continue;
    }
    if (!token?.tip) continue;
    // Explicit symbolic tips keep their written direction: a `>` on the
    // start of a path points inward. Named tips and the `<-` shorthand do not.
    const reverseSymbol = token.tip.symbolicDirection === (side === "start" ? ">" : "<");
    const rawTip = reverseSymbol ? { ...token.tip, reversed: !token.tip.reversed } : token.tip;
    resolved.push({
      ...resolveInlineArrowTip(rawTip, style, renderScale),
      lineEndBreakBefore: afterLineEnd
    });
  }
  if (!resolved.some((tip) => tip.bending)) return resolved;
  return resolved.map((tip) => tip.bending ? tip : { ...tip, bending: { mode: "flex", factor: 1 } });
}

function declaredArrowSequenceTokens(rawTip, inheritedSeparation = null, depth = 0) {
  if (!rawTip || depth > 12) return [];
  if (rawTip.kind === "sequence" && Array.isArray(rawTip.tips)) {
    return rawTip.tips.flatMap((tip) => declaredArrowSequenceTokens(tip, inheritedSeparation, depth + 1));
  }
  const declaration = rawTip.declaredArrow;
  if (declaration?.kind !== "sequence" || !Array.isArray(declaration.tokens)) {
    return [{
      tip: inheritedSeparation ? { ...rawTip, separation: inheritedSeparation } : rawTip
    }];
  }

  const tokens = [];
  for (const token of declaration.tokens) {
    if (token?.lineEnd === true) {
      tokens.push({ lineEnd: true });
      continue;
    }
    const separation = inheritedSeparation || token.separation || null;
    const component = createArrowTip(token.name, {
      ...(token.declaration ? { declaredArrow: token.declaration } : {}),
      ...(separation ? { separation } : {})
    });
    tokens.push(...declaredArrowSequenceTokens(component, separation, depth + 1));
  }
  return tokens;
}

export function resolvedArrowSequenceShortening(tips = []) {
  let shortening = 0;
  let afterLineEnd = false;
  for (const tip of tips) {
    if (!tip) continue;
    if (tip.lineEndBreakBefore === true) afterLineEnd = true;
    shortening = afterLineEnd
      ? shortening + tip.separation + tip.assemblyLength
      : (Number(tip.geometry?.terminalPlacement ?? tip.geometry?.shorten) || 0) + tip.separation;
  }
  return shortening;
}

export function placeResolvedInlineArrowTips(tips, endpoint, inwardUx, inwardUy, unit = 1, explicitShorten = 0) {
  const placements = new Array(tips.length);
  let outerAdvance = explicitShorten;
  for (let index = tips.length - 1; index >= 0; index -= 1) {
    const tip = tips[index];
    const offset = outerAdvance + tip.separation + (Number(tip.geometry.placement) || 0);
    placements[index] = {
      tip,
      curveDistance: outerAdvance + tip.separation,
      point: {
        x: endpoint.x + (Number(inwardUx) || 0) * offset / unit,
        y: endpoint.y + (Number(inwardUy) || 0) * offset / unit
      }
    };
    outerAdvance += tip.separation + tip.assemblyLength;
  }
  return placements;
}

export function renderDoublePath(commands, style = {}, unit, options = {}) {
  const { outerStyle, innerStyle } = doubleStrokeStyles(style);
  const data = paintPathData(commands, unit);
  if (!data) return "";
  const strokeOptions = { omitMarkers: true, lineCap: options.lineCap, lineJoin: options.lineJoin };
  const paths = [
    `<path class="tikz-double-outer" d="${data}"${styleAttributes(outerStyle, strokeOptions)} />`,
    innerStyle.lineWidth > 0 ? `<path class="tikz-double-inner" d="${data}"${styleAttributes(innerStyle, strokeOptions)} />` : ""
  ].join("");
  if (options.omitWrapper) return paths;
  return `<g class="tikz-double-path">${paths}</g>`;
}

export function renderCompactDashedDoublePath(commands, style = {}, unit) {
  const data = paintPathData(commands, unit);
  if (!data) return "";
  const compactStyle = {
    ...style,
    fill: "none",
    markerStart: undefined,
    markerEnd: undefined,
    doubleColor: undefined,
    doubleDistance: undefined
  };
  return `<path class="tikz-compact-dashed-double" d="${data}"${styleAttributes(compactStyle, {
    omitMarkers: true,
    lineCap: "butt",
    lineJoin: "miter"
  })} />`;
}

export function usesCompactDashedDoubleStroke(style = {}) {
  if (!Array.isArray(style.dashArray) || !style.dashArray.length) return false;
  const stroke = String(style.stroke || "").trim().toLowerCase();
  return stroke === "gray" || stroke === "grey" || stroke === "#808080" || stroke === "rgb(128 128 128)" || stroke === "rgb(50% 50% 50%)";
}

export function doubleStrokeStyles(style = {}) {
  const { outer, inner } = doublePenWidths(style);
  return {
    outerStyle: {
      ...style,
      fill: "none",
      markerStart: undefined,
      markerEnd: undefined,
      lineWidth: outer
    },
    innerStyle: {
      ...style,
      stroke: style.doubleColor || "white",
      fill: "none",
      shading: undefined,
      pattern: undefined,
      markerStart: undefined,
      markerEnd: undefined,
      lineWidth: inner
    }
  };
}

export function pathTerminalSegments(commands) {
  let current = null;
  let currentIndex = -1;
  let first = null;
  let last = null;
  commands.forEach((command, index) => {
    if (command.type === "moveTo") {
      current = { x: command.x, y: command.y };
      currentIndex = index;
      return;
    }
    if (!current) return;
    if (command.type === "lineTo") {
      const end = { x: command.x, y: command.y };
      const segment = terminalSegment(current, end, currentIndex, index, true);
      if (segment) {
        first ||= segment;
        last = segment;
      }
      current = end;
      currentIndex = index;
      return;
    }
    if (command.type === "quadTo") {
      const end = { x: command.x, y: command.y };
      const control = { x: command.x1, y: command.y1 };
      const segment = terminalSegment(current, end, currentIndex, index, true, control, control);
      if (segment) {
        first ||= segment;
        last = segment;
      }
      current = end;
      currentIndex = index;
      return;
    }
    if (command.type === "curveTo") {
      const end = { x: command.x, y: command.y };
      const segment = terminalSegment(current, end, currentIndex, index, true, { x: command.x1, y: command.y1 }, { x: command.x2, y: command.y2 });
      if (segment) {
        first ||= segment;
        last = segment;
      }
      current = end;
      currentIndex = index;
    }
  });
  return { first, last };
}

function terminalSegment(start, end, startIndex, commandIndex, shortenable, startControl = end, endControl = start) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (!length) return null;
  const tangentStart = Math.hypot(startControl.x - start.x, startControl.y - start.y)
    ? { x: startControl.x - start.x, y: startControl.y - start.y }
    : { x: dx, y: dy };
  const tangentEnd = Math.hypot(end.x - endControl.x, end.y - endControl.y)
    ? { x: end.x - endControl.x, y: end.y - endControl.y }
    : { x: dx, y: dy };
  const startLength = Math.hypot(tangentStart.x, tangentStart.y) || length;
  const endLength = Math.hypot(tangentEnd.x, tangentEnd.y) || length;
  return {
    start,
    end,
    startIndex,
    commandIndex,
    shortenable,
    startControl,
    endControl,
    ux: dx / length,
    uy: dy / length,
    startUx: tangentStart.x / startLength,
    startUy: tangentStart.y / startLength,
    endUx: tangentEnd.x / endLength,
    endUy: tangentEnd.y / endLength,
    startAngle: svgAngle(tangentStart),
    angle: svgAngle(tangentEnd)
  };
}

export function shortenPathTerminals(commands, terminal, startAmount, endAmount, precise = {}) {
  if (!startAmount && !endAmount) return commands;
  const adjusted = commands.map((command) => ({ ...command }));
  const trimCurve = (segment, distance, side) => {
    if (!segment) return Boolean(precise[side] && distance);
    if (!precise[side] || !distance || adjusted[segment.commandIndex].type !== "curveTo") return false;
    const [start, c1, c2, end] = shortenCubicCurve(
      [segment.start, segment.startControl, segment.endControl, segment.end], distance, side);
    Object.assign(adjusted[segment.startIndex], start);
    Object.assign(adjusted[segment.commandIndex], end, { x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y });
    return true;
  };
  if (startAmount && terminal.first) {
    const command = adjusted[terminal.first.startIndex];
    if (!trimCurve(terminal.first, startAmount, "start") && command && Number.isFinite(command.x) && Number.isFinite(command.y)) {
      command.x += (terminal.first.startUx ?? terminal.first.ux) * startAmount;
      command.y += (terminal.first.startUy ?? terminal.first.uy) * startAmount;
    }
  }
  if (endAmount && terminal.last) {
    const command = adjusted[terminal.last.commandIndex];
    const segment = startAmount && precise.start ? pathTerminalSegments(adjusted).last : terminal.last;
    if (!trimCurve(segment, endAmount, "end") && command && Number.isFinite(command.x) && Number.isFinite(command.y)) {
      command.x -= (terminal.last.endUx ?? terminal.last.ux) * endAmount;
      command.y -= (terminal.last.endUy ?? terminal.last.uy) * endAmount;
    }
  }
  return adjusted;
}

export function svgAngle(vector) {
  return (Math.atan2(-vector.y, vector.x) * 180) / Math.PI;
}

export function resolveInlineArrowTip(tip, style = {}, renderScale = 1) {
  const source = typeof tip === "string" ? {} : tip || {};
  const raw = scalePointedMetaArrow(typeof tip === "string" ? createArrowTip(tip === "arrow" ? "to" : tip)
    : createArrowTip(tip?.kind, source), renderScale);
  const baseStroke = style.stroke && style.stroke !== "none" ? style.stroke : style.arrowStroke || "black";
  const explicitStroke = source.stroke && source.stroke !== "context-stroke";
  const fill = raw.fill && raw.fill !== "context-stroke" ? raw.fill : baseStroke;
  const declaredArrow = raw.declaredArrow
    ? resolveDeclaredArrowGeometry(raw.declaredArrow, Math.max(0.01, style.lineWidth ?? 1))
    : null;
  const geometry = declaredArrow
    ? declaredInlineGeometry(declaredArrow, style)
    : inlineArrowGeometry(raw, style, {
        customLength: usesCustomArrowDimension(source, raw, "length"),
        customWidth: usesCustomArrowDimension(source, raw, "width"),
        customLineWidth: source.customLineWidth === true
          || (Object.hasOwn(source, "lineWidth") && !source.lineWidthSpec)
      });
  geometry.bounds ||= {
    minX: -Math.max(Number(raw.length) || 0, Number(geometry.shorten) || 0),
    maxX: 0,
    minY: -(Number(raw.width) || 0) / 2,
    maxY: (Number(raw.width) || 0) / 2
  };
  const spacedLegacyTo = isLegacySpacedToTip(raw.kind);
  const legacyImplies = isLegacyImpliesTip(raw.kind);
  const spacedLegacyStealthPrime = isLegacySpacedStealthPrimeTip(raw.kind);
  const legacySideTo = isLegacySideToTip(raw.kind);
  const openTip = [
    "to",
    "to-reversed",
    "hook",
    "two-heads",
    "open-circle",
    "open-triangle",
    "straight-barb",
    "arc-barb",
    "tee-barb",
    "rays"
  ].includes(raw.kind)
    || spacedLegacyTo
    || legacyImplies
    || isLegacyDelimiterTip(raw.kind)
    || isLegacyOpenTriangleTip(raw.kind)
    || isLegacyOpenDiamondTip(raw.kind)
    || isLegacyOpenSquareTip(raw.kind)
    || isLegacyOpenCircleTip(raw.kind)
    || isLegacyHookTip(raw.kind)
    || legacySideTo
    || isLegacyOpenCapTip(raw.kind);
  const legacyBarTip = isLegacyBarTip(raw.kind);
  const barTip = raw.kind === "bar" || legacyBarTip;
  const filledCircleTip = raw.kind === "circle";
  const legacyPrime = isLegacyPrimeTip(raw.kind);
  const legacyStealthPrime = isLegacyStealthPrimeTip(raw.kind);
  const metaStealthTip = raw.kind === "stealth" && raw.meta;
  const legacyFilledTriangleTip = isLegacyFilledTriangleTip(raw.kind);
  const legacyFilledDiamondTip = isLegacyFilledDiamondTip(raw.kind);
  const legacyFilledSquareTip = isLegacyFilledSquareTip(raw.kind);
  const legacyFilledCircleTip = isLegacyFilledCircleTip(raw.kind);
  const legacyFilledShapeTip = legacyFilledTriangleTip || legacyFilledDiamondTip || legacyFilledSquareTip || legacyFilledCircleTip;
  const filledStrokedTip = metaStealthTip || legacyStealthPrime || spacedLegacyStealthPrime || legacyFilledShapeTip || raw.kind === "dimline" || raw.kind === "dimline reverse";
  const declaredPaint = declaredArrow?.paint;
  const separation = lineWidthDependentArrowDimension(raw.separation, style);
  return {
    kind: raw.kind,
    geometry,
    bending: raw.bending,
    separation,
    assemblyLength: Number(geometry.assemblyLength) || Number(raw.length) || Math.max(0, (geometry.bounds?.maxX || 0) - (geometry.bounds?.minX || 0)),
    // PGF's default Latex tip is filled and stroked with its normal mitered
    // outline. Round joins are only used when the TikZ arrow option asks for
    // them; applying them globally makes small scaled tips visibly bulbous.
    lineCap: geometry.lineCap || (legacyBarTip ? "square" : /^legacy-(?:spaced-)?round-cap$/u.test(raw.kind) ? "round" : isLegacyCapTip(raw.kind) || isLegacyTriangleTip(raw.kind) || isLegacyDiamondTip(raw.kind) || isLegacySquareTip(raw.kind) || isLegacyCircleTip(raw.kind) || isSquareBracketTip(raw.kind) || legacyPrime || spacedLegacyStealthPrime || (raw.kind === "latex" && !raw.legacy) || metaStealthTip ? "butt" : "round"),
    lineJoin: geometry.lineJoin || (isLegacyCapTip(raw.kind) || isLegacyTriangleTip(raw.kind) || isLegacyCircleTip(raw.kind) || isLegacyDelimiterTip(raw.kind) || isLegacyHookTip(raw.kind) || (raw.kind === "latex" && !raw.legacy) || metaStealthTip ? "miter" : "round"),
    miterLimit: style.miterLimit ?? 10,
    // Tips are separate SVG paths, so PGF paint state must travel with them.
    strokeOpacity: style.strokeOpacity ?? style.opacity,
    fillOpacity: style.fillOpacity ?? style.opacity,
    stroke:
      declaredPaint === "stroke" || declaredPaint === "fillstroke"
        ? baseStroke
        : openTip || barTip || filledCircleTip || filledStrokedTip || (raw.kind === "latex" && !raw.legacy) || explicitStroke
        ? raw.stroke === "context-stroke"
          ? baseStroke
          : raw.stroke || baseStroke
        : "none",
    fill: declaredPaint === "stroke"
      ? "none"
      : declaredPaint === "fill" || declaredPaint === "fillstroke"
        ? baseStroke
        : openTip || barTip || raw.open
          ? "none"
          : fill,
    strokeWidth: declaredPaint === "stroke" || declaredPaint === "fillstroke"
      ? style.lineWidth ?? 1
      : barTip
      ? legacyBarTip
        ? style.lineWidth ?? raw.lineWidth ?? 1
        : raw.lineWidth || style.lineWidth || 1
      : openTip
      ? Number.isFinite(Number(geometry.lineWidth))
        ? geometry.lineWidth
        : spacedLegacyTo || legacyImplies || legacySideTo ? geometry.lineWidth : style.lineWidth ?? 1
      : filledCircleTip
        ? style.lineWidth ?? 1
      : filledStrokedTip
        ? legacyFilledShapeTip
          ? style.lineWidth ?? 1
          : metaStealthTip
          ? geometry.lineWidth
          : legacyStealthPrime || spacedLegacyStealthPrime
          ? style.lineWidth ?? 1
          : Math.max(0.2, (style.lineWidth ?? 1) * 0.5)
        : raw.kind === "latex" && !raw.legacy
          ? geometry.lineWidth
        : explicitStroke
          ? Math.max(0.8, (style.lineWidth ?? 1) * 0.45)
          : 0
  };
}

function declaredInlineGeometry(arrow, style) {
  // pgfcorearrows places the local tip end on the path endpoint. Only the
  // shaft stops at the line end; the back end sets spacing between tips.
  const placement = arrow.usesLegacyExtents ? arrow.tipEnd : 0;
  const shorten = arrow.usesLegacyExtents ? placement - arrow.lineEnd : 0;
  return {
    path: arrow.path,
    lineCap: arrow.lineCap || style.lineCap || "butt",
    lineJoin: arrow.lineJoin || style.lineJoin || "miter",
    placement,
    shorten,
    terminalPlacement: shorten,
    assemblyLength: arrow.usesLegacyExtents
      ? placement - arrow.backEnd
      : Math.max(0, arrow.bounds.maxX - arrow.bounds.minX),
    bounds: arrow.bounds,
    includeBounds: arrow.hasExplicitHull === true || !arrow.usesLegacyExtents,
    hasExplicitHull: arrow.hasExplicitHull === true,
    strokeBoundsIncluded: arrow.strokeBoundsIncluded === true
  };
}

function lineWidthDependentArrowDimension(spec, style = {}, defaultPen = 0) {
  if (!spec || !Number.isFinite(Number(spec.dimension))) return 0;
  const lineWidth = Math.max(0, Number(style.lineWidth ?? defaultPen) || 0);
  const innerLineWidth = Number.isFinite(style.doubleDistance) ? Math.max(0, Number(style.doubleDistance)) : lineWidthFromPt(0.6);
  const fullLineWidth = style.doubleColor !== undefined ? 2 * lineWidth + innerLineWidth : lineWidth;
  const outerFactor = Number.isFinite(Number(spec.outerFactor)) ? Number(spec.outerFactor) : 0;
  const effectiveLineWidth = style.doubleColor !== undefined
    ? fullLineWidth - outerFactor * (fullLineWidth + innerLineWidth) / 2
    : lineWidth;
  return Number(spec.dimension) + (Number(spec.lineWidthFactor) || 0) * effectiveLineWidth;
}

function metaTipDimensionPt(tip, key, custom, style) {
  const spec = tip[key + "Spec"];
  // A constant explicit dimension may already be canvas-scaled in the IR.
  // An inferred/pen-dependent one must wait for the actual lead stroke.
  if (spec && (!custom || spec.lineWidthFactor)) return lineWidthDependentArrowDimension(spec, style, 1) / lineWidthFromPt(1);
  return custom ? tip[key] / lineWidthFromPt(1) : undefined;
}

function pointedMetaHull(native, placement) {
  // PGF surveys the logical apex and both back corners, including the pen.
  // Our local painting origin is the inset vertex of the stroked apex.
  const back = placement - native.assemblyLength, r = native.width / 2;
  return {
    bounds: { minX: back, maxX: placement, minY: -r, maxY: r },
    hullPoints: [{ x: placement, y: 0 }, { x: back, y: -r }, { x: back, y: r }],
    strokeBoundsIncluded: true
  };
}

export function usesCustomArrowDimension(source = {}, raw = {}, key) {
  if (source[`custom${key[0].toUpperCase()}${key.slice(1)}`] || source[`${key}Explicit`]) return true;
  // Default arrows.meta tips keep a scaled preview dimension in the IR for
  // callers that inspect it. PGF still calculates the painted dimensions from
  // the current stroke width, so that preview must not become `length=...`.
  if (source.meta && !source[`custom${key[0].toUpperCase()}${key.slice(1)}`]) return false;
  if (!Number.isFinite(source[key])) return false;
  const defaultTip = createArrowTip(raw.kind || source.kind || "to");
  return Math.abs(source[key] - defaultTip[key]) > 1e-6;
}

export function inlineArrowGeometry(tip, style = {}, flags = {}) {
  const lineWidth = Math.max(0.01, style.lineWidth ?? 1);
  const lineWidthPt = lineWidth / lineWidthFromPt(1);
  if ((tip.kind === "to" && tip.legacy) || tip.kind === "to-reversed") {
    const metrics = legacyToArrowMetrics(tip.kind, lineWidth);
    if (tip.reversed) Object.assign(metrics, {
      reflect: true, backEnd: -metrics.tipEnd, tipEnd: -metrics.backEnd,
      placement: -metrics.backEnd, terminalPlacement: -metrics.backEnd
    });
    return { ...spacedLegacyArrowInlineGeometry(metrics), includeBounds: false };
  }
  if (tip.kind === "to") {
    const inner = style.doubleColor !== undefined ? Number(style.doubleDistance) || lineWidthFromPt(.6) : 0;
    const constant = value => ({ dimension: value, lineWidthFactor: 0, outerFactor: 0 });
    const native = computerModernArrowGeometry(inner ? 2 * lineWidth + inner : lineWidth, {
      ...tip, innerLineWidth: inner,
      lengthSpec: tip.lengthSpec || (flags.customLength ? constant(tip.length) : undefined),
      widthSpec: tip.widthSpec || (flags.customWidth ? constant(tip.width) : undefined),
      lineWidthSpec: tip.lineWidthSpec || (flags.customLineWidth ? constant(tip.lineWidth) : undefined)
    });
    const p = native.points.map(point => `${format(point.x)} ${format(-point.y)}`);
    const tail = native.axialPoint ? `L ${format(native.axialPoint.x)} ${format(-native.axialPoint.y)}`
      : `C ${p[4]} ${p[5]} ${p[6]}`;
    const path = `M ${p[0]} C ${p[1]} ${p[2]} ${p[3]} ${tail}`;
    if (!tip.slant) return { ...native, path };
    // PGF shears the cached arrow object, including its pen. Retain transformed
    // geometry for bounds/bending, but use an SVG matrix for rigid paint.
    const unslant = point => `${format(point.x - tip.slant * point.y)} ${format(-point.y)}`;
    const paint = native.points.map(unslant);
    const paintTail = native.axialPoint ? `L ${unslant(native.axialPoint)}`
      : `C ${paint[4]} ${paint[5]} ${paint[6]}`;
    return { ...native, path, paintSlant: -tip.slant,
      paintPath: `M ${paint[0]} C ${paint[1]} ${paint[2]} ${paint[3]} ${paintTail}` };
  }
  const arrowMetaScale = (key) => {
    if (!tip.meta) return 1;
    const scale = Number(tip[key]);
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
  };
  const lengthScale = arrowMetaScale("scale") * arrowMetaScale("lengthScale");
  const widthScale = arrowMetaScale("scale") * arrowMetaScale("widthScale");
  const delimiter = legacyDelimiterArrowMetrics(tip.kind, lineWidth);
  if (delimiter) return legacyDelimiterInlineGeometry(delimiter);
  const spacedDelimiter = spacedDelimiterArrowMetrics(tip.kind, lineWidth);
  if (spacedDelimiter) return legacyDelimiterInlineGeometry(spacedDelimiter);
  const spacedAngle = spacedAngleArrowMetrics(tip.kind, lineWidth);
  if (spacedAngle) return legacyDelimiterInlineGeometry(spacedAngle);
  const legacyTriangle = legacyTriangleArrowMetrics(tip.kind, lineWidth);
  if (legacyTriangle) return legacyTriangleInlineGeometry(legacyTriangle);
  const spacedTriangle = spacedTriangleArrowMetrics(tip.kind, lineWidth);
  if (spacedTriangle) return legacyTriangleInlineGeometry(spacedTriangle);
  const legacyDiamond = legacyDiamondArrowMetrics(tip.kind, lineWidth);
  if (legacyDiamond) return legacyDiamondInlineGeometry(legacyDiamond);
  const spacedShape = spacedShapeArrowMetrics(tip.kind, lineWidth);
  if (spacedShape?.shape === "diamond") return legacyDiamondInlineGeometry(spacedShape);
  const legacySquare = legacySquareArrowMetrics(tip.kind, lineWidth);
  if (legacySquare) return legacySquareInlineGeometry(legacySquare);
  if (spacedShape?.shape === "square") return legacySquareInlineGeometry(spacedShape);
  const legacyCircle = legacyCircleArrowMetrics(tip.kind, lineWidth);
  if (legacyCircle) return legacyCircleInlineGeometry(legacyCircle);
  if (spacedShape?.shape === "circle") return legacyCircleInlineGeometry(spacedShape);
  const legacyHook = legacyHookArrowMetrics(tip.kind, lineWidth);
  if (legacyHook) return legacyHookInlineGeometry(legacyHook);
  const spacedHook = spacedHookArrowMetrics(tip.kind, lineWidth);
  if (spacedHook) return legacyHookInlineGeometry(spacedHook);
  const legacySideTo = legacySideToArrowMetrics(tip.kind, lineWidth);
  if (legacySideTo) return legacySideToInlineGeometry(legacySideTo);
  const spacedSideTo = spacedSideToArrowMetrics(tip.kind, lineWidth);
  if (spacedSideTo) return legacySideToInlineGeometry(spacedSideTo);
  const serifCm = legacySerifCmArrowMetrics(tip.kind, lineWidth)
    || spacedSerifCmArrowMetrics(tip.kind, lineWidth);
  if (serifCm) return legacySerifCmInlineGeometry(serifCm);
  const legacyCap = legacyCapArrowMetrics(tip.kind, lineWidth) || spacedCapArrowMetrics(tip.kind, lineWidth);
  if (legacyCap) return legacyCapInlineGeometry(legacyCap);
  const legacyPrime = legacyPrimeArrowMetrics(tip.kind, lineWidth);
  if (legacyPrime) return legacyPrimeArrowInlineGeometry(legacyPrime);
  const spacedLegacy = spacedLegacyArrowMetrics(tip.kind, lineWidth);
  if (spacedLegacy) return spacedLegacyArrowInlineGeometry(spacedLegacy);
  const legacyImplies = legacyImpliesArrowMetrics(
    tip.kind,
    lineWidth,
    style.doubleDistance,
    style.doubleColor !== undefined
  ) || spacedImpliesArrowMetrics(
    tip.kind,
    lineWidth,
    style.doubleDistance,
    style.doubleColor !== undefined
  );
  if (legacyImplies) return legacyImpliesArrowInlineGeometry(legacyImplies);
  if (tip.kind === "stealth") {
    if (tip.meta) {
      const native = stealthMetaArrowGeometryFromLineWidth(lineWidth, {
        lengthScale,
        widthScale,
        harpoon: tip.harpoon,
        reversed: tip.reversed,
        swap: tip.swap,
        lengthPt: metaTipDimensionPt(tip, "length", flags.customLength, style),
        widthPt: metaTipDimensionPt(tip, "width", flags.customWidth, style),
        insetPt: metaTipDimensionPt(tip, "inset", tip.customInset, style)
      });
      const horizontal = native.reversed ? 1 : -1;
      const vertical = native.swap ? -1 : 1;
      return {
        path: [
          "M 0 0",
          `L ${format(horizontal * native.length)} ${format(-vertical * native.halfWidth)}`,
          `L ${format(horizontal * native.insetDistance)} 0`,
          ...(native.harpoon ? [] : [`L ${format(horizontal * native.length)} ${format(vertical * native.halfWidth)}`]),
          "Z"
        ].join(" "),
        shorten: native.shorten,
        assemblyLength: native.assemblyLength,
        terminalPlacement: native.terminalPlacement,
        placement: native.placement,
        lineWidth: native.lineWidth,
        ...(!native.harpoon && !native.reversed && !tip.roundJoin ? pointedMetaHull(native, native.placement) : { bounds: {
          minX: native.reversed ? 0 : -native.length,
          maxX: native.reversed ? native.length : 0,
          minY: -native.halfWidth,
          maxY: native.halfWidth
        } })
      };
    }
    const baseLength = flags.customLength ? tip.length : stealthArrowLengthFromLineWidth(lineWidth);
    const baseHalfWidth = flags.customWidth ? tip.width / 2 : stealthArrowHalfWidthFromLength(baseLength);
    const length = baseLength * lengthScale;
    const halfWidth = baseHalfWidth * widthScale;
    const inset = stealthArrowShortenFromLength(length);
    return {
      path: `M 0 0 L ${format(-length)} ${format(-halfWidth)} L ${format(-inset)} 0 L ${format(-length)} ${format(halfWidth)} Z`,
      shorten: inset,
      assemblyLength: length,
      bounds: {
        minX: -length,
        maxX: 0,
        minY: -halfWidth,
        maxY: halfWidth
      }
    };
  }
  if (tip.kind === "latexslim") {
    const slim = latexSlimArrowGeometryFromLineWidth(lineWidth);
    const unit = slim.unit;
    return {
      path: [
        "M 0 0",
        `C ${format(-2.5 * unit)} ${format(-0.5 * unit)} ${format(-7 * unit)} ${format(-1.5 * unit)} ${format(-10 * unit)} ${format(-3.75 * unit)}`,
        `C ${format(-7.5 * unit)} ${format(-unit)} ${format(-7.5 * unit)} ${format(unit)} ${format(-10 * unit)} ${format(3.75 * unit)}`,
        `C ${format(-7 * unit)} ${format(1.5 * unit)} ${format(-2.5 * unit)} ${format(0.5 * unit)} 0 0 Z`
      ].join(" "),
      shorten: slim.shorten,
      bounds: {
        minX: -slim.back,
        maxX: 0,
        minY: -slim.halfWidth,
        maxY: slim.halfWidth
      }
    };
  }
  if (tip.kind === "latex") {
    if (tip.legacy) {
      const classic = legacyLatexArrowGeometryFromLineWidth(lineWidth);
      const unit = classic.unit;
      return {
        path: [
          "M 0 0",
          `C ${format(-2.6667 * unit)} ${format(-0.5 * unit)} ${format(-7 * unit)} ${format(-2 * unit)} ${format(-10 * unit)} ${format(-3.75 * unit)}`,
          `L ${format(-10 * unit)} ${format(3.75 * unit)}`,
          `C ${format(-7 * unit)} ${format(2 * unit)} ${format(-2.6667 * unit)} ${format(0.5 * unit)} 0 0 Z`
        ].join(" "),
        shorten: classic.shorten,
        includeBounds: false,
        bounds: {
          minX: -classic.back,
          maxX: 0,
          minY: -classic.halfWidth,
          maxY: classic.halfWidth
        }
      };
    }
    const native = latexArrowGeometryFromLineWidth(lineWidth, {
      lengthScale,
      widthScale,
      lengthPt: metaTipDimensionPt(tip, "length", flags.customLength, style),
      widthPt: metaTipDimensionPt(tip, "width", flags.customWidth, style)
    });
    const length = native.length;
    const halfWidth = native.halfWidth;
    return {
      path: [
        `M 0 0`,
        // PGF's Latex tip leaves the point almost tangentially, then rounds
        // out towards its base. Keeping this control-point order is visible
        // on small scaled tips such as Latex[scale=0.5].
        `C ${format(-length * (1 - 0.877192))} ${format(-halfWidth * 0.077922)} ${format(-length * (1 - 0.337381))} ${format(-halfWidth * 0.519480)} ${format(-length)} ${format(-halfWidth)}`,
        `L ${format(-length)} ${format(halfWidth)}`,
        `C ${format(-length * (1 - 0.337381))} ${format(halfWidth * 0.519480)} ${format(-length * (1 - 0.877192))} ${format(halfWidth * 0.077922)} 0 0 Z`
      ].join(" "),
      shorten: native.shorten,
      assemblyLength: native.assemblyLength,
      placement: native.tipPlacement,
      terminalPlacement: native.terminalPlacement,
      lineWidth: native.lineWidth,
      ...(!tip.harpoon && !tip.reversed && !tip.roundJoin && pointedMetaHull(native, native.tipPlacement))
    };
  }
  if (tip.kind === "two-heads") {
    const length = tip.length;
    const halfWidth = tip.width / 2;
    return {
      path: `M 0 0 L ${format(-length * 0.56)} ${format(-halfWidth)} M 0 0 L ${format(-length * 0.56)} ${format(halfWidth)} M ${format(
        -length * 0.44
      )} 0 L ${format(-length)} ${format(-halfWidth)} M ${format(-length * 0.44)} 0 L ${format(-length)} ${format(halfWidth)}`,
      shorten: lineWidth
    };
  }
  if (tip.kind === "hook") {
    const length = tip.length;
    const halfWidth = tip.width / 2;
    const curl = length * 0.34;
    return {
      path: `M 0 ${format(halfWidth)} C ${format(curl * 0.55)} ${format(halfWidth)} ${format(curl)} ${format(halfWidth * 0.52)} ${format(
        curl
      )} ${format(halfWidth * 0.25)} C ${format(curl)} ${format(halfWidth * 0.05)} ${format(curl * 0.45)} 0 0 0`,
      shorten: 0
    };
  }
  if (tip.kind === "open-circle") {
    const radius = tip.width / 2;
    return {
      path: `M ${format(-radius)} 0 A ${format(radius)} ${format(radius)} 0 1 0 ${format(radius)} 0 A ${format(radius)} ${format(radius)} 0 1 0 ${format(
        -radius
      )} 0`,
      shorten: radius
    };
  }
  if (tip.kind === "circle") {
    // pgflibraryarrows.code.tex defines `*` from the current line width:
    // temp = .4pt + .2*linewidth, center = -3*temp, radius = 4.5*temp.
    // Its reference point is the right arrow extent, not the circle center.
    const temp = lineWidthFromPt(0.4 + 0.2 * lineWidthPt);
    const radius = temp * 4.5;
    const centerX = -temp * 3;
    const rightExtent = temp * 1.5 + lineWidth / 2;
    return {
      path: `M ${format(centerX - radius)} 0 A ${format(radius)} ${format(radius)} 0 1 0 ${format(centerX + radius)} 0 A ${format(radius)} ${format(radius)} 0 1 0 ${format(
        centerX - radius
      )} 0`,
      shorten: rightExtent,
      placement: rightExtent,
      centerX,
      radius
    };
  }
  if (tip.kind === "open-triangle") {
    const length = tip.length;
    const halfWidth = tip.width / 2;
    return {
      path: `M 0 0 L ${format(-length)} ${format(-halfWidth)} L ${format(-length)} ${format(halfWidth)} Z`,
      shorten: length
    };
  }
  if (tip.kind === "straight-barb") {
    const innerLineWidth = style.doubleColor !== undefined
      ? Number.isFinite(Number(style.doubleDistance))
        ? Math.max(0, Number(style.doubleDistance))
        : lineWidthFromPt(0.6)
      : 0;
    const fullLineWidth = style.doubleColor !== undefined ? 2 * lineWidth + innerLineWidth : lineWidth;
    const constantSpec = (value) => ({ dimension: value, lineWidthFactor: 0, outerFactor: 0 });
    const native = straightBarbArrowGeometryFromLineWidth(fullLineWidth, {
      scale: tip.scale,
      lengthScale: tip.lengthScale,
      widthScale: tip.widthScale,
      lengthSpec: tip.lengthSpec || (flags.customLength ? constantSpec(tip.length) : undefined),
      widthSpec: tip.widthSpec || (flags.customWidth ? constantSpec(tip.width) : undefined),
      widthPrimeSpec: tip.widthPrimeSpec,
      lineWidthSpec: tip.lineWidthSpec || (flags.customLineWidth ? constantSpec(tip.lineWidth) : undefined),
      lineWidthPrimeSpec: tip.lineWidthPrimeSpec,
      innerLineWidth,
      harpoon: tip.harpoon,
      reversed: tip.reversed,
      swap: tip.swap,
      roundCap: tip.roundCap,
      roundJoin: tip.roundJoin,
      slant: tip.slant
    });
    return {
      ...native,
      path: native.points.map((point, index) => `${index ? "L" : "M"} ${format(point.x)} ${format(-point.y)}`).join(" ")
    };
  }
  if (tip.kind === "arc-barb") {
    const innerLineWidth = style.doubleColor !== undefined
      ? Number.isFinite(Number(style.doubleDistance))
        ? Math.max(0, Number(style.doubleDistance))
        : lineWidthFromPt(0.6)
      : 0;
    const fullLineWidth = style.doubleColor !== undefined ? 2 * lineWidth + innerLineWidth : lineWidth;
    const constantSpec = (value) => ({ dimension: value, lineWidthFactor: 0, outerFactor: 0 });
    const native = arcBarbArrowGeometryFromLineWidth(fullLineWidth, {
      scale: tip.scale,
      lengthScale: tip.lengthScale,
      widthScale: tip.widthScale,
      lengthSpec: tip.lengthSpec || (flags.customLength ? constantSpec(tip.length) : undefined),
      widthSpec: tip.widthSpec || (flags.customWidth ? constantSpec(tip.width) : undefined),
      widthPrimeSpec: tip.widthPrimeSpec,
      lineWidthSpec: tip.lineWidthSpec || (flags.customLineWidth ? constantSpec(tip.lineWidth) : undefined),
      lineWidthPrimeSpec: tip.lineWidthPrimeSpec,
      innerLineWidth,
      arc: tip.arc,
      harpoon: tip.harpoon,
      reversed: tip.reversed,
      swap: tip.swap,
      roundCap: tip.roundCap,
      roundJoin: tip.roundJoin,
      slant: tip.slant
    });
    const first = native.segments[0]?.start;
    const path = first
      ? [
          `M ${format(first.x)} ${format(-first.y)}`,
          ...native.segments.map((segment) => `C ${format(segment.control1.x)} ${format(-segment.control1.y)} ${format(segment.control2.x)} ${format(-segment.control2.y)} ${format(segment.end.x)} ${format(-segment.end.y)}`),
          ...(native.axialPoint ? [`L ${format(native.axialPoint.x)} ${format(-native.axialPoint.y)}`] : [])
        ].join(" ")
      : "";
    return {
      ...native,
      path
    };
  }
  if (tip.kind === "tee-barb") {
    const innerLineWidth = style.doubleColor !== undefined
      ? Number.isFinite(Number(style.doubleDistance))
        ? Math.max(0, Number(style.doubleDistance))
        : lineWidthFromPt(0.6)
      : 0;
    const fullLineWidth = style.doubleColor !== undefined ? 2 * lineWidth + innerLineWidth : lineWidth;
    const constantSpec = (value) => ({ dimension: value, lineWidthFactor: 0, outerFactor: 0 });
    const native = teeBarbArrowGeometryFromLineWidth(fullLineWidth, {
      scale: tip.scale,
      lengthScale: tip.lengthScale,
      widthScale: tip.widthScale,
      lengthSpec: tip.lengthSpec || (flags.customLength ? constantSpec(tip.length) : undefined),
      widthSpec: tip.widthSpec || (flags.customWidth ? constantSpec(tip.width) : undefined),
      widthPrimeSpec: tip.widthPrimeSpec,
      insetSpec: tip.insetSpec || (tip.customInset ? constantSpec(tip.inset) : undefined),
      insetPrimeSpec: tip.insetPrimeSpec,
      lineWidthSpec: tip.lineWidthSpec || (flags.customLineWidth ? constantSpec(tip.lineWidth) : undefined),
      lineWidthPrimeSpec: tip.lineWidthPrimeSpec,
      innerLineWidth,
      harpoon: tip.harpoon,
      reversed: tip.reversed,
      swap: tip.swap,
      roundCap: tip.roundCap,
      roundJoin: tip.roundJoin,
      slant: tip.slant
    });
    const path = native.paths.flatMap((points) => points.length
      ? [
          `M ${format(points[0].x)} ${format(-points[0].y)}`,
          ...points.slice(1).map((point) => `L ${format(point.x)} ${format(-point.y)}`)
        ]
      : []).join(" ");
    return {
      ...native,
      path
    };
  }
  if (tip.kind === "kite") {
    const length = flags.customLength ? tip.length : lineWidthFromPt(2.2 + 3.6 * lineWidthPt);
    const halfWidth = flags.customWidth ? tip.width / 2 : lineWidthFromPt(1.1 + 2.6 * lineWidthPt);
    return {
      path: `M 0 0 L ${format(-length * 0.55)} ${format(-halfWidth)} L ${format(-length)} 0 L ${format(-length * 0.55)} ${format(halfWidth)} Z`,
      shorten: length * 0.82
    };
  }
  if (tip.kind === "square") {
    const side = flags.customWidth ? tip.width : lineWidthFromPt(1.4 + 2.8 * lineWidthPt);
    const length = flags.customLength ? tip.length : side;
    const halfWidth = side / 2;
    return {
      path: `M 0 ${format(-halfWidth)} L ${format(-length)} ${format(-halfWidth)} L ${format(-length)} ${format(halfWidth)} L 0 ${format(
        halfWidth
      )} Z`,
      shorten: length
    };
  }
  if (tip.kind === "rays") {
    const length = flags.customLength ? tip.length : lineWidthFromPt(1.8 + 2.7 * lineWidthPt);
    const halfWidth = flags.customWidth ? tip.width / 2 : lineWidthFromPt(1.7 + 2.4 * lineWidthPt);
    return {
      path: [
        `M 0 0`,
        `L ${format(-length)} ${format(-halfWidth)}`,
        `M 0 0`,
        `L ${format(-length * 0.82)} 0`,
        `M 0 0`,
        `L ${format(-length)} ${format(halfWidth)}`
      ].join(" "),
      shorten: 0
    };
  }
  if (tip.kind === "bar") {
    const halfWidth = tip.width / 2;
    return {
      path: `M 0 ${format(-halfWidth)} L 0 ${format(halfWidth)}`,
      shorten: 0
    };
  }
  if (tip.kind === "dimline" || tip.kind === "dimline reverse") {
    const scale = lineWidth;
    const sign = tip.kind === "dimline reverse" ? 1 : -1;
    return {
      path: [
        `M 0 ${format(3 * scale)}`,
        `L 0 ${format(-3 * scale)}`,
        `M 0 0`,
        `L ${format(sign * 7.5 * scale)} ${format(2 * scale)}`,
        `L ${format(sign * 7.5 * scale)} ${format(-2 * scale)}`,
        "Z"
      ].join(" "),
      shorten: lineWidth * 0.2
    };
  }
  const back = flags.customLength ? tip.length : lineWidthFromPt(0.280535 + 2.289088 * lineWidthPt);
  const halfWidth = flags.customWidth ? tip.width / 2 : lineWidthFromPt(0.474889 + 2.796962 * lineWidthPt);
  const assemblyLength = flags.customLength ? tip.length : lineWidthFromPt(1.6 + 2.2 * lineWidthPt);
  return {
    path: [
      `M ${format(-back)} ${format(halfWidth)}`,
      `C ${format(-back * 0.817)} ${format(halfWidth * 0.4)} ${format(-back * 0.409)} ${format(halfWidth * 0.116)} 0 0`,
      `C ${format(-back * 0.409)} ${format(-halfWidth * 0.116)} ${format(-back * 0.817)} ${format(-halfWidth * 0.4)} ${format(-back)} ${format(
        -halfWidth
      )}`
    ].join(" "),
    shorten: lineWidth,
    terminalPlacement: lineWidth,
    placement: lineWidth / 2,
    assemblyLength,
    bounds: { minX: -back, maxX: 0, minY: -halfWidth, maxY: halfWidth }
  };
}

function isLegacyDelimiterTip(kind) {
  return /^(?:(?:square-bracket|round-bracket|angle-(?:90|60|45))(?:-reversed)?|legacy-bar|legacy-spaced-(?:(?:square|round)-bracket(?:-reversed)?|bar|angle-(?:90|60|45)(?:-reversed)?))$/u.test(String(kind || ""));
}

function isSquareBracketTip(kind) {
  return /^(?:legacy-spaced-)?square-bracket(?:-reversed)?$/u.test(String(kind || ""));
}

function isLegacyBarTip(kind) {
  return /^(?:legacy-bar|legacy-spaced-bar)$/u.test(String(kind || ""));
}

function isLegacyTriangleTip(kind) {
  return /^(?:legacy-spaced-)?(?:open-)?triangle-(?:90|60|45)(?:-reversed)?$/u.test(String(kind || ""));
}

function isLegacyOpenTriangleTip(kind) {
  return /^(?:legacy-spaced-)?open-triangle-(?:90|60|45)(?:-reversed)?$/u.test(String(kind || ""));
}

function isLegacyFilledTriangleTip(kind) {
  return /^(?:legacy-spaced-)?triangle-(?:90|60|45)(?:-reversed)?$/u.test(String(kind || ""));
}

function isLegacyDiamondTip(kind) {
  return /^legacy-(?:spaced-)?(?:open-)?diamond$/u.test(String(kind || ""));
}

function isLegacyOpenDiamondTip(kind) {
  return /^legacy-(?:spaced-)?open-diamond$/u.test(String(kind || ""));
}

function isLegacyFilledDiamondTip(kind) {
  return /^legacy-(?:spaced-)?diamond$/u.test(String(kind || ""));
}

function isLegacySquareTip(kind) {
  return /^legacy-(?:spaced-)?(?:open-)?square$/u.test(String(kind || ""));
}

function isLegacyOpenSquareTip(kind) {
  return /^legacy-(?:spaced-)?open-square$/u.test(String(kind || ""));
}

function isLegacyFilledSquareTip(kind) {
  return /^legacy-(?:spaced-)?square$/u.test(String(kind || ""));
}

function isLegacyCircleTip(kind) {
  return /^legacy-(?:spaced-)?(?:filled|open)-circle$/u.test(String(kind || ""));
}

function isLegacyOpenCircleTip(kind) {
  return /^legacy-(?:spaced-)?open-circle$/u.test(String(kind || ""));
}

function isLegacyFilledCircleTip(kind) {
  return /^legacy-(?:spaced-)?filled-circle$/u.test(String(kind || ""));
}

function isLegacyHookTip(kind) {
  return /^legacy-(?:spaced-)?(?:(?:left|right)-hook|hooks)(?:-reversed)?$/u.test(String(kind || ""));
}

function isLegacySideToTip(kind) {
  return /^legacy-(?:spaced-)?(?:left|right)-to(?:-reversed)?$/u.test(String(kind || ""));
}

function isLegacyCapTip(kind) {
  return /^legacy-(?:spaced-)?(?:(?:round|butt)-cap|(?:triangle-90|fast)-cap(?:-reversed)?)$/u.test(String(kind || ""));
}

function isLegacyOpenCapTip(kind) {
  return /^legacy-(?:spaced-)?(?:round|butt)-cap$/u.test(String(kind || ""));
}

function isLegacySpacedToTip(kind) {
  return /^legacy-spaced-to(?:-reversed)?$/u.test(String(kind || ""));
}

function isLegacyImpliesTip(kind) {
  return /^legacy-(?:spaced-)?implies$/u.test(String(kind || ""));
}

function isLegacySpacedStealthPrimeTip(kind) {
  return /^legacy-spaced-stealth-prime(?:-reversed)?$/u.test(String(kind || ""));
}

function isLegacyPrimeTip(kind) {
  return /^(?:latex|stealth)-prime(?:-reversed)?$/u.test(String(kind || ""));
}

function isLegacyStealthPrimeTip(kind) {
  return /^stealth-prime(?:-reversed)?$/u.test(String(kind || ""));
}

function legacySquareInlineGeometry(metrics) {
  return {
    path: [
      `M ${format(metrics.frontX)} ${format(-metrics.halfHeight)}`,
      `L ${format(metrics.backX)} ${format(-metrics.halfHeight)}`,
      `L ${format(metrics.backX)} ${format(metrics.halfHeight)}`,
      `L ${format(metrics.frontX)} ${format(metrics.halfHeight)}`,
      "Z"
    ].join(" "),
    shorten: metrics.placement,
    terminalPlacement: metrics.placement,
    placement: metrics.placement,
    assemblyLength: metrics.assemblyLength,
    bounds: {
      minX: Math.min(metrics.backX, metrics.frontX),
      maxX: Math.max(metrics.backX, metrics.frontX),
      minY: -metrics.halfHeight,
      maxY: metrics.halfHeight
    }
  };
}

function legacyCircleInlineGeometry(metrics) {
  const left = metrics.centerX - metrics.radius;
  const right = metrics.centerX + metrics.radius;
  return {
    path: [
      `M ${format(left)} 0`,
      `A ${format(metrics.radius)} ${format(metrics.radius)} 0 1 0 ${format(right)} 0`,
      `A ${format(metrics.radius)} ${format(metrics.radius)} 0 1 0 ${format(left)} 0`,
      "Z"
    ].join(" "),
    shorten: metrics.placement,
    terminalPlacement: metrics.placement,
    placement: metrics.placement,
    assemblyLength: metrics.assemblyLength,
    centerX: metrics.centerX,
    radius: metrics.radius,
    bounds: {
      minX: left,
      maxX: right,
      minY: -metrics.radius,
      maxY: metrics.radius
    }
  };
}

function legacyHookInlineGeometry(metrics) {
  const horizontal = metrics.reversed ? -1 : 1;
  const hookPath = (vertical, includeStem) => [
    includeStem
      ? `M 0 0 L ${format(horizontal * 0.75 * metrics.unit)} 0`
      : `M ${format(horizontal * 0.75 * metrics.unit)} 0`,
    `C ${format(horizontal * 2.415 * metrics.unit)} 0 ${format(horizontal * 3.75 * metrics.unit)} ${format(vertical * 1.665 * metrics.unit)} ${format(horizontal * 3.75 * metrics.unit)} ${format(vertical * 3 * metrics.unit)}`,
    `C ${format(horizontal * 3.75 * metrics.unit)} ${format(vertical * 4.665 * metrics.unit)} ${format(horizontal * 2.415 * metrics.unit)} ${format(vertical * 6 * metrics.unit)} ${format(horizontal * 0.75 * metrics.unit)} ${format(vertical * 6 * metrics.unit)}`
  ].join(" ");
  const paths = [];
  if (metrics.side === "left" || metrics.side === "both") paths.push(hookPath(-1, true));
  if (metrics.side === "right" || metrics.side === "both") paths.push(hookPath(1, paths.length === 0));

  return {
    path: paths.join(" "),
    shorten: metrics.placement,
    terminalPlacement: metrics.placement,
    placement: metrics.placement,
    assemblyLength: metrics.assemblyLength,
    bounds: {
      minX: metrics.minX,
      maxX: metrics.maxX,
      minY: -metrics.maxY,
      maxY: -metrics.minY
    }
  };
}

function legacyCapInlineGeometry(metrics) {
  const w = metrics.lineWidth;
  const point = (x, y) => `${format(x * w)} ${format(-y * w)}`;
  let paths;

  if (metrics.variant === "round") {
    paths = [`M ${point(0, 0)} L ${point(0.5, 0)}`];
  } else if (metrics.variant === "butt") {
    paths = [`M ${point(-0.1, 0)} L ${point(0.5, 0)}`];
  } else if (metrics.variant === "triangle-90" && !metrics.reversed) {
    paths = [`M ${point(-0.1, 0.5)} L ${point(0.5, 0.5)} L ${point(1, 0)} L ${point(0.5, -0.5)} L ${point(-0.1, -0.5)} Z`];
  } else if (metrics.variant === "triangle-90") {
    paths = [`M ${point(1, 0.5)} L ${point(-0.1, 0.5)} L ${point(-0.1, -0.5)} L ${point(1, -0.5)} L ${point(0.5, 0)} Z`];
  } else if (!metrics.reversed) {
    paths = [
      `M ${point(-0.1, 0.5)} L ${point(0.5, 0.5)} L ${point(1, 0)} L ${point(0.5, -0.5)} L ${point(-0.1, -0.5)} Z`,
      `M ${point(1, 0.5)} L ${point(1.5, 0.5)} L ${point(2, 0)} L ${point(1.5, -0.5)} L ${point(1, -0.5)} L ${point(1.5, 0)} Z`
    ];
  } else {
    paths = [
      `M ${point(-0.1, 0.5)} L ${point(1, 0.5)} L ${point(0.5, 0)} L ${point(1, -0.5)} L ${point(-0.1, -0.5)} Z`,
      `M ${point(1.5, 0.5)} L ${point(2, 0.5)} L ${point(1.5, 0)} L ${point(2, -0.5)} L ${point(1.5, -0.5)} L ${point(1, 0)} Z`
    ];
  }

  return {
    path: paths.join(" "),
    shorten: metrics.placement,
    terminalPlacement: metrics.placement,
    placement: metrics.placement,
    assemblyLength: metrics.assemblyLength,
    bounds: {
      minX: metrics.minX,
      maxX: metrics.maxX,
      minY: -metrics.halfHeight,
      maxY: metrics.halfHeight
    }
  };
}

function spacedLegacyArrowInlineGeometry(metrics) {
  const u = metrics.unit;
  const reflect = metrics.reversed ? -1 : 1;
  const point = (x, y) => `${format(reflect * x * u)} ${format(-y * u)}`;
  const sourcePoint = (x, y) => `${format((metrics.reflect ? -x : x) * u)} ${format(-y * u)}`;
  let path;

  if (metrics.family === "to") {
    path = metrics.reversed
      ? [
          `M ${sourcePoint(3.5, 4)}`,
          `C ${sourcePoint(3.25, 2.5)} ${sourcePoint(0.5, 0.25)} ${sourcePoint(-0.25, 0)}`,
          `C ${sourcePoint(0.5, -0.25)} ${sourcePoint(3.25, -2.5)} ${sourcePoint(3.5, -4)}`
        ].join(" ")
      : [
          `M ${sourcePoint(-3, 4)}`,
          `C ${sourcePoint(-2.75, 2.5)} ${sourcePoint(0, 0.25)} ${sourcePoint(0.75, 0)}`,
          `C ${sourcePoint(0, -0.25)} ${sourcePoint(-2.75, -2.5)} ${sourcePoint(-3, -4)}`
        ].join(" ");
  } else if (metrics.family === "latex") {
    path = [
      `M ${point(9, 0)}`,
      `C ${point(6.3333, 0.5)} ${point(2, 2)} ${point(-1, 3.75)}`,
      `L ${point(-1, -3.75)}`,
      `C ${point(2, -2)} ${point(6.3333, -0.5)} ${point(9, 0)} Z`
    ].join(" ");
  } else if (metrics.family === "latex-prime") {
    path = [
      `M ${point(6, 0)}`,
      `C ${point(3.5, 0.5)} ${point(-1, 1.5)} ${point(-4, 3.75)}`,
      `C ${point(-1.5, 1)} ${point(-1.5, -1)} ${point(-4, -3.75)}`,
      `C ${point(-1, -1.5)} ${point(3.5, -0.5)} ${point(6, 0)} Z`
    ].join(" ");
  } else if (metrics.family === "stealth") {
    path = [
      `M ${point(5, 0)}`,
      `L ${point(-3, 4)}`,
      `L ${point(0, 0)}`,
      `L ${point(-3, -4)} Z`
    ].join(" ");
  } else {
    path = [
      `M ${point(2, 0)}`,
      `C ${point(-0.5, 0.5)} ${point(-3, 1.5)} ${point(-6, 3.25)}`,
      `C ${point(-3, 1)} ${point(-3, -1)} ${point(-6, -3.25)}`,
      `C ${point(-3, -1.5)} ${point(-0.5, -0.5)} ${point(2, 0)} Z`
    ].join(" ");
  }

  return {
    path,
    shorten: metrics.terminalPlacement,
    terminalPlacement: metrics.terminalPlacement,
    placement: metrics.placement,
    assemblyLength: metrics.assemblyLength,
    lineWidth: metrics.arrowLineWidth,
    bounds: {
      minX: metrics.backEnd,
      maxX: metrics.tipEnd,
      minY: -metrics.halfHeight,
      maxY: metrics.halfHeight
    }
  };
}

function legacyPrimeArrowInlineGeometry(metrics) {
  return spacedLegacyArrowInlineGeometry(metrics);
}

function legacySideToInlineGeometry(metrics) {
  const u = metrics.unit;
  const lineWidth = metrics.lineWidth;
  const sign = metrics.side === "left" ? 1 : -1;
  const point = (x, y) => `${format(x)} ${format(-sign * y)}`;
  let path;
  let parts;

  if (metrics.reversed) {
    const stem = `M ${format(0.5 * lineWidth)} 0 L ${format(-0.1 * lineWidth)} 0`;
    const curve = [
      `M ${point(3.75 * u + metrics.xShift, 4 * u)}`,
      `C ${point(3.5 * u + metrics.xShift, 2.5 * u)} ${point(0.75 * u + metrics.xShift, 0.25 * u)} ${point(metrics.xShift, 0.125 * lineWidth)}`,
      `M ${point(3.75 * u + metrics.xShift, 4 * u)}`,
      `C ${point(3.5 * u + metrics.xShift, 2.5 * u)} ${point(0.75 * u + metrics.xShift, 0.25 * u)} ${point(metrics.xShift, -0.125 * lineWidth)}`
    ].join(" ");
    parts = [
      { name: "stem", path: stem, strokeWidth: lineWidth, lineCap: "butt", lineJoin: "round" },
      { name: "curve", path: curve, strokeWidth: metrics.arrowLineWidth, lineCap: "round", lineJoin: "round" }
    ];
    path = `${stem} ${curve}`;
  } else {
    path = [
      `M ${point(-3 * u, 4 * u)}`,
      `C ${point(-2.75 * u, 2.5 * u)} ${point(0, 0.25 * u)} ${point(0.75 * u, 0)}`,
      `C ${point(0.55 * u, -0.125 * lineWidth)} ${point(0.5 * u, -0.125 * lineWidth)} ${point(0.5 * u, -0.125 * lineWidth)}`,
      `L ${point(0, -0.125 * lineWidth)}`
    ].join(" ");
  }

  return {
    path,
    ...(parts ? { parts } : {}),
    shorten: metrics.terminalPlacement,
    terminalPlacement: metrics.terminalPlacement,
    placement: metrics.placement,
    assemblyLength: metrics.assemblyLength,
    lineWidth: metrics.arrowLineWidth,
    bounds: {
      minX: metrics.minX,
      maxX: metrics.maxX,
      minY: metrics.minY,
      maxY: metrics.maxY
    }
  };
}

function legacySerifCmInlineGeometry(metrics) {
  const d = metrics.unit;
  const w = metrics.lineWidth;
  const shift = metrics.xShift;
  const point = (x, y) => `${format(x + shift)} ${format(-y)}`;
  return {
    path: [
      `M ${point(-0.75 * d, 0.5 * w)}`,
      `C ${point(-0.375 * d, 0.5 * w)} ${point(-0.375 * d, 0.7 * w)} ${point(-0.375 * d, 1.95 * d)}`,
      `L ${point(0, 1.95 * d)}`,
      `C ${point(-0.04 * w, 0.5 * d)} ${point(-0.04 * w, -0.5 * d)} ${point(0, -1.95 * d)}`,
      `L ${point(-0.375 * d, -1.95 * d)}`,
      `C ${point(-0.375 * d, -0.7 * w)} ${point(-0.375 * d, -0.5 * w)} ${point(-0.75 * d, -0.5 * w)}`,
      "Z"
    ].join(" "),
    shorten: metrics.terminalPlacement,
    terminalPlacement: metrics.terminalPlacement,
    placement: metrics.placement,
    assemblyLength: metrics.assemblyLength,
    bounds: {
      minX: metrics.minX,
      maxX: metrics.maxX,
      minY: -metrics.halfHeight,
      maxY: metrics.halfHeight
    }
  };
}

function legacyImpliesArrowInlineGeometry(metrics) {
  const dima = metrics.dima;
  const xshift = 0.06 * dima;
  const point = (x, y) => `${format(x + xshift)} ${format(-y)}`;
  return {
    path: [
      `M ${point(-1.4 * dima, 2.65 * dima)}`,
      `C ${point(-0.75 * dima, 1.25 * dima)} ${point(dima, 0.05 * dima)} ${point(2 * dima, 0)}`,
      `C ${point(dima, -0.05 * dima)} ${point(-0.75 * dima, -1.25 * dima)} ${point(-1.4 * dima, -2.65 * dima)}`
    ].join(" "),
    shorten: metrics.terminalPlacement,
    terminalPlacement: metrics.terminalPlacement,
    placement: metrics.placement,
    assemblyLength: metrics.assemblyLength,
    lineWidth: metrics.arrowLineWidth,
    bounds: {
      minX: metrics.backEnd,
      maxX: metrics.tipEnd,
      minY: -metrics.halfHeight,
      maxY: metrics.halfHeight
    }
  };
}

function legacyDiamondInlineGeometry(metrics) {
  return {
    path: [
      `M ${format(metrics.frontX)} 0`,
      `L ${format(metrics.middleX)} ${format(-metrics.halfHeight)}`,
      `L ${format(metrics.backX)} 0`,
      `L ${format(metrics.middleX)} ${format(metrics.halfHeight)}`,
      "Z"
    ].join(" "),
    shorten: metrics.placement,
    terminalPlacement: metrics.placement,
    placement: metrics.placement,
    assemblyLength: metrics.assemblyLength,
    bounds: {
      minX: Math.min(metrics.backX, metrics.frontX),
      maxX: Math.max(metrics.backX, metrics.frontX),
      minY: -metrics.halfHeight,
      maxY: metrics.halfHeight
    }
  };
}

function legacyTriangleInlineGeometry(metrics) {
  return {
    path: [
      `M ${format(metrics.backX)} ${format(-metrics.halfHeight)}`,
      `L ${format(metrics.tipX)} 0`,
      `L ${format(metrics.backX)} ${format(metrics.halfHeight)}`,
      "Z"
    ].join(" "),
    shorten: metrics.placement,
    terminalPlacement: metrics.placement,
    placement: metrics.placement,
    assemblyLength: metrics.assemblyLength,
    bounds: {
      minX: Math.min(metrics.backX, metrics.tipX),
      maxX: Math.max(metrics.backX, metrics.tipX),
      minY: -metrics.halfHeight,
      maxY: metrics.halfHeight
    }
  };
}

function legacyDelimiterInlineGeometry(metrics) {
  const direction = metrics.reversed ? -1 : 1;
  let path;
  let bounds;

  if (metrics.shape === "bar") {
    path = `M ${format(metrics.barX)} ${format(-metrics.halfHeight)} L ${format(metrics.barX)} ${format(metrics.halfHeight)}`;
    bounds = {
      minX: metrics.barX,
      maxX: metrics.barX,
      minY: -metrics.halfHeight,
      maxY: metrics.halfHeight
    };
  } else if (metrics.shape === "square-bracket") {
    const innerX = direction * -metrics.arm;
    path = [
      `M ${format(innerX)} ${format(-metrics.halfHeight)}`,
      `L 0 ${format(-metrics.halfHeight)}`,
      `L 0 ${format(metrics.halfHeight)}`,
      `L ${format(innerX)} ${format(metrics.halfHeight)}`
    ].join(" ");
    bounds = {
      minX: Math.min(0, innerX),
      maxX: Math.max(0, innerX),
      minY: -metrics.halfHeight,
      maxY: metrics.halfHeight
    };
  } else if (metrics.shape === "round-bracket") {
    const endX = direction * -0.5 * metrics.halfHeight;
    const controlX = direction * 0.25 * metrics.halfHeight;
    path = [
      `M ${format(endX)} ${format(-metrics.halfHeight)}`,
      `C ${format(controlX)} ${format(-0.5 * metrics.halfHeight)} ${format(controlX)} ${format(0.5 * metrics.halfHeight)} ${format(endX)} ${format(metrics.halfHeight)}`
    ].join(" ");
    bounds = {
      minX: Math.min(endX, controlX),
      maxX: Math.max(endX, controlX),
      minY: -metrics.halfHeight,
      maxY: metrics.halfHeight
    };
  } else {
    const backX = direction * metrics.backX;
    const tipX = direction * metrics.tipX;
    path = `M ${format(backX)} ${format(-metrics.halfHeight)} L ${format(tipX)} 0 L ${format(backX)} ${format(metrics.halfHeight)}`;
    bounds = {
      minX: Math.min(backX, tipX),
      maxX: Math.max(backX, tipX),
      minY: -metrics.halfHeight,
      maxY: metrics.halfHeight
    };
  }

  return {
    path,
    includeBounds: false,
    shorten: metrics.placement,
    terminalPlacement: metrics.placement,
    placement: metrics.placement,
    assemblyLength: metrics.assemblyLength,
    bounds
  };
}

export function renderInlineArrowTip(tip, point, angle, unit, curveContext = {}) {
  const parts = Array.isArray(tip.geometry.parts) && tip.geometry.parts.length
    ? tip.geometry.parts
    : [{ path: tip.geometry.path }];
  return parts.map((part) => {
    const partTip = part.path === tip.geometry.path
      ? tip
      : { ...tip, geometry: { ...tip.geometry, path: part.path } };
    const curved = curvedArrowPaint(partTip, curveContext.placed, curveContext.terminal, curveContext.side, unit);
    const strokeWidth = Number.isFinite(Number(part.strokeWidth)) ? Number(part.strokeWidth) : tip.strokeWidth;
    const stroke = part.stroke || tip.stroke;
    const fill = part.fill || tip.fill;
    const strokePart = strokeWidth > 0
      ? ` stroke="${escapeAttribute(stroke)}" stroke-width="${format(strokeWidth)}"`
      : ` stroke="none"`;
    const lineStyle = strokeWidth > 0
      ? ` stroke-linecap="${escapeAttribute(part.lineCap || tip.lineCap || "round")}" stroke-linejoin="${escapeAttribute(part.lineJoin || tip.lineJoin || "round")}" stroke-miterlimit="${format(tip.miterLimit ?? 10)}"`
      : "";
    const opacity = (Number.isFinite(tip.strokeOpacity) ? ` stroke-opacity="${format(tip.strokeOpacity)}"` : "") +
      (Number.isFinite(tip.fillOpacity) ? ` fill-opacity="${format(tip.fillOpacity)}"` : "");
    const modeClass = curved ? ` tikz-arrow-${escapeAttribute(curved.mode)}` : "";
    const partClass = part.name ? ` tikz-arrow-part-${escapeAttribute(part.name)}` : "";
    const path = curved?.path || (part.path === tip.geometry.path ? tip.geometry.paintPath : undefined) || part.path;
    const localScaleX = Number(curveContext.localScaleX) === -1 ? " scale(-1 1)" : "";
    const localSlant = tip.geometry.paintSlant
      ? ` matrix(1 0 ${format(tip.geometry.paintSlant)} 1 0 0)` : "";
    const transform = curved
      ? curvedArrowTransformAttribute(curved)
      : ` transform="translate(${format(point.x * unit)} ${format(-point.y * unit)}) rotate(${format(angle)})${localScaleX}${localSlant}"`;
    return `<path class="tikz-arrow-tip tikz-arrow-${escapeAttribute(tip.kind)}${modeClass}${partClass}" d="${path}" fill="${escapeAttribute(fill)}"${strokePart}${lineStyle}${opacity}${transform} />`;
  }).join("");
}

export function renderStandaloneArrowMarker(item, unit) {
  const tip = resolveInlineArrowTip(item.tip || item.kind || "to", item.style || {});
  return renderInlineArrowTip(tip, item, -Number(item.angle || 0), unit, {
    localScaleX: item.reversed ? -1 : 1
  });
}
