import { includePathCommandBounds } from "../../scene/index.js";
import { pgfEllipseBounds } from "../../pgf/ellipseBounds.js";
import { isRoundNode } from "../../tikz/roundNodeGeometry.js";
import { blurShadowBoundsPadding } from "./defs.js";
import { includeDecorationTextNodeBounds } from "./decorationText.js";
import { isEmptyNormalizedTikzText, mathFallbackText, normalizeTikzText } from "../../tikz/text.js";
import { parseMathText } from "../../tikz/textMetrics.js";
import { TIKZ_UNIT } from "../../tikz/metrics.js";
import { imagePlaceholderScale } from "./imagePlaceholders.js";
import { estimateMathBox, mathStyleScale, measureMathBoxPt } from "./mathNode.js";
import { estimatePlainTextRenderBounds, nativePlainTextBox } from "./plainTextNode.js";
import { nativeInlineMathParagraphBox } from "./paragraphText.js";
import { estimateRichTextRenderBounds } from "./richTextNode.js";
import { fitFontSizeToBox } from "./textFit.js";
import { formatTextLine, hasInlineMath } from "./textLineContent.js";
import { svgTextAnchorForItem, textFontScale } from "./textLayout.js";
import { layoutArrowedPath, resolveInlineArrowTip } from "./paths.js";
import {
  circularSectorGeometry,
  cylinderGeometry,
  dartGeometry,
  diamondGeometry,
  isoscelesTriangleGeometry,
  kiteGeometry,
  semicircleGeometry,
  trapeziumGeometry
} from "../../tikz/libraries/shapes.geometric.js";
import { chamferedRectangleGeometry, roundedRectangleGeometry } from "../../tikz/libraries/shapes.misc.js";
import { arrowBoxGeometry } from "../../tikz/libraries/shapes.arrows.js";
import { magneticTapeGeometry, signalGeometry, starburstGeometry, tapeGeometry } from "../../tikz/libraries/shapes.symbols.js";
import { curvedArrowPaint } from "./arrowBending.js";
import { tubeGeometry } from "../../extensions/circuitikz/tubes.js";
import { mosfetNodeGeometry } from "../../extensions/circuitikz/mosfetNodes.js";
import { strokePadding } from "../../tikz/doubleStroke.js";

export function computeSvgBounds(items, options = {}) {
  const unit = options.unit || TIKZ_UNIT;
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  let allowZeroExtent = false;
  const includeGlobal = (x, y) => {
    bounds.minX = Math.min(bounds.minX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxX = Math.max(bounds.maxX, x);
    bounds.maxY = Math.max(bounds.maxY, y);
  };

  for (const item of items) {
    if (item.overlay || item.excludeFromBounds) continue;
    const itemBounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const include = (x, y) => {
      itemBounds.minX = Math.min(itemBounds.minX, x);
      itemBounds.minY = Math.min(itemBounds.minY, y);
      itemBounds.maxX = Math.max(itemBounds.maxX, x);
      itemBounds.maxY = Math.max(itemBounds.maxY, y);
    };
    if (item.type === "nodeBox") {
      const pen = item.strokeBoundsIncluded ? 0 : strokePadding(item.style, unit, item.boundsLineWidth);
      // PGF inflates the transformed rectangle's canvas extents, not its
      // unrotated corners. Inflating first overcounts a slanted border.
      const canvasPad = item.shape === "rectangle" ? pen : 0;
      const strokePad = pen - canvasPad;
      const foregroundOuterX = Math.max(0, Number(item.foregroundOuterSep?.x) || 0);
      const foregroundOuterY = Math.max(0, Number(item.foregroundOuterSep?.y) || 0);
      const geometricBounds = item.shape === "circuitikzMosfet"
        ? mosfetNodeGeometry(item).bounds
        : item.shapeData?.tubeKind
        ? tubeGeometry(item, item.shapeData.tubeKind, item.shapeData.tubeSettings).bounds
        : item.shape === "cylinder"
        ? cylinderGeometry(item, item.shapeData || {}).bounds
        : item.shape === "semicircle"
          ? semicircleGeometry(item, item.shapeData || {}).bounds
          : item.shape === "circularSector"
            ? circularSectorGeometry(item, item.shapeData || {}).bounds
          : item.shape === "roundedRectangle"
            ? roundedRectangleGeometry(item, item.shapeData || {}).bounds
          : item.shape === "arrowBox"
            ? arrowBoxGeometry(item, item.shapeData || {}).bounds
          : item.shape === "chamferedRectangle"
            ? chamferedRectangleGeometry(item, item.shapeData || {}).bounds
          : item.shape === "kite"
            ? kiteGeometry(item, item.shapeData || {}).bounds
          : item.shape === "dart"
            ? dartGeometry(item, item.shapeData || {}).bounds
          : item.shape === "isoscelesTriangle"
            ? isoscelesTriangleGeometry(item, item.shapeData || {}).bounds
          : item.shape === "diamond"
            ? diamondGeometry(item, item.shapeData || {}).bounds
          : item.shape === "trapezium"
            ? trapeziumGeometry(item, item.shapeData || {}).bounds
            : null;
      const symbolBounds = item.shape === "signal"
        ? signalGeometry(item, item.shapeData || {}).bounds
        : item.shape === "magneticTape"
          ? magneticTapeGeometry(item, item.shapeData || {}).bounds
          : item.shape === "tape"
            ? tapeGeometry(item, item.shapeData || {}).bounds
          : item.shape === "starburst"
            ? starburstGeometry(item, item.shapeData || {}).bounds
          : geometricBounds;
      if (isRoundNode(item.shape)) {
        includeRoundLayout(item, item.width, item.height, pen, include);
      } else includeRotatedRectangleBounds(
        symbolBounds ? item.x + symbolBounds.minX - strokePad - foregroundOuterX : item.x - item.width / 2 - strokePad - foregroundOuterX,
        symbolBounds ? item.y + symbolBounds.minY - strokePad - foregroundOuterY : item.y - item.height / 2 - strokePad - foregroundOuterY,
        symbolBounds ? item.x + symbolBounds.maxX + strokePad + foregroundOuterX : item.x + item.width / 2 + strokePad + foregroundOuterX,
        symbolBounds ? item.y + symbolBounds.maxY + strokePad + foregroundOuterY : item.y + item.height / 2 + strokePad + foregroundOuterY,
        item.rotation,
        item.x,
        item.y,
        canvasPad ? (x, y) => {
          include(x - canvasPad, y - canvasPad);
          include(x + canvasPad, y + canvasPad);
        } : include
      );
      for (const shadow of item.shadows || []) {
        const scale = Number(shadow.scale) > 0 ? Number(shadow.scale) : 1;
        const blurPad = shadow.blur ? blurShadowBoundsPadding(shadow.blurRadius) : 0;
        const sx = item.x + (Number(shadow.xshift) || 0);
        const sy = item.y + (Number(shadow.yshift) || 0);
        const sw = item.width * scale;
        const sh = item.height * scale;
        includeRotatedRectangleBounds(
          sx - sw / 2 - blurPad,
          sy - sh / 2 - blurPad,
          sx + sw / 2 + blurPad,
          sy + sh / 2 + blurPad,
          item.rotation,
          item.x,
          item.y,
          include
        );
      }
    } else if ((item.type === "path" || item.type === "bbox") && hasPathCommands(item)) {
      includePathBounds(item, include, unit);
    } else if (item.shape === "circle") {
      include(item.cx - item.r, item.cy - item.r);
      include(item.cx + item.r, item.cy + item.r);
    } else if (item.shape === "ellipse") {
      include(item.cx - item.rx, item.cy - item.ry);
      include(item.cx + item.rx, item.cy + item.ry);
    } else if (item.type === "rasterImage") {
      const x = Number(item.x) || 0;
      const y = Number(item.y) || 0;
      const width = Number(item.width) || 0;
      const height = Number(item.height) || 0;
      include(x, y);
      include(x + width, y + height);
    } else if (item.type === "textNode") {
      if (item.subtype === "decoration-text" && hasPathCommands({ commands: item.pathCommands })) {
        includePathBounds({ type: "bbox", commands: item.pathCommands }, include, unit);
        includeDecorationTextNodeBounds(item, unit, include);
        includeClippedItemBounds(item, itemBounds, includeGlobal);
        continue;
      }
      const normalized = normalizeTikzText(item.text, { ...options, mathMode: item.style?.mathMode });
      if (normalized.invisible) continue;
      if (isEmptyNormalizedTikzText(normalized)) {
        if (item.retainEmptyLayout) {
          includeTextNodeLayoutBounds(item, include);
          if (includeClippedItemBounds(item, itemBounds, includeGlobal)) allowZeroExtent = true;
        }
        continue;
      }
      if (normalized.kind === "image") {
        const scale = imagePlaceholderScale(item, normalized);
        include(item.x - (normalized.width * scale) / 2, item.y - (normalized.height * scale) / 2);
        include(item.x + (normalized.width * scale) / 2, item.y + (normalized.height * scale) / 2);
        includeClippedItemBounds(item, itemBounds, includeGlobal);
        continue;
      }
      const math = parseMathText(normalized.text);
      const paragraph = nativeInlineMathParagraphBox(item, normalized, math);
      if (paragraph) {
        includeTextRenderBounds(item, paragraph.width / 28.4527559, (paragraph.height + paragraph.depth) / 28.4527559, include);
      } else if (math) {
        const mathVersion = item?.font?.mathVersion === "bold" ? "bold" : "normal";
        const contentScale = (normalized.scale || 1) * (math.scale || 1) * textFontScale(item, math);
        const scale = contentScale * mathStyleScale(math.tex, 10 * contentScale);
        const box = estimateMathBox(math.tex, math.displayMode, unit, scale, { mathVersion });
        const originalFontSize = box.fontSize;
        box.fontSize = fitFontSizeToBox(box.fontSize, item.fitBox, unit, [mathFallbackText(math.tex)]);
        const fitScale = originalFontSize > 0 ? box.fontSize / originalFontSize : 1;
        const hasResolvedFont = Number.isFinite(Number(item?.font?.sizePt)) && Number(item.font.sizePt) > 0;
        const physicalBox = measureMathBoxPt(math.tex, {
          font: hasResolvedFont ? item.font : undefined,
          preferNativeMath: item.style?.preferNativeMath,
          mathVersion,
          displayMode: math.displayMode,
          renderer: options.mathRenderer,
          scale: (hasResolvedFont ? 1 : contentScale) * (Number.isFinite(fitScale) && fitScale > 0 ? fitScale : 1)
        });
        const usePaintBox = options.mathRenderer === "svg-text";
        const widthPt = usePaintBox ? physicalBox.paintWidthPt : physicalBox.widthPt;
        const heightPt = usePaintBox
          ? physicalBox.paintHeightPt
          : physicalBox.heightPt + physicalBox.depthPt;
        const width = widthPt / 28.4527559;
        const height = heightPt / 28.4527559;
        includeTextRenderBounds(item, width, height, include);
      } else if (options.mathRenderer !== "svg-text" && hasInlineMath(normalized) && !nativePlainTextBox(item, normalized)) {
        const { width, height } = estimateRichTextRenderBounds(item, normalized, unit, { formatTextLine });
        includeTextRenderBounds(item, width, height, include);
      } else {
        const { width, height } = estimatePlainTextRenderBounds(item, normalized, unit, { fitFontSizeToBox, formatTextLine });
        includeTextRenderBounds(item, width, height, include);
      }
      includeTextNodeLayoutBounds(item, include);
    } else if (item.type === "marker") {
      includeStandaloneMarkerBounds(item, include, unit);
    }
    const included = includeClippedItemBounds(item, itemBounds, includeGlobal);
    const arrowOnly = item.type === "path" && item.style?.stroke === "none" && (item.style.markerStart || item.style.markerEnd);
    if (included && (arrowOnly || (item.type === "bbox" && item.retainZeroExtent === true))) {
      allowZeroExtent = true;
    }
  }

  if (!Number.isFinite(bounds.minX)) return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  // A retained box or arrow-only path can have a true zero extent;
  // the page border then determines that dimension of the viewport.
  if (!allowZeroExtent && bounds.minX === bounds.maxX) bounds.maxX += 1;
  if (!allowZeroExtent && bounds.minY === bounds.maxY) bounds.maxY += 1;
  return bounds;
}

function includeClippedItemBounds(item, bounds, include) {
  if (!Number.isFinite(bounds.minX)) return false;
  let clipped = intersectPathClipBounds(bounds, item.clipRect);
  clipped = intersectPathClipCircleBounds(clipped, item.clipCircle);
  clipped = intersectPathClipPolygonBounds(clipped, item.clipPolygon);
  if (!clipped) return false;
  include(clipped.minX, clipped.minY);
  include(clipped.maxX, clipped.maxY);
  return true;
}

function includeStandaloneMarkerBounds(item, include, unit) {
  if (!item.tip) {
    include(item.x, item.y);
    return;
  }
  const tip = resolveInlineArrowTip(item.tip || item.kind || "to", item.style || {});
  const geometry = tip.geometry?.bounds;
  if (!geometry) {
    include(item.x, item.y);
    return;
  }
  const pad = tip.geometry?.strokeBoundsIncluded === true
    ? 0
    : Math.max(0, Number(tip.strokeWidth) || Number(item.style?.lineWidth) || 0) / 2;
  const angle = (-Number(item.angle || 0) * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const scaleX = item.reversed ? -1 : 1;
  for (const x of [geometry.minX - pad, geometry.maxX + pad]) {
    for (const y of [geometry.minY - pad, geometry.maxY + pad]) {
      const localX = x * scaleX;
      const svgX = item.x * unit + localX * cos - y * sin;
      const svgY = -item.y * unit + localX * sin + y * cos;
      include(svgX / unit, -svgY / unit);
    }
  }
}

function includeTextNodeLayoutBounds(item, include) {
  const width = Number(item.nodeLayoutWidth);
  const height = Number(item.nodeLayoutHeight);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 0 || height < 0) return;
  if (isRoundNode(item.nodeLayoutShape)) {
    includeRoundLayout(item, width, height, 0, include);
    return;
  }
  includeRotatedRectangleBounds(
    item.x - width / 2,
    item.y - height / 2,
    item.x + width / 2,
    item.y + height / 2,
    item.rotation,
    item.x,
    item.y,
    include
  );
}

function includeRoundLayout(item, width, height, pen, include) {
  const b = pgfEllipseBounds(width / 2, height / 2, item.rotation);
  include(item.x + b.minX - pen, item.y + b.minY - pen);
  include(item.x + b.maxX + pen, item.y + b.maxY + pen);
}

export function includeTextRenderBounds(item, width, height, include) {
  const anchor = svgTextAnchorForItem(item);
  const rawAnchorX = Number(item.svgTextX);
  const anchorX = anchor ? (Number.isFinite(rawAnchorX) ? rawAnchorX : item.x) : item.x;
  let minX = anchorX - width / 2;
  let maxX = anchorX + width / 2;
  if (anchor === "start") {
    minX = anchorX;
    maxX = anchorX + width;
  } else if (anchor === "end") {
    minX = anchorX - width;
    maxX = anchorX;
  }
  includeRotatedRectangleBounds(
    minX,
    item.y - height / 2,
    maxX,
    item.y + height / 2,
    item.rotation,
    item.x,
    item.y,
    include
  );
}

function includeRotatedRectangleBounds(minX, minY, maxX, maxY, rotation, originX, originY, include) {
  const angle = Number(rotation) || 0;
  if (Math.abs(angle % 360) < 1e-12) {
    include(minX, minY);
    include(maxX, maxY);
    return;
  }
  const radians = (angle * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  for (const [x, y] of [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]]) {
    const dx = x - originX;
    const dy = y - originY;
    include(originX + dx * cos - dy * sin, originY + dx * sin + dy * cos);
  }
}

function includePathBounds(item, include, unit) {
  const pathBounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const includeLocal = (x, y) => {
    pathBounds.minX = Math.min(pathBounds.minX, x);
    pathBounds.minY = Math.min(pathBounds.minY, y);
    pathBounds.maxX = Math.max(pathBounds.maxX, x);
    pathBounds.maxY = Math.max(pathBounds.maxY, y);
  };
  includePathCommandBounds(item.constructionCommands ?? item.commands ?? [], includeLocal, { tightBezierBounds: item.tightBezierBounds });
  if (!Number.isFinite(pathBounds.minX)) return;
  const includeStrokeBounds = item.includeStrokeBounds ?? item.type === "path";
  const pad = includeStrokeBounds ? pathStrokePadding(item, unit) : 0;
  const paintedBounds = {
    minX: pathBounds.minX - pad,
    minY: pathBounds.minY - pad,
    maxX: pathBounds.maxX + pad,
    maxY: pathBounds.maxY + pad
  };
  const rectangularBounds = intersectPathClipBounds(paintedBounds, item.clipRect);
  const clippedBounds = intersectPathClipCircleBounds(rectangularBounds, item.clipCircle);
  if (!clippedBounds) return;
  include(clippedBounds.minX, clippedBounds.minY);
  include(clippedBounds.maxX, clippedBounds.maxY);
  if (item.includeArrowBounds !== false) includeInlineArrowBounds(item, include, unit);
}

function intersectPathClipBounds(bounds, clipRect) {
  if (!clipRect) return bounds;
  const minX = Math.max(bounds.minX, Number(clipRect.minX));
  const minY = Math.max(bounds.minY, Number(clipRect.minY));
  const maxX = Math.min(bounds.maxX, Number(clipRect.maxX));
  const maxY = Math.min(bounds.maxY, Number(clipRect.maxY));
  if (![minX, minY, maxX, maxY].every(Number.isFinite) || minX > maxX || minY > maxY) return null;
  return { minX, minY, maxX, maxY };
}

function intersectPathClipCircleBounds(bounds, clipCircle) {
  if (!bounds || !clipCircle) return bounds;
  const radius = Number(clipCircle.radius);
  const x = Number(clipCircle.x);
  const y = Number(clipCircle.y);
  if (![radius, x, y].every(Number.isFinite) || radius <= 0) return bounds;
  return intersectPathClipBounds(bounds, {
    minX: x - radius,
    minY: y - radius,
    maxX: x + radius,
    maxY: y + radius
  });
}

function intersectPathClipPolygonBounds(bounds, clipPolygon) {
  if (!bounds || !Array.isArray(clipPolygon) || clipPolygon.length < 3) return bounds;
  const xs = clipPolygon.map((point) => Number(point?.x)).filter(Number.isFinite);
  const ys = clipPolygon.map((point) => Number(point?.y)).filter(Number.isFinite);
  if (xs.length < 3 || ys.length < 3) return bounds;
  return intersectPathClipBounds(bounds, {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys)
  });
}

function includeInlineArrowBounds(item, include, unit) {
  const style = item.style || {};
  if (!style.markerStart && !style.markerEnd) return;
  for (const placed of layoutArrowedPath(item, unit).placements) {
    if (placed.tip.geometry?.includeBounds === false) continue;
    if (!includeCurvedArrowTipBounds(placed, style, placed.curve, placed.side, include, unit)) {
      includeResolvedArrowTipBounds(placed.tip, style, placed.point, placed.outward.x, placed.outward.y, include, unit, item.includeArrowNormalBounds);
    }
  }
}

function includeCurvedArrowTipBounds(placed, style, terminal, side, include, unit) {
  const paint = curvedArrowPaint(placed.tip, placed, terminal, side, unit);
  if (!paint?.bounds) return false;
  const pad = paint.strokeBoundsIncluded === true
    ? 0
    : (Number(placed.tip.strokeWidth) || Number(style.lineWidth) || 0) / 2;
  include((paint.bounds.minX - pad) / unit, -(paint.bounds.maxY + pad) / unit);
  include((paint.bounds.maxX + pad) / unit, -(paint.bounds.minY - pad) / unit);
  return true;
}

function includeResolvedArrowTipBounds(tip, style, origin, ux, uy, include, unit, includeNormalBounds = true) {
  const bounds = tip.geometry?.bounds;
  if (!bounds) return;
  if (tip.geometry.hullPoints) {
    for (const p of tip.geometry.hullPoints) {
      const y = includeNormalBounds ? p.y : 0;
      include(origin.x + (ux * p.x + uy * y) / unit, origin.y + (uy * p.x - ux * y) / unit);
    }
    return;
  }
  // Legacy PGF arrow declarations include half the current line width in
  // `\pgfarrowsrightextend`. The emitted tip geometry carries that extension
  // already, so only its remaining stroke half-width belongs outside it.
  const strokeBoundsIncluded = tip.geometry?.strokeBoundsIncluded === true;
  const terminalPad = strokeBoundsIncluded ? 0 : (Number(tip.strokeWidth) || Number(style.lineWidth) || 0) / unit / 2;
  const strokePad = strokeBoundsIncluded ? 0 : (Number(tip.strokeWidth) || 0) / unit / 2;
  // Arrow geometry bounds are stored in SVG-local coordinates, whose positive
  // y direction is the opposite of TikZ's local normal.
  const perpendicular = { x: uy, y: -ux };
  for (const x of [bounds.minX / unit, bounds.maxX / unit + terminalPad]) {
    // PGF's picture bounds include the tip's terminal extension, while the
    // stroked path already accounts for its normal-direction footprint.
    // Mirroring that rule avoids vertically inflating horizontal stealth tips.
    const normalOffsets = includeNormalBounds || tip.geometry?.hasExplicitHull === true
      ? [bounds.minY / unit - strokePad, bounds.maxY / unit + strokePad]
      : [0];
    for (const y of normalOffsets) {
      include(
        origin.x + ux * x + perpendicular.x * y,
        origin.y + uy * x + perpendicular.y * y
      );
    }
  }
}

function pathStrokePadding(item, unit) {
  if (item.type === "bbox" && !item.includeStrokeBounds) return 0;
  return strokePadding(item.style, unit, item.boundsLineWidth);
}

function hasPathCommands(item) {
  return Array.isArray(item.commands) && item.commands.length > 0;
}
