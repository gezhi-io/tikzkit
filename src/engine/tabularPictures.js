import { createBoundingBoxShape, createPathShape, createTextShape } from "../scene/index.js";
import { createFontSpec } from "../tex/fontSpec.js";
import { classRomanSpaceSp } from "../tex/textSpacing.js";
import { lineWidthFromPt, TIKZ_FONT_FAMILY } from "../tikz/metrics.js";
import { parseDimensionResult } from "./math.js";
import { closePathCommand, lineToCommand, moveToCommand } from "./pathBuilder.js";
import { tabularCellCenterY, tabularCellTextLayout } from "./tabularText.js";

// Standard 10pt article, latex.ltx: \@array, \@tabclassz and \@arstrut.
// The row strut reserves space on BOTH sides of the baseline, even in a
// blank row. A tall picture replaces only the part above the baseline.
const pt = 2.54 / 72.27;
const columnSep = 6 * pt;
const ruleWidth = .4 * pt;
const doubleSep = 2 * pt;
const strutHeight = 8.4 * pt;
const strutDepth = 3.6 * pt;
const space = classRomanSpaceSp(10) * pt / 65536;

function measureRun(run, pictures, nativeText) {
  if (run.space) return { width: space };
  if (run.picture === undefined) return tabularCellTextLayout(run.text, nativeText);
  const picture = pictures.get(run.picture);
  if (!picture) return { width: 0 };
  const { bounds, baseline } = picture;
  return { picture, width: bounds.maxX - bounds.minX,
    height: bounds.maxY - baseline, depth: baseline - bounds.minY };
}

function measureRows(layout, columns, pictures) {
  // Plain pgfplotstable output still uses the number printer's text metrics.
  const nativeText = columns.some(column => column.separatorPair)
    || layout.rows.some(row => row.cells.some(cell => cell.pictureIndices.length));
  return layout.rows.map(row => {
    const extra = row.extra ? parseDimensionResult(row.extra).value || 0 : 0;
    // \@xargarraycr adds a deeper strut; a negative skip follows the row.
    const metrics = { height: strutHeight, depth: strutDepth + Math.max(0, extra), skip: Math.min(0, extra) };
    const cells = row.cells.map(cell => {
      const column = columns[cell.column];
      const runs = cell.runs || (cell.pictureIndices.length ? [{ picture: cell.pictureIndices[0] }] : [cell]);
      const boxes = runs.map(run => measureRun(run, pictures, nativeText));
      let width = 0;
      for (const box of boxes) {
        metrics.height = Math.max(metrics.height, box.height || 0);
        metrics.depth = Math.max(metrics.depth, box.depth || 0);
        width += box.width;
        if (box.alignment) {
          // A spanning header can widen a pgfplotstable column, but must
          // not move the join between the two number fragments.
          column.leading = Math.max(column.leading, box.left.width);
          column.trailing = Math.max(column.trailing, box.right.width);
        }
      }
      column.width = Math.max(column.width, width, column.leading + column.trailing);
      return { column, boxes, width };
    });
    return { ...metrics, cells, rulesBefore: row.rulesBefore, rulesAfter: row.rulesAfter };
  });
}

// A kernel vertical rule straddles the column boundary (\@arrayrule).
// The array package instead reserves a full rule width for each stroke.
function placeColumns(columns, origin, arrayPackage) {
  let x = origin;
  const rules = [];
  function bars(count) {
    for (let i = 0; i < count; i++) {
      if (i) x += doubleSep;
      rules.push(x + (arrayPackage ? ruleWidth / 2 : 0));
      if (arrayPackage) x += ruleWidth;
    }
  }
  for (const column of columns) {
    bars(column.leftRuleCount ?? Number(column.leftRule));
    if (!column.tightLeft) x += columnSep;
    column.x = x;
    x += column.width;
    if (!column.tightRight) x += columnSep;
    bars(column.rightRuleCount ?? Number(column.rightRule));
  }
  return { width: x - origin, rules };
}

function placeRows(rows, origin, arrayPackage) {
  let y = origin;
  const rules = [];
  function lines(count) {
    for (let i = 0; i < count; i++) {
      // \@xhline cancels one rule thickness between consecutive lines.
      if (i) y -= doubleSep - (arrayPackage ? 0 : ruleWidth);
      rules.push(y - ruleWidth / 2);
      y -= ruleWidth;
    }
  }
  for (const row of rows) {
    lines(row.rulesBefore);
    row.baseline = y - row.height;
    y = row.baseline - row.depth - row.skip;
    lines(row.rulesAfter);
  }
  return { height: origin - y, rules };
}

function paintText(items, box, x, row, anchor, subtype = "tabular-text") {
  if (!box.text) return;
  const center = row.baseline + (row.height - row.depth) / 2;
  items.push(createTextShape(box.text, x, tabularCellCenterY(box, row.baseline, center),
    tabularTextStyle(), { subtype, svgTextAnchor: anchor, svgTextX: x, font: createFontSpec() }));
}

function placeCell(items, { column, boxes, width }, row, translateItems) {
  const offset = column.align === "l" ? 0 : column.align === "r" ? 1 : .5;
  let x = column.x + (column.width - width) * offset;
  for (const box of boxes) {
    if (box.picture) {
      const { items: paint, bounds, baseline } = box.picture;
      translateItems(paint, x - bounds.minX, row.baseline - baseline);
      items.push(...paint);
    } else if (box.alignment) {
      const join = column.x + column.leading;
      paintText(items, box.left, join, row, "end", "tabular-" + box.alignment + "-leading");
      paintText(items, box.right, join, row, "start", "tabular-" + box.alignment + "-trailing");
    } else if (box.text) {
      const anchor = offset === 0 ? "start" : offset === 1 ? "end" : "middle";
      paintText(items, box, x + box.width * offset, row, anchor);
    }
    x += box.width;
  }
}

export function appendTabularPictureLayout(ir, layout, pictures, { x, y, arrayPackage, translateItems }) {
  const columns = layout.columns.map(spec => ({ ...spec, width: 0, leading: 0, trailing: 0 }));
  const rows = measureRows(layout, columns, pictures);
  const { width, rules: vertical } = placeColumns(columns, x, arrayPackage);
  const { height, rules: horizontal } = placeRows(rows, y, arrayPackage);

  // TeX crops the alignment box, including glue and struts, not the ink
  // at the ends of a rule. Keep only that box in the layout bounds.
  ir.backgroundItems.push(createBoundingBoxShape([
    moveToCommand({ x, y }), lineToCommand({ x: x + width, y }),
    lineToCommand({ x: x + width, y: y - height }), lineToCommand({ x, y: y - height }),
    closePathCommand()
  ], { subtype: "tabular-layout-bounds" }));
  function rule(start, end, subtype) {
    ir.backgroundItems.push(createPathShape([moveToCommand(start), lineToCommand(end)],
      { stroke: "black", fill: "none", lineWidth: lineWidthFromPt(.4) },
      { subtype, includeStrokeBounds: false }));
  }
  for (const cy of horizontal) rule({ x, y: cy }, { x: x + width, y: cy }, "tabular-hline");
  for (const cx of vertical) rule({ x: cx, y }, { x: cx, y: y - height }, "tabular-vrule");
  for (const row of rows) {
    for (const cell of row.cells) placeCell(ir.items, cell, row, translateItems);
  }
}

function tabularTextStyle() {
  return {
    stroke: "none",
    fill: "black",
    textFill: "black",
    lineWidth: lineWidthFromPt(0.4),
    fontScale: 1,
    fontSizeBaseScale: 1,
    fontFamily: TIKZ_FONT_FAMILY
  };
}
