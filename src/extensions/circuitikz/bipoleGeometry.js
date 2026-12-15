import { roundPoint, substituteVariables } from "../../engine/math.js";
import { PGF_SP, pgfDimension } from "../../engine/pgf-fixed-point.js";
import { literalRegisterLengthCm } from "../../engine/units.js";
import { pgfNormalisedDirectionSp } from "../../pgf/normalisedDirection.js";
import { fixedBipoleClass } from "./settings.js";

export const SP_PER_CM = PGF_SP * 72.27 / 2.54;
export const toSp = cm => Math.sign(cm) * Math.round(Math.abs(cm) * SP_PER_CM);
export const scaledRegister = (factor, sp) => Math.trunc(pgfDimension(factor) * sp);

// pgfcircdeclarebipolescaled saves dimensions in integer TeX registers.
// The class scale acts on Rlen before the individual width/height factors;
// transform shape only applies when placing a saved point on the canvas.
export function bipoleRegisters(name, keys, variables, shapeScale = 1) {
  const { rlen, unscaledRlen, number, thickness, fill } = fixedBipoleClass(name, keys, variables);
  const raw = substituteVariables(String(keys["bipoles/length"] ?? "1.4cm"), variables);
  const literal = literalRegisterLengthCm(raw);
  const scale = number(name + "/scale", 1);
  const exact = Number.isFinite(literal) && literal >= 0;
  const rlenSp = toSp(exact ? literal : unscaledRlen);
  const scaledRlen = exact ? scaledRegister(scale, rlenSp) : toSp(rlen);
  const cm = sp => sp * shapeScale / SP_PER_CM;
  return { cm, rlenSp, scale, scaledRlen, number, thickness, fill };
}

export function bipoleFrame({ mid, u: direction, length = 1, localDelta }, inverted, mirrored) {
  // pgfcircpath.tex rotates the shape by the PGF angle of the two named ends.
  const dx = toSp(localDelta?.x ?? direction.x * length), dy = toSp(localDelta?.y ?? direction.y * length);
  const dir = pgfNormalisedDirectionSp(dx, dy);
  const u = { x: dir.x / PGF_SP, y: dir.y / PGF_SP };
  const n = { x: -u.y, y: u.x };
  function point(x, y) {
    if (inverted) x = -x;
    if (mirrored) y = -y;
    return roundPoint({ x: mid.x + x * u.x + y * n.x, y: mid.y + x * u.y + y * n.y });
  }
  return { mid, u, n, point };
}

export function bipoleCompassAnchors(point, center, right, up, down) {
  const n = point(0, up), s = point(0, -down), e = point(right, 0), w = point(-right, 0);
  const ne = point(right, up), nw = point(-right, up), se = point(right, -down), sw = point(-right, -down);
  // pgfcirc.defines.tex: compass names are local, including a=east and b=west.
  return { center, n, north: n, above: n, s, south: s, below: s,
      e, east: e, right: e, a: e, w, west: w, left: w, b: w,
      ne, "north east": ne, nw, "north west": nw, se, "south east": se, sw, "south west": sw };
}
