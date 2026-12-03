import { parseDimension } from "../engine/math.js";
import { parseOptions } from "../engine/options.js";
import { parseTikzFontPatch } from "../tex/fontSpec.js";
import { layoutNativeText } from "../tex/textBox.js";
import { layoutNativeMath } from "../tex/mathBox.js";
import { isPgfplotsIntervalPlot } from "./intervalPlots.js";
import { pgfplotsRoleFontCommand } from "./fonts.js";
import { pgfplotsCompatAtLeast, pgfplotsCompatLevel } from "./compat.js";
import { isMiddleAxis } from "./geometry.js";
import { pgfplotsUsesNative2DText } from "./axisOptions.js";
import { axisRenderedTickLabels, axisTickLabelInnerSep, axisTickLabelStyleOptions, axisTickNumberFormat, normalizedTickAlignment, pgfplotsTickSides } from "./ticks.js";

// Maximum outward distance of simple native tick nodes on the audited frame
// and bar axes. An absent distance leaves complex tick layouts to the caller.
export function measuredTickTitleOffsets(axisModel) {
  const { options, ticks } = axisModel;
  const grouped = options["pgfplots bar category axis"];
  if (options["pgfplots 3d surface"] || !pgfplotsUsesNative2DText(options) || isMiddleAxis(options) ||
    !pgfplotsCompatAtLeast(pgfplotsCompatLevel(options), "1.3")) return {};
  const measured = {};
  for (const axis of ["x", "y"]) {
    const { both, labelSide } = pgfplotsTickSides(options, axis);
    const barLabels = (grouped || isPgfplotsIntervalPlot(options)) &&
      (options[`${axis}ticklabels`] || (grouped && !options[`pgfplots symbolic ${axis} labels`]));
    if (!options[`${axis}label`] || labelSide === "middle" || (both && labelSide !== "upper" && !barLabels) ||
      options[`extra ${axis} ticks`] !== undefined || options[`${axis} axis label offset`] !== undefined) continue;
    const labelStyle = [options["label style"], options[`${axis} label style`], options[`${axis}label style`]]
      .filter(Boolean).join(",");
    if (parseOptions(labelStyle).at !== undefined) continue;
    const style = axisTickLabelStyleOptions(options, axis);
    // Rotated, paragraph and explicitly anchored tick nodes need their full
    // projected shape; keep those on the existing path until separately audited.
    if (["rotate", "anchor", "shift", "xshift", "yshift", "text width", "align", "inner xsep", "inner ysep", "outer sep",
      "minimum width", "minimum height", "minimum size"].some(key => style[key] !== undefined)) continue;
    const fontCommand = pgfplotsRoleFontCommand("tick", options,
      style.font ?? options[`${axis}ticklabel font`] ?? options[`${axis} tick label font`] ?? options["axis tick label font"]);
    const font = parseTikzFontPatch(fontCommand);
    const labels = axisRenderedTickLabels(options, axis, options[`${axis}ticklabels`], ticks[axis].values,
      axisTickNumberFormat(options, axis), options[`${axis}ticklabel`]).filter(Boolean);
    if (!labels.length || ticks[axis].disabled) {
      measured[axis] = 0;
      continue;
    }
    const boxes = labels.map(text => {
      const math = String(text).match(/^\$([^$]+)\$$/);
      return math ? layoutNativeMath(math[1], { fontSizePt: font.sizePt, mathVersion: font.mathVersion,
        preferNativeMath: true }) : layoutNativeText(text, font);
    });
    if (boxes.some(box => !box)) continue;
    const texPtPerCm = 72.27 / 2.54;
    const innerSep = parseDimension(String(axisTickLabelInnerSep(options, axis) ?? "0.3333em"), {});
    const tickLength = parseDimension(String(options["major tick length"] || options.tickwidth || "0.15cm"), {});
    const alignment = normalizedTickAlignment(options, axis);
    const tickProjection = tickLength * (alignment === "outside" ? 1 : alignment === "center" ? 0.5 : 0);
    // PGFPlots measures the far edge of each tick node's path for `ticklabel cs`
    // (pgfplotsticks.code.tex:460-496). The near anchor contributes one outer
    // sep (half the default .4pt node line width), not a second far-side sep.
    const extent = Math.max(...boxes.map(box => axis === "y" ? box.width : box.height + box.depth)) /
      texPtPerCm + 2 * innerSep + parseDimension("0.2pt", {});
    const offset = Number(options[`${axis} axis tick label distance`] !== undefined
      ? parseDimension(String(options[`${axis} axis tick label distance`]), {}) : tickProjection) + extent;
    measured[axis] = offset;
  }
  return measured;
}
