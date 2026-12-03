import { isColorToken, normalizeColor } from "../../engine/colors.js";
import { substituteVariables } from "../../engine/math.js";
import { findTopLevel, parseArrowTipSpec, splitTopLevel, stripOuterBraces, stripTexComments } from "../../engine/options.js";
import { pgfPointExpressionCm, TIKZ_UNIT } from "../../engine/units.js";
import { scalePointedMetaArrow } from "../../tikz/metrics.js";

const cmPerPt = 2.54 / 72.27;

// scaledWidthCm is the saved \scaledwidth (class scale and sqrt(abs(det))
// included), before the backend canvas transform. Marker metrics are in scene
// style units, just like the lead's pen; path coordinates themselves are cm.
export function circuitikzSupplyArrow(raw, { scaledWidthCm, canvasScale = 1, variables = {} } = {}) {
  if (typeof raw !== "string" || !Number.isFinite(canvasScale) || canvasScale <= 0) return undefined;
  const text = stripOuterBraces(stripTexComments(raw));
  const match = /^(Stealth|Latex|Triangle)\s*(?:\[([^[\]]*)\])?$/u.exec(text);
  if (!match) return undefined; // Includes empty, legacy, unknown names and tip sequences.

  const tip = parseArrowTipSpec(match[1]);
  const env = { variables: { ...variables, scaledwidth: Number.isFinite(scaledWidthCm)
    ? (scaledWidthCm / cmPerPt) + "pt" : "\\scaledwidth" } };
  let stroke, fill, open = false;
  for (const entry of splitTopLevel(match[2] ?? "")) {
    const eq = findTopLevel(entry, "=");
    const key = eq < 0 ? entry : entry.slice(0, eq).trim();
    const value = eq < 0 ? undefined : stripOuterBraces(entry.slice(eq + 1));
    if (key === "width" || key === "length") {
      if (!value) return undefined;
      const size = pgfPointExpressionCm(value, env) * TIKZ_UNIT;
      if (!Number.isFinite(size) || size <= 0) return undefined;
      tip[key] = size;
      tip[key + "Spec"] = { dimension: size, lineWidthFactor: 0, outerFactor: 0 };
      tip[key === "width" ? "customWidth" : "customLength"] = true;
    } else if (key === "open" && eq < 0) {
      open = true;
    } else if (key === "fill" && (!value || value === "none")) {
      // PGF's empty fill closes the tip again, retaining any explicit fill ink.
      open = value === "none";
    } else {
      if (eq >= 0 && key !== "fill" && key !== "color") return undefined;
      const ink = stripOuterBraces(substituteVariables(value ?? key, variables));
      if (!isColorToken(ink) || ink === "none") return undefined;
      if (key === "fill") {
        fill = normalizeColor(ink);
        open = false;
      } else stroke = normalizeColor(ink);
    }
  }

  if (stroke !== undefined) tip.stroke = stroke;
  if (open) tip.open = true;
  tip.fill = open ? "none" : fill ?? stroke ?? "context-stroke";
  return scalePointedMetaArrow(tip, canvasScale);
}
