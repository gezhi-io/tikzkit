import { substituteVariables } from "../../engine/math.js";
import { normalizeOptions } from "../../engine/options.js";
import { pgfFixedMultiply } from "../../engine/pgf-fixed-math.js";
import { literalRegisterLengthCm } from "../../engine/units.js";
import { fixedBipoleClass, withCircuitikzKeys } from "./settings.js";

const pt = 2.54 / 72.27;
export const scaleCm = (cm, factor) => pgfFixedMultiply(cm / pt, factor) * pt || 0;

const shapes = new Set(["ground", "tlground", "rground", "tground", "sground", "nground",
  "pground", "cground", "eground", "eground2", "vcc", "vee"]);
export const isSupplyKind = kind => kind === "vcc" || kind === "vee";

// vdd/vss are TikZ styles, not additional PGF shape declarations. Respect
// option order, including a later shape=rectangle overriding a monopole.
export function circuitikzMonopoleKind(options = {}) {
  let kind = null;
  for (const [raw, value] of Object.entries(options)) {
    const key = raw.replace(/^\/tikz\//, "");
    if (key === "shape") {
      const shape = String(value).trim();
      kind = shapes.has(shape) ? shape : null;
    } else if (shapes.has(key)) kind = key;
    else if (key === "vdd" || key === "vss") kind = key === "vdd" ? "vcc" : "vee";
    else if (["rectangle", "circle", "coordinate", "ellipse"].includes(key)) kind = null;
  }
  return kind;
}

export function monopoleSettings(name, options, env) {
  const keys = withCircuitikzKeys(env.circuitikz ?? {}, options);
  return { keys, ...fixedBipoleClass(name, keys, env.variables) };
}

export function monopoleStep(name, settings, widthKey, defaultWidth, variables) {
  const { keys, number, rlen } = settings;
  const literal = literalRegisterLengthCm(substituteVariables(String(keys["bipoles/length"] ?? "1.4cm"), variables));
  const scaled = Number.isFinite(literal) && literal >= 0 ? scaleCm(literal, number(name + "/scale", 1)) : rlen;
  return scaleCm(scaled, number(widthKey, defaultWidth));
}

export function monopolePen(options, env, style) {
  // These shapes stroke their own PGF paths. draw=none suppresses the TikZ
  // draw action but does not clear PGF's current physical stroke ink.
  let normalized;
  function resolvePen() {
    if (normalized) return normalized;
    const inherited = env.circuitikz?.tikzDrawInk ?? env.texCurrentColor ?? "black";
    const raw = Object.hasOwn(options, "tikzkit stroke ink") ? options : { "tikzkit stroke ink": inherited, ...options };
    return normalized = normalizeOptions("draw", raw, { ...env, styles: env.styles ?? {} });
  }
  let pen = style, stroke = style.stroke;
  if (!stroke || stroke === "none" || style.lineWidth == null || (!style.lineCap && options["line cap"])) {
    if (!stroke || stroke === "none") stroke = resolvePen().strokeInk;
    pen = { ...resolvePen().style, ...style };
  }
  const base = { stroke, lineCap: pen.lineCap ?? "butt", lineJoin: pen.lineJoin ?? "miter" };
  for (const key of ["miterLimit", "dashArray", "dashPhase", "dashLineCap", "opacity", "strokeOpacity", "fillOpacity"]) {
    if (pen[key] != null) base[key] = pen[key];
  }
  return { base, lineWidth: pen.lineWidth, resolvePen };
}
