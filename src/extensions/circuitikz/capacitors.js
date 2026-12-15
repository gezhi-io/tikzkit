import { roundNumber, roundPoint } from "../../engine/math.js";
import { tikzBoolean } from "../../engine/options.js";
import { PGF_SP, pgfDimension, pgfFixedMultiply } from "../../engine/pgf-fixed-point.js";
import { bipoleCompassAnchors, bipoleFrame, bipoleRegisters, scaledRegister } from "./bipoleGeometry.js";
import { fixedBipoleClass } from "./settings.js";
import { modifierArrowItems } from "./wiperArrow.js";

export function fixedCapacitorSettings(keys, variables, shapeScale) {
  const { rlen, number, thickness, fill } = fixedBipoleClass("capacitors", keys, variables, shapeScale);
  return { gap: rlen * number("bipoles/capacitor/width", .2),
    height: rlen * number("bipoles/capacitor/height", .6), thickness, fill };
}

export function fixedCapacitorItems({start, end}, normal, settings, style, fill) {
  // pgfcircdeclarebipolescaled gives the wires and the plate strokes the
  // same left/right anchors. Do not shrink the component on a short wire.
  const offset = (p, sign) => roundPoint({
    x: p.x + sign * normal.x * settings.height / 2,
    y: p.y + sign * normal.y * settings.height / 2
  });
  return plateItems([offset(start, 1), offset(start, -1), offset(end, 1), offset(end, -1)],
    settings, style, fill, "circuitikz-capacitor");
}

function plateItems([a, b, c, d], settings, style, fill, subtype) {
  const move = p => ({ type: "moveTo", ...p });
  const line = p => ({ type: "lineTo", ...p });
  const body = { type: "path", paintAfterPath: true };
  const items = [];
  // A cleared TikZ fill falls back to the component class in pgf@circ@maybefill.
  const localFill = fill ?? style.fill;
  const ink = localFill && localFill !== "none" ? localFill : settings.fill;
  if (ink !== "none") items.push({
    ...body, subtype: subtype + "-fill",
    style: { fill: ink, stroke: "none", markerStart: undefined, markerEnd: undefined },
    commands: [move(a), line(b), line(d), line(c), { type: "closePath" }]
  });
  items.push({
    ...body, subtype,
    plateGap: roundNumber(settings.gap), plateSpan: roundNumber(settings.height),
    style: { fill: "none", stroke: style.stroke || "black", lineWidth: roundNumber(style.lineWidth * settings.thickness),
      markerStart: undefined, markerEnd: undefined },
    commands: [move(a), line(b), move(c), line(d)]
  });
  return items;
}

export function variableCapacitor(geometry, context) {
  const { keys, variables, shapeScale, inverted, mirrored, style } = context;
  const { cm, scaledRlen, scale, rlenSp, number, thickness, fill } =
    bipoleRegisters("capacitors", keys, variables, shapeScale);
  const width = number("bipoles/vcapacitor/width", .2);
  const height = number("bipoles/vcapacitor/height", .6);
  const tunable = number("bipoles/vcapacitor/tunable width", 3);
  const rightSp = Math.trunc(scaledRegister(width, scaledRlen) / 2);
  const right = cm(rightSp), up = cm(Math.trunc(scaledRegister(height, scaledRlen) / 2));
  const { point } = bipoleFrame(geometry, inverted, mirrored);
  const compass = bipoleCompassAnchors(point, geometry.mid, right, up, up);
  const subtype = "circuitikz-variable-capacitor";
  const items = plateItems([compass.nw, compass.sw, compass.ne, compass.se],
    { thickness, fill, gap: 2 * right, height: 2 * up }, style, context.fill, subtype);

  // pgfcircbipoles.tex saves tunablewidth as a PGF math expression, but
  // paints the arrow using a multiple of the already halved plate gap.
  const saved = [tunable, width, .5, scale, rlenSp / PGF_SP].map(pgfDimension).reduce(pgfFixedMultiply);
  const step = cm(scaledRegister(tunable, rightSp));
  const reach = Number.isFinite(saved) ? cm(saved * PGF_SP) : step;
  const wiper = point(-reach, -up), tip = point(reach, up);
  // The pre-1.3.3 direction switch reflects only the ink, never the anchors.
  const modern = tikzBoolean(keys["bipoles/fix tunable direction"] ?? true);
  const arrow = modifierArrowItems(point(-step, modern ? -up : up), point(step, modern ? up : -up), {
    color: context.color, headFill: context.headFill, canvasScale: context.canvasScale,
    bodyFactor: thickness, modifierFactor: number("capacitors/modifier thickness", 1),
    startTip: keys["tunable start arrow"], endTip: keys["tunable end arrow"], join: "miter"
  }, style, subtype + "-arrow");
  arrow[0].direction = modern ? "bottom-left-to-top-right" : "top-left-to-bottom-right";
  return { items: [...items, ...arrow], bodyLength: 2 * right, nodeShape: "circuitikzVariableCapacitor",
    labelHalfNormal: { positive: up, negative: up }, anchors: { ...compass, wiper, W: wiper, tip } };
}
