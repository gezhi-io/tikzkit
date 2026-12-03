import { createPathBuilder } from "../../engine/pathBuilder.js";
import { TIKZ_UNIT } from "../../engine/units.js";
import { legacyAntennaKinds, monopoleComponentStroke, monopolePen, monopoleSettings, monopoleStep, scaleCm } from "./monopoles.js";

export function legacyAntennaGeometry(kind, options = {}, env = {}, box = {}) {
  if (!legacyAntennaKinds.has(kind)) return null;
  const settings = monopoleSettings("RF", options, env);
  const stepFor = shape => monopoleStep("RF", settings, "monopoles/" + shape + "/width", .25, env.variables);
  // All three save (s,4s) using monopoles/antenna/width. The label
  // uses that corner, not the north east compass anchor.
  const savedStep = stepFor("antenna"), tailed = kind !== "antenna";
  const label = "monopoles/" + kind + "/label/";
  const textAnchor = { x: scaleCm(savedStep, settings.factor(label + "xanchor", .4)),
    y: scaleCm(4 * savedStep, settings.factor(label + "yanchor", .75)) };
  const { width = 0, height = 0, depth = 0 } = box;
  return { kind, savedStep, paintStep: tailed ? stepFor(kind) : savedStep,
    width: (tailed ? 5 : 2) * savedStep, height: 6 * savedStep, textAnchor,
    textCenter: { x: textAnchor.x + width / 2, y: textAnchor.y + (height - depth) / 2 },
    thickness: settings.thickness, componentColor: settings.componentColor };
}

export function legacyAntennaLocalAnchor(name, g) {
  if (!g || !legacyAntennaKinds.has(g.kind)) return null;
  const anchor = String(name ?? "center").trim();
  if (anchor === "text") return g.textAnchor;
  if (!anchor || anchor === "center" || /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(anchor)) return { x: 0, y: 0 };
  const match = /^(?:(north|south)(?: (east|west))?|(east|west))$/.exec(anchor);
  if (!match) return null;
  const [west, middle, east] = g.kind === "antenna" ? [-1, 0, 1] : [0, 2, 5];
  const side = match[2] || match[3], x = side === "west" ? west : side === "east" ? east : middle;
  const y = match[1] === "north" ? 6 : match[1] === "south" ? 0 : 3;
  return { x: scaleCm(g.savedStep, x), y: scaleCm(g.savedStep, y) };
}

function wavePath(step, tx) {
  const path = createPathBuilder();
  for (let i = 0; i < 5; i++) {
    const r = tx ? 2 + .5 * i : 4 - .5 * i;
    const x = scaleCm(step, (tx ? 5.5 : 6) + .5 * i), y = scaleCm(step, 5 + r / 2);
    const radius = scaleCm(step, r), endY = y - 2 * scaleCm(radius, .5);
    // pgfpatharc: 30 to -30 (TX), 150 to 210 (RX). PGF's 4/3*tan(15)
    // is .35722; PGF rounds the handle before projecting onto the tangent.
    const handle = scaleCm(radius, .35722), dy = scaleCm(handle, .86603);
    const cx = x + (tx ? 1 : -1) * scaleCm(handle, .5);
    path.moveTo(x, y).curveTo(cx, y - dy, cx, endY + dy, x, endY);
  }
  return path;
}

export function legacyAntennaParts(g, options = {}, env = {}, style = {}, _frame, canvasScale = 1) {
  if (!g || !legacyAntennaKinds.has(g.kind)) return [];
  const { base, lineWidth } = monopolePen(options, env, style);
  // The supplied scene pen includes the backend canvas scale; the fallback
  // option pen does not. The node frame is applied to the finished paths.
  const canvasPen = style.lineWidth ?? lineWidth * canvasScale;
  const halfPen = scaleCm(canvasPen / (TIKZ_UNIT * canvasScale), .5);
  const wirePen = { ...base, lineWidth: canvasPen, fill: "none" };
  const bodyPen = { ...wirePen, lineWidth: canvasPen * g.thickness, stroke: monopoleComponentStroke(g, base.stroke, env) };
  const part = (suffix, path, pen) => ({ type: "path", subtype: "circuitikz-" + g.kind + suffix,
    antennaKind: g.kind, commands: path.build(), style: pen });
  const s = g.paintStep, tailed = g.kind !== "antenna";
  const tail = tailed ? 4 * s : 0, mast = tail - halfPen, top = 6 * s;
  const lead = createPathBuilder();
  if (tailed) lead.moveTo(0, 0).lineTo(tail, 0);
  lead.moveTo(mast, 0).lineTo(mast, top);
  const triangle = createPathBuilder().moveTo(mast, top).lineTo(mast + s, top)
    .lineTo(mast, 4 * s).lineTo(mast - s, top).lineTo(mast, top);
  const parts = [part("-lead", lead, wirePen), part("", triangle, bodyPen)];
  if (tailed) parts.push(part("-waves", wavePath(s, g.kind === "txantenna"), wirePen));
  return parts;
}
