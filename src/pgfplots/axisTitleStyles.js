import { pgfplotsAxisTitleActionKey } from "../engine/options.js";
import { pgfplotsCompatAtLeast, pgfplotsCompatLevel } from "./compat.js";

// "label style" appends to both per-axis styles. An unstarred upper
// line can replace just its own style; starred line keys only move ticks.
export function resolveAxisTitleStyle(options, axis, exterior = true) {
  const compat = pgfplotsCompatLevel(options);
  let mode = pgfplotsCompatAtLeast(compat, "1.3") ? "near" : "absolute";
  let modernLines = pgfplotsCompatAtLeast(compat, "1.8");
  const styles = [];
  function replace(next) {
    mode = next;
    styles.length = 0;
  }
  for (const [raw, value] of Object.entries(options)) {
    const key = pgfplotsAxisTitleActionKey(raw) ?? raw;
    if (key === "label style" || key === axis + "label style" || key === axis + " label style") {
      if (value !== true && value != null) styles.push(...(Array.isArray(value) ? value : [value]));
    } else if (exterior) {
      if (key === "compat/labels" || key === "compat") {
        modernLines = pgfplotsCompatAtLeast(value, "1.8");
        replace(pgfplotsCompatAtLeast(value, "1.3") ? "near" : "absolute");
      } else if (key === "compat/axis line style pre 1.8" || key === "compat/axis line style post 1.8") {
        modernLines = key.endsWith("post 1.8");
      } else if (key === axis + "label absolute") replace("absolute");
      else if (key === axis + "label near ticks") replace("near");
      else if (key === "axis lines" || key === `axis ${axis} line`) {
        const side = String(value).trim().toLowerCase();
        // pgfplots.code.tex:2764-2837,2874-2970. A lower-side line does
        // not reinstall a title style. A modern box does; an old box does not.
        if (side === "right" || (axis === "x" && side === "top")) replace(modernLines ? "near" : "absolute upper");
        else if (side === "box" && modernLines) replace("near");
      }
    }
  }
  return { style: styles.join(","), nearTicks: mode === "near", upperAbsolute: mode === "absolute upper" };
}
