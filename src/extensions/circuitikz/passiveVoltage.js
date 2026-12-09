import { evaluateMath, parseDimension, substituteVariables } from "../../engine/math.js";
import { PGF_SP, pgfDimension, pgfFixedDivide } from "../../engine/pgf-fixed-point.js";
import { literalRegisterLengthCm } from "../../engine/units.js";
import { pgfDirectionDegreesSp, pgfNormalisedDirectionSp } from "../../pgf/normalisedDirection.js";

const SP_PER_CM = PGF_SP * 72.27 / 2.54;
const sp = cm => Math.round(cm * SP_PER_CM);
const cmPoint = p => ({ x: p.x / SP_PER_CM, y: p.y / SP_PER_CM });
const times = (factor, length) => Math.trunc(factor * length);
const blend = (a, b, t) => ({
  x: times(1 - t, a.x) + times(t, b.x), y: times(1 - t, a.y) + times(t, b.y)
});
const offset = (p, unit, dist) => ({
  x: p.x + times(unit.x / PGF_SP, dist), y: p.y + times(unit.y / PGF_SP, dist)
});

// TikZ calc rotates the displacement BEFORE normalizing it. On a very short
// lead the anchor can be behind the start, and a zero vector normalizes to +y.
function toward(p, target, dist, quarterTurn = 0) {
  const dx = target.x - p.x, dy = target.y - p.y;
  const unit = quarterTurn ? pgfNormalisedDirectionSp(-quarterTurn * dy, quarterTurn * dx)
    : pgfNormalisedDirectionSp(dx, dy);
  return offset(p, unit, dist);
}

function voltageAnchor(dx, dy, above) {
  const angle = Math.trunc((pgfDirectionDegreesSp(dx, dy) + 360) % 360);
  const quadrant = Math.floor((angle + 4) / 90) % 4;
  const cardinal = (angle + 4) % 90 < 9;
  const anchors = cardinal ? ["north", "west", "south", "east"]
    : ["north west", "south west", "south east", "north east"];
  return anchors[(quadrant + (above ? 2 : 0)) % 4];
}

/**
 * pgfcircvoltage.tex: ordinary American voltages on centered fixed passives,
 * without a canvas/shape transform. Inputs and returned points are cm, y up.
 * bodyLength and halfNormal are the actual drawn dimensions BEFORE border
 * margin. kind is the native bipole key (generic is the European rectangle).
 * legacy is the caller's RP/old direction flag; voltage dir overrides it.
 * Signs are in paint order, Vfrom/Vto in native exported-anchor order. If a
 * supplied end coincides with its body terminal to TeX precision, the caller's
 * rounded body dimensions don't determine the direction of the first move.
 */
export function passiveVoltageLayout({
  from, to, bodyLength, halfNormal, kind = "resistor", key = "v", legacy = false,
  keys = {}, variables = {}
} = {}) {
  if (!["resistor", "generic", "capacitor"].includes(kind) || !/^v[_^]?[<>]?$/.test(key) ||
      ![from?.x, from?.y, to?.x, to?.y, bodyLength, halfNormal].every(Number.isFinite) ||
      bodyLength < 0 || halfNormal < 0) return null;
  const start = { x: sp(from.x), y: sp(from.y) }, end = { x: sp(to.x), y: sp(to.y) };
  const dx = end.x - start.x, dy = end.y - start.y;
  if ((!dx && !dy) || [start.x, start.y, end.x, end.y, dx, dy].some(v => Math.abs(v) >= 16384 * PGF_SP) ||
      Math.abs(Math.hypot(dx, dy) - sp(bodyLength)) < .001 * PGF_SP) return null;

  const get = (key, fallback) => keys[key] ?? keys[key + "/.initial"] ?? fallback;
  const number = (value, fallback) => pgfDimension(evaluateMath(String(value ?? fallback), variables));
  const shape = key => get(`bipoles/${kind}/voltage/${key}`);
  const classKey = kind === "capacitor" ? "capacitors" : "resistors";
  const length = substituteVariables(String(get("bipoles/length", "1.4cm")), variables);
  const literal = literalRegisterLengthCm(length);
  const rlen = sp(Number.isFinite(literal) ? literal : parseDimension(length, variables));
  const scaled = times(number(get(classKey + "/scale"), 1), rlen);
  const divisor = number(get("current arrow scale"), 16);
  if (!(rlen > 0 && scaled >= 0 && divisor > 0)) return null;
  const step = pgfFixedDivide(rlen / PGF_SP, divisor) * PGF_SP;
  // The generic rectangle defines its own .4 key; setting the global .5
  // fallback cannot override it.
  const fraction = number(shape("distance from node") ?? (kind === "generic" ? .4 : get("voltage/distance from node")), .5);
  const shift = number(get("voltage/shift", keys["voltage shift"]), 0) + number(shape("additional shift"), 0);
  const gap = times(1 + shift, times(number(get("voltage/distance from line"), .08), scaled));
  const halfHeight = sp(halfNormal);
  const border = times(number(get("bipoles/border margin"), 1.1), halfHeight);
  const labelDistance = number(shape("american label distance") ?? get("voltage/american label distance"), 1.4);
  const labelShift = times(labelDistance - pgfDimension(1.4), halfHeight);
  if (![step, fraction, gap, border, labelShift].every(Number.isFinite)) return null;

  const mid = blend(start, end, .5), u = pgfNormalisedDirectionSp(dx, dy);
  const left = offset(mid, u, -sp(bodyLength / 2)), right = offset(mid, u, sp(bodyLength / 2));
  const flatFrom = blend(toward(start, left, step), left, fraction);
  const flatTo = blend(toward(end, right, step), right, fraction);
  const above = key.includes("^"), side = above ? 1 : -1;
  const first = cmPoint(toward(flatFrom, left, gap, side));
  const last = cmPoint(toward(flatTo, right, gap, -side));

  // The .90/.-90 anchor includes border margin. The extra label shift uses
  // bare half-height, and its rotation uses the line between the flat anchors.
  const top = offset(mid, { x: -side * u.y, y: side * u.x }, border);
  const flatMid = blend(flatFrom, flatTo, .5);
  const labelNormal = pgfNormalisedDirectionSp(-side * (flatMid.y - flatFrom.y), side * (flatMid.x - flatFrom.x));
  const Vlab = cmPoint(offset(offset(top, labelNormal, gap), labelNormal, labelShift));
  const anchor = voltageAnchor(dx, dy, above);
  const mode = keys["voltage dir"];
  const old = mode == null ? legacy : mode === "old" || mode === "RP";
  const backward = key.includes("<") || (!key.includes(">") && old);
  const plus = get("voltage/american plus", "$+$"), minus = get("voltage/american minus", "$\\vphantom{+}-$");
  const plusFirst = old === backward;
  return {
    Vfrom: backward ? last : first, Vto: backward ? first : last, Vlab, anchor,
    signs: keys["voltage/symbols"] === false ? [] :
      [{ point: first, text: plusFirst ? plus : minus }, { point: last, text: plusFirst ? minus : plus }]
  };
}
