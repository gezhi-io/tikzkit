import { parseOptions, splitTopLevel } from "../engine/options.js";
import { axisNumber } from "./coordinates.js";

export const PGFPLOTS_DEFAULT_ENLARGE_LIMITS = 0.1;

// PGF replays these subkeys before sizing the axes. In particular "abs=3,
// upper" restricts the sides, whereas "upper,abs=3" enables both again.
export function numericLimitPadding(setting, explicitMin, explicitMax) {
  let lower = false, upper = false, relative = PGFPLOTS_DEFAULT_ENLARGE_LIMITS, absolute = null;
  const list = String(setting).trim().replace(/^\{([\s\S]*)\}$/, "$1");
  // @enlargelimits/rel and /abs enable both sides; /value and /abs value
  // change the magnitude only. Replay the keys in source order.
  for (const token of splitTopLevel(list, ",")) {
    for (const [key, value] of Object.entries(parseOptions(token))) {
      switch (key) {
        case "auto": lower = !explicitMin; upper = !explicitMax; break;
        case "true": lower = upper = true; break;
        case "false": case "off": case "none": lower = upper = false; break;
        case "lower": lower = true; upper = false; break;
        case "upper": lower = false; upper = true; break;
        case "rel": case "value":
          if (key === "rel") lower = upper = true;
          relative = axisNumber(value, NaN); absolute = null;
          break;
        case "abs": case "abs value":
          if (key === "abs") lower = upper = true;
          // Physical TeX dimensions belong to the later figure-sizing phase.
          absolute = axisNumber(value, NaN);
          break;
        default:
          lower = upper = true; relative = axisNumber(key, NaN); absolute = null;
      }
    }
  }
  return { lower, upper, relative, absolute };
}
