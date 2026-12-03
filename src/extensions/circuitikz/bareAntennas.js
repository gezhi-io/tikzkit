import { closePathCommand, createPathBuilder, lineToCommand, moveToCommand } from "../../engine/pathBuilder.js";
import { bareAntennaKinds, monopoleBodyFill, monopoleComponentStroke, monopolePen, monopoleSettings,
  monopoleStep, scaleCm } from "./monopoles.js";

const label = "monopoles/bareantenna/label/";

export function bareAntennaGeometry(kind, options = {}, env = {}, box = {}) {
  if (!bareAntennaKinds.has(kind)) return null;
  const settings = monopoleSettings("RF", options, env);
  const length = (key, fallback) => monopoleStep("RF", settings, "monopoles/" + key, fallback, env.variables);
  const din = kind === "dinantenna", tx = kind === "bareTXantenna";
  const halfWidth = din ? length("dinantenna/width", .2) : length("bareantenna/width", .25);
  const height = din ? length("dinantenna/height", .6) : 2 * halfWidth;
  const { width: wd = 0, height: ht = 0, depth: dp = 0 } = box;
  const x = din ? halfWidth : scaleCm(halfWidth, settings.factor(label + "xanchor", 1));
  const y = scaleCm(height, din ? .5 : settings.factor(label + "yanchor", .5));
  const textAnchor = { x: tx ? -x - wd : x, y: y + scaleCm(dp, .5) - scaleCm(ht, .5) };
  return { kind, halfWidth, width: 2 * halfWidth, height, textAnchor,
    textCenter: { x: textAnchor.x + wd / 2, y: textAnchor.y + (ht - dp) / 2 },
    waves: tx || kind === "bareRXantenna" ? { x: scaleCm(halfWidth, tx ? 4.2 : -4.2), y: halfWidth } : null };
}

export function bareAntennaLocalAnchor(name, g) {
  if (!g) return null;
  const anchor = String(name ?? "center").trim(), w = g.halfWidth, h = g.height;
  // None of the four PGF shapes declares an anchorborder: angle lookups use center.
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(anchor)) return { x: 0, y: 0 };
  switch (anchor) {
    case "": case "center": case "bottom": case "south": return { x: 0, y: 0 };
    case "top": case "north": return { x: 0, y: h };
    case "left": case "west": return { x: -w || 0, y: scaleCm(h, .5) };
    case "right": case "east": return { x: w, y: scaleCm(h, .5) };
    case "north west": return { x: -w || 0, y: h };
    case "north east": return { x: w, y: h };
    case "south west": return { x: -w || 0, y: 0 };
    case "south east": return { x: w, y: 0 };
    case "text": return g.textAnchor;
    case "waves": return g.waves;
    default: return null;
  }
}

// pgf@circ@antennawaves clips the *stroke* of six full circles. RX translates
// this same right-facing clip and path, independently of its saved waves anchor.
function antennaWaves(kind, step) {
  const x = kind === "bareRXantenna" ? scaleCm(step, -5.2) : 0, y = step;
  const end = x + scaleCm(step, 4.2);
  const clipCommands = [moveToCommand(x, y), lineToCommand(end, 3 * step), lineToCommand(end, -step), closePathCommand()];
  const halfStep = scaleCm(step, .5), path = createPathBuilder();
  for (let n = 8; n > 2; n--) {
    const r = n * halfStep, k = scaleCm(r, .55228475);
    path.moveTo(x + r, y)
      .curveTo(x + r, y + k, x + k, y + r, x, y + r)
      .curveTo(x - k, y + r, x - r, y + k, x - r, y)
      .curveTo(x - r, y - k, x - k, y - r, x, y - r)
      .curveTo(x + k, y - r, x + r, y - k, x + r, y).closePath();
  }
  return { commands: path.build(), clipCommands };
}

export function bareAntennaParts(g, options = {}, env = {}, style = {}) {
  if (!g || !bareAntennaKinds.has(g.kind)) return [];
  const { kind, halfWidth: w, height: h } = g, settings = monopoleSettings("RF", options, env);
  const { base, lineWidth, resolvePen } = monopolePen(options, env, style);
  const wire = { ...base, stroke: monopoleComponentStroke(settings, base.stroke), fill: "none", lineWidth };
  const body = { ...wire, lineWidth: lineWidth * settings.thickness };
  const path = (suffix, commands, pen) => ({ type: "path", subtype: "circuitikz-" + kind + suffix, commands, style: pen });
  if (kind === "dinantenna") {
    const mid = scaleCm(h, .5);
    return [path("", [moveToCommand(0, 0), lineToCommand(0, h), moveToCommand(0, mid), lineToCommand(-w, h),
      moveToCommand(0, mid), lineToCommand(w, h), moveToCommand(0, mid), lineToCommand(0, h)], body)];
  }
  const parts = [
    path("", [moveToCommand(0, 0), lineToCommand(-w, h), lineToCommand(w, h), closePathCommand()],
      { ...body, lineJoin: "bevel", fill: monopoleBodyFill(options, env, style, settings, resolvePen) }),
    path("-lead", [moveToCommand(0, 0), lineToCommand(0, h)], wire)
  ];
  if (g.waves) {
    const { commands, clipCommands } = antennaWaves(kind, w);
    parts.push({ ...path("-waves", commands, wire), clipCommands });
  }
  return parts;
}
