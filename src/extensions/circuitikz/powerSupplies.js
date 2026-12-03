import { moveToCommand, lineToCommand } from "../../engine/pathBuilder.js";
import { isSupplyKind, monopoleSettings, monopoleStep, monopolePen, scaleCm } from "./monopoles.js";
import { circuitikzSupplyArrow } from "./supplyArrow.js";

export function circuitikzSupplyGeometry(kind, options = {}, env = {}, box = {}) {
  if (!isSupplyKind(kind)) return null;
  const settings = monopoleSettings("power supplies", options, env);
  // Both shapes read vcc/width. The saved compass corner is three times
  // the *already rounded* half-width, independently of the painted tip.
  const step = monopoleStep("power supplies", settings, "monopoles/vcc/width", .2, env.variables);
  const halfWidth = scaleCm(step, .5), extent = 3 * halfWidth, direction = kind === "vcc" ? 1 : -1;
  const { width = 0, height = 0, depth = 0 } = box;
  const textAnchor = { x: scaleCm(width, -.5),
    y: direction * 2 * step + scaleCm(height, direction > 0 ? .5 : -1.5) };
  return { kind, direction, step, halfWidth, width: 2 * halfWidth, height: extent,
    textAnchor, textCenter: { x: textAnchor.x + width / 2, y: textAnchor.y + (height - depth) / 2 },
    surveyY: direction * (2 * step + 2 * height), surveyHalfWidth: scaleCm(width, .5),
    arrow: settings.keys["monopoles/" + kind + "/arrow"] ?? "legacy", thickness: settings.thickness };
}

export function circuitikzSupplyLocalAnchor(name, g) {
  if (!g) return null;
  const anchor = String(name ?? "center").trim();
  if (anchor === "text") return g.textAnchor;
  if (["", "center", "left", "right"].includes(anchor) || /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(anchor)) {
    return { x: 0, y: 0 };
  }
  const match = /^(?:(north|south)(?: (east|west))?|(east|west))$/.exec(anchor);
  if (!match) return null;
  const side = match[2] || match[3], y = g.direction * g.height;
  return { x: side === "east" ? g.halfWidth : side === "west" ? -g.halfWidth : 0,
    y: !match[1] ? scaleCm(y, .5) : match[1] === (g.direction > 0 ? "north" : "south") ? y : 0 };
}

export function circuitikzSupplyParts(g, options, env, style, frame, canvasScale) {
  const { base, lineWidth } = monopolePen(options, env, style);
  const y = factor => g.direction * scaleCm(g.step, factor);
  const stroke = { ...base, fill: "none", lineWidth };
  const path = (role, commands, pen) => ({ type: "path", subtype: "circuitikz-" + g.kind + role,
    supplyKind: g.kind, commands, style: pen });
  const parts = [];
  const markerEnd = g.arrow === "legacy" ? undefined : circuitikzSupplyArrow(g.arrow, {
    // scaledwidth uses the shape's coordinate transform, not the backend canvas transform.
    scaledWidthCm: g.step * Math.sqrt(Math.abs(frame.a * frame.d - frame.b * frame.c)) / canvasScale,
    canvasScale, variables: env.variables
  });
  // Legacy paints an open, heavier chevron, restores the wire pen, then
  // strokes the shaft. The configurable arrow instead belongs to the shaft.
  if (g.arrow === "legacy") parts.push(path("", [moveToCommand(-g.halfWidth, y(.8)),
    lineToCommand(0, y(1.5)), lineToCommand(g.halfWidth, y(.8))], { ...stroke, lineWidth: lineWidth * g.thickness }));
  parts.push(path("-lead", [moveToCommand(0, 0), lineToCommand(0, y(1.5))],
    markerEnd ? { ...stroke, markerEnd } : stroke));
  return parts;
}
