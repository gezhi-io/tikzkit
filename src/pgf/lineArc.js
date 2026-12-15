import { PGF_SP } from "../engine/pgf-fixed-point.js";
import { pgfCos } from "../engine/safe-expression.js";
import { pgfDirectionDegreesSp } from "./normalisedDirection.js";

const SP_PER_CM = PGF_SP * 72.27 / 2.54;
const normalize = degrees => (degrees % 360 + 360) % 360;

// pgfmathcalc.code.tex: pgfmathpointintersectionoflineandarc. PGF bisects
// the selected arc, keeping the closest direction *visited*. In particular
// a candidate just below zero can compare as 359 degrees, not -1 degree.
// A quadratic ray/ellipse intersection would lose that distinction.
export function pgfLineArcPoint(origin, direction, center, radii, start, end) {
  if (!(0 <= start && start < end && end <= 360)) return null;
  const adjustment = normalize(end) < normalize(start) ? 180 : 0;
  const target = normalize(direction + adjustment);
  let lo = Math.round(start * PGF_SP);
  let hi = Math.round(end * PGF_SP);
  let closest = null;
  let error = Infinity;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    const angle = mid / PGF_SP;
    const point = {
      x: center.x + radii.x * pgfCos(angle),
      y: center.y + radii.y * pgfCos(angle - 90)
    };
    const dx = Math.round((point.x - origin.x) * SP_PER_CM);
    const dy = Math.round((point.y - origin.y) * SP_PER_CM);
    let bearing = normalize(pgfDirectionDegreesSp(dx, dy) + adjustment);
    if (target > 335 && bearing < 45) bearing += 360;
    const difference = Math.abs(target - bearing);
    if (difference < error) {
      closest = point;
      error = difference;
    }
    if (difference === 0) break;
    if (bearing > target) hi = mid;
    else lo = mid;
  }
  return closest;
}
