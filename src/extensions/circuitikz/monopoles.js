import { normalizeColor } from "../../engine/colors.js";
import { evaluateMath, substituteVariables } from "../../engine/math.js";
import { normalizeOptions } from "../../engine/options.js";
import { pgfFixedMultiply } from "../../engine/pgf-fixed-math.js";
import { literalRegisterLengthCm } from "../../engine/units.js";
import { fixedBipoleClass, withCircuitikzKeys } from "./settings.js";

const pt = 2.54 / 72.27;
export const scaleCm = (cm, factor) => pgfFixedMultiply(cm / pt, factor) * pt || 0;

export const bareAntennaKinds = new Set(["bareantenna", "dinantenna", "bareTXantenna", "bareRXantenna"]);
export const legacyAntennaKinds = new Set(["antenna", "txantenna", "rxantenna"]);
export const rfWaveKinds = new Set(["waves", "harmonics"]);
const shapes = new Set(["ground", "tlground", "rground", "tground", "sground", "nground",
  "pground", "cground", "eground", "eground2", "vcc", "vee", ...bareAntennaKinds, ...legacyAntennaKinds, ...rfWaveKinds]);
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
  // A label offset, unlike component dimensions or pen factors, may be negative.
  const factor = (key, fallback) => {
    if (keys[key] == null || keys[key] === true) return fallback;
    const n = evaluateMath(String(keys[key]), env.variables);
    return Number.isFinite(n) ? n : fallback;
  };
  const componentColor = keys.color === "."
    ? normalizeOptions("draw", options, { ...env, styles: env.styles ?? {} }).semantic["tikzkit current color"] ?? env.texCurrentColor ?? "black"
    : ink(keys.color);
  return { name, keys, factor, componentColor, ...fixedBipoleClass(name, keys, env.variables) };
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

const ink = value => typeof value === "string" && value && value !== "none" ? normalizeColor(value) : undefined;

// Only apply this at native pgf@circ@setcolor sites: for example, legacy
// antennas switch the triangle color but preserve the incoming pen on wires.
export const monopoleComponentStroke = (settings, fallback) => settings.componentColor ?? fallback;

// pgf@circ@draworfill selects explicit TikZ ink before the component class
// fill. A bare fill action does not by itself change the stored fill color.
export function monopoleBodyFill(options, env, style, settings, resolvePen) {
  const current = () => resolvePen().semantic["tikzkit current color"] ?? env.texCurrentColor ?? ink(style.fillInk) ?? "black";
  const bareFill = options.fill === true || options.fill === "" || options["tikzkit bare fill"];
  return (settings.keys.tikzFillInk === "." ? current() : ink(settings.keys.tikzFillInk)) ??
    (!bareFill && options.fill !== "none" ? ink(style.fill) : undefined) ??
    (settings.keys[settings.name + "/fill"] === "." ? current() : settings.fill);
}
