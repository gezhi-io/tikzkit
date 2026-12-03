import { monopoleComponentStroke, monopolePen, monopoleSettings, monopoleStep, scaleCm } from "./monopoles.js";
import { clippedWaveFan } from "./waveFan.js";

export function rfWaveGeometry(kind, options, env, box = {}) {
  const settings = monopoleSettings("RF", options, env);
  const span = shape => monopoleStep("RF", settings, "monopoles/" + shape + "/width", .5, env.variables);
  // Both painters read waves/width. Only the saved anchors (including the
  // label baseline) use harmonics/width on a harmonics node.
  const half = span(kind), step = scaleCm(kind === "waves" ? half : span("waves"), .5);
  const { width = 0, height = 0, depth = 0 } = box;
  const textAnchor = { x: half, y: half + scaleCm(depth, .5) - scaleCm(height, .5) };
  return { kind, half, step, width: 2 * half, height: 2 * half, textAnchor,
    textCenter: { x: half + width / 2, y: textAnchor.y + (height - depth) / 2 },
    componentColor: settings.componentColor };
}

const directions = new Map([
  ["center", [0, 0]], ["north", [0, 1]], ["top", [0, 1]], ["east", [1, 0]], ["right", [1, 0]],
  ["west", [-1, 0]], ["left", [-1, 0]], ["south", [0, -1]], ["bottom", [0, -1]],
  ["north east", [1, 1]], ["north west", [-1, 1]], ["south east", [1, -1]], ["south west", [-1, -1]]
]);

export function rfWaveLocalAnchor(name, g) {
  const anchor = String(name ?? "center").trim();
  if (anchor === "text") return g.textAnchor;
  // These shapes declare no anchorborder: a numeric angle resolves to the origin.
  if (!anchor || /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(anchor)) return { x: 0, y: 0 };
  const d = directions.get(anchor);
  return d ? { x: d[0] * g.half || 0, y: d[1] * g.half || 0 } : null;
}

export function rfWaveParts(g, options, env, style) {
  const { base, lineWidth } = monopolePen(options, env, style);
  const harmonics = g.kind === "harmonics", s = g.step;
  return [{ type: "path", subtype: "circuitikz-" + g.kind,
    ...clippedWaveFan({ x: -2 * s, y: 0, endX: scaleCm(s, 2.1), halfHeight: harmonics ? s : 2 * s,
      radiusIncrement: scaleCm(s, harmonics ? .125 : .5), first: harmonics ? 32 : 8, last: 2 }),
    style: { ...base, stroke: monopoleComponentStroke(g, base.stroke), lineWidth, fill: "none" } }];
}
