import { evaluateMath, parseDimension } from "../../engine/math.js";
import { TIKZ_UNIT } from "../../tikz/metrics.js";
import { currarrowHead } from "./sourceVoltage.js";

export function mosfetNodeSettings(kind, keys, variables, scale) {
  const number = (key, fallback) => {
    if (keys[key] == null || keys[key] === "none") return fallback;
    const n = evaluateMath(String(keys[key]), variables);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const shape = (key, fallback) => number(`tripoles/${kind}/${key}`, fallback);
  const length = parseDimension(String(keys["bipoles/length"] ?? "1.4cm"), variables);
  const rlen = (Number.isFinite(length) && length >= 0 ? length : 1.4) * scale;
  const body = number("transistors/scale", 1) * rlen;
  // pgfcirctripoles scales the body, but the gate dot and currarrow use plain Rlen.
  return {
    width: body * shape("width", .7), height: body * shape("height", 1.1),
    baseWidth: shape("base width", .5), baseHeight: shape("base height", .5),
    gateWidth: shape("gate width", .62), gateHeight: shape("gate height", .35),
    arrowPos: shape("arrow pos", kind === "pmos" ? .4 : .6),
    arrowStep: rlen / (number("current arrow scale", 16) || 16),
    radius: rlen * number("nodes width", .04),
    thickness: number("transistors/thickness", number("tripoles/thickness", 2))
  };
}

export function mosfetTerminals({ width, height }, kind) {
  const drain = { x: 0, y: (kind === "pmos" ? -1 : 1) * height / 2 };
  const source = { x: 0, y: -drain.y };
  const gate = { x: -width, y: 0 };
  return { G: gate, GATE: gate, B: gate, BASE: gate, D: drain, DRAIN: drain, S: source, SOURCE: source };
}

export function mosfetNodeGeometry(item) {
  const { mosfetKind: kind = "nmos", mosfetArrows, mosfetNoCircle } = item.shapeData || {};
  const s = item.shapeData?.mosfetSettings ?? mosfetNodeSettings(kind, {}, {}, 1);
  const { G, D, S } = mosfetTerminals(item, kind);
  const top = Math.max(D.y, S.y), bottom = -top;
  const baseX = G.x * s.baseWidth, gateX = G.x * s.gateWidth;
  const gateY = top * s.gateHeight, baseY = top * s.baseHeight;
  const halfPen = item.style.lineWidth / (2 * TIKZ_UNIT);
  const move = (x, y) => ({ type: "moveTo", x, y });
  const line = (x, y) => ({ type: "lineTo", x, y });
  const leads = [move(0, top + halfPen), line(0, gateY), line(baseX, gateY),
    move(baseX, -gateY), line(0, -gateY), line(0, bottom - halfPen),
    move(gateX, 0), line(G.x - halfPen, 0)];
  const plates = [move(baseX, baseY), line(baseX, -baseY), move(gateX, gateY), line(gateX, -gateY)];
  const direction = kind === "pmos" ? -1 : 1;
  const centerX = gateX * (direction > 0 ? 1 - s.arrowPos : s.arrowPos);
  const arrow = mosfetArrows ? currarrowHead(
    { x: centerX + direction * s.arrowStep, y: -direction * gateY }, { x: direction, y: 0 },
    s.arrowStep, item.style, "circuitikz-mosfet-arrow").commands : [];
  const circle = kind === "pmos" && !mosfetNoCircle ? { x: gateX - s.radius, y: 0, r: s.radius } : null;

  // PGF surveys each stroked path separately. Its origin is the D/S spine,
  // not the midpoint of a rectangular node box.
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  function include(x, y, pad) {
    bounds.minX = Math.min(bounds.minX, x - pad); bounds.maxX = Math.max(bounds.maxX, x + pad);
    bounds.minY = Math.min(bounds.minY, y - pad); bounds.maxY = Math.max(bounds.maxY, y + pad);
  }
  for (const p of [...leads, ...arrow]) if (p.type !== "closePath") include(p.x, p.y, halfPen);
  for (const p of plates) include(p.x, p.y, halfPen * s.thickness);
  if (circle) include(circle.x, circle.y, circle.r + halfPen);
  return { leads, plates, arrow, circle, bounds, thickness: s.thickness };
}
