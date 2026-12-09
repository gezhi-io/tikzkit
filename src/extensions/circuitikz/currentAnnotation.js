import { evaluateMath, parseDimension, roundPoint } from "../../engine/math.js";
import { annotationAnchor, currarrowHead } from "./sourceVoltage.js";

export function currentAnnotation(key, geometry, from, to, contacts, keys, variables, scale, style, defaults) {
  // pgfcirccurrent.tex: the order of the two suffixes selects the lead;
  // '<' reverses the symbol, not the interpolation along that lead.
  const suffix = key.slice(1);
  const before = suffix.length === 2 ? /^[<>]/.test(suffix)
    : (suffix === "<" && !defaults.oldDirection) || defaults.before;
  const backward = /[<>]/.test(suffix) ? suffix.includes("<") : defaults.before;
  const below = /[_^]/.test(suffix) ? suffix.includes("_") : defaults.below;
  const a = contacts && !before ? contacts.end : from;
  const b = contacts && before ? contacts.start : to;
  const distance = evaluateMath(String(keys["current/distance"] ?? ".5"), variables);
  const t = Number.isFinite(distance) ? distance : .5;
  const point = roundPoint({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const length = parseDimension(String(keys["bipoles/length"] ?? "1.4cm"), variables);
  const divisor = Math.trunc(evaluateMath(String(keys["current arrow scale"] ?? 16), variables));
  const step = (Number.isFinite(length) ? length : 1.4) * scale / (divisor > 0 ? divisor : 16);
  const { u, n } = geometry;
  const direction = backward ? { x: -u.x, y: -u.y } : u;
  const tip = roundPoint({ x: point.x + step * direction.x, y: point.y + step * direction.y });
  // currarrow declares named compass anchors but no border routine. Its
  // numeric +90/-90 anchor therefore resolves to center, not "north"/"south".
  return { point, anchor: annotationAnchor(u, below ? { x: -n.x, y: -n.y } : n),
    head: keys["current/symbols"] === false ? null : currarrowHead(tip, direction, step,
      { stroke: style.stroke || "black", lineWidth: style.lineWidth, lineJoin: "miter" }, "circuitikz-current-arrow") };
}
