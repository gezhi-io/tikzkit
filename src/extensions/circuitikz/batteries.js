import { roundNumber, roundPoint } from "../../engine/math.js";
import { lineWidthFromPt } from "../../tikz/metrics.js";
import { fixedBipoleClass } from "./settings.js";

export function fixedBatteryPolarity(keys = {}) {
  return keys["voltage dir"] != null ? ["RP", "EF"].includes(keys["voltage dir"])
    : Boolean(keys.RPvoltages || keys.packageOptions?.EFvoltages !== undefined);
}

export function batterySettings(kind, keys, variables, shapeScale) {
  const { rlen, number, thickness } = fixedBipoleClass("batteries", keys, variables, shapeScale);
  const prefix = "bipoles/" + kind + "/";
  return { kind, bodyLength: rlen * number(prefix + "width", .3),
    halfNormal: rlen * number(prefix + "height", .6) / 2, thickness, fixed: fixedBatteryPolarity(keys) };
}

export function batteryItems({ mid, u, n }, { kind, bodyLength, halfNormal, thickness, fixed }, style, inverted, mirrored) {
  const point = (along, normal) => {
    if (inverted) along = -along;
    if (mirrored) normal = -normal;
    return roundPoint({ x: mid.x + u.x * along + n.x * normal, y: mid.y + u.y * along + n.y * normal });
  };
  const wire = style.lineWidth ?? lineWidthFromPt(.4);
  const { stroke, lineCap, lineJoin, dashArray, dashLineCap, strokeOpacity, opacity } = style;
  const segment = (type, a, b, width) => ({
    type: "path", subtype: "circuitikz-battery-" + type, batteryKind: kind, paintAfterPath: true,
    style: { stroke, fill: "none", lineCap, lineJoin, dashArray, dashLineCap, strokeOpacity, opacity, lineWidth: roundNumber(width) },
    commands: [{ type: "moveTo", ...a }, { type: "lineTo", ...b }]
  });
  const plate = (along, long) => {
    const h = long ? halfNormal : halfNormal / 2;
    const width = wire * thickness * (kind === "battery2" && !long ? 3 : 1);
    return { ...segment("plate", point(along, h), point(along, -h), width), plate: long ? "long" : "short" };
  };
  // The four-plate shape divides the full width by six. The other two
  // draw wire-width stubs to .33 of each half-width before changing pens.
  const end = bodyLength / 2;
  if (kind === "battery") return [-end, -bodyLength / 6, bodyLength / 6, end]
    .map((x, i) => plate(x, (i % 2 === 0) !== fixed));
  const q = .33 * end;
  const stub = sign => segment("connector", point(sign * q, 0), point(sign * end, 0), wire);
  const positive = fixed ? q : -q;
  return [stub(1), stub(-1), plate(positive, true), plate(-positive, false)];
}
