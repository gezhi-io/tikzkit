import { evaluateMath, parseDimension } from "../../engine/math.js";
import { normalizeColor } from "../../engine/colors.js";

// Canonicalize only the Circuitikz keys whose values we actually interpret.
// A setter in a scope or a to[...] affects just that scope or component.
const keys = new Set(["bipoles/length", "bipoles/thickness", "bipoles/border margin",
  "bipoles/capacitor/width", "bipoles/capacitor/height", "capacitors/scale", "capacitors/thickness",
  "bipoles/vcapacitor/width", "bipoles/vcapacitor/height", "bipoles/vcapacitor/tunable width",
  "capacitors/modifier thickness",
  "capacitors/fill", "bipoles/resistor/width", "bipoles/resistor/height", "bipoles/generic/width",
  "bipoles/generic/height", "resistors/zigs", "resistors/zigzag stub", "resistors/scale",
  "resistors/thickness", "resistors/fill", "resistors/modifier thickness", "wiper start arrow", "wiper end arrow",
  "bipoles/fix tunable direction", "tunable start arrow", "tunable end arrow", "bipoles/thermistor/main",
  "label distance", "label/align", "batteries/scale", "batteries/thickness",
  "grounds/scale", "grounds/thickness", "grounds/fill", "monopoles/ground/width",
  "RF/scale", "RF/thickness", "RF/fill", "monopoles/dinantenna/width", "monopoles/dinantenna/height",
  "monopoles/waves/width", "monopoles/harmonics/width",
  "power supplies/scale", "power supplies/thickness", "monopoles/vcc/width", "monopoles/vcc/arrow", "monopoles/vee/arrow",
  "monopoles/ground/connectionthickness", "monopoles/ground/thickness", "monopoles/rground/thickness", "monopoles/tground/thickness",
  "nodes width", "open poles fill", "poles/open fill opacity", "poles/full fill opacity", "color",
  "transistors/scale", "transistors/thickness", "tripoles/thickness", "tripoles/mos style",
  "sources/scale", "csources/scale", "current arrow scale", "current/distance", "voltage/shift", "voltage/bump a",
  "voltage/american label distance", "voltage/american plus", "voltage/american minus", "voltage/american font",
  "voltage/distance from line", "voltage/distance from node", "voltage dir",
  "voltage/european label distance", "voltage/straight label distance", "voltage shift sources adjust"]);
const sourceKey = /^bipoles\/(?:dcvsource|vsourcesquare|vsourcetri|c?vsourcesin|c?vsource(?:am|AM)?|ecsource|cvsourceC)\/(?:width|height|voltage\/(?:bump a|additional shift|(?:american|european|straight) label distance))$/;
const passiveVoltageKey = /^bipoles\/(?:resistor|generic|capacitor)\/voltage\/(?:additional shift|american label distance|distance from node)$/;
const potentiometerKey = /^bipoles\/(?:generic )?potentiometer\/(?:width|height|height 2|wiper pos)$/;
const diagonalResistorKey = /^bipoles\/(?:vresistor|tgeneric|resistivesens|thermistor)\/(?:width|height)$/;
const batteryKey = /^bipoles\/battery[12]?\/(?:width|height|voltage\/(?:bump a|additional shift|(?:american|straight|european) label distance))$/;
const antennaKey = /^monopoles\/(?:antenna|bareantenna|[rt]xantenna)\/(?:width|label\/[xy]anchor)$/;
const mosfetKey = /^tripoles\/(?:nmos|pmos)\/(?:width|height|(?:gate|base) (?:width|height)|arrow pos)$/;

export function withCircuitikzKeys(state, options) {
  let result = state;
  for (const [raw, value] of Object.entries(options || {})) {
    // TikZ retains explicit draw/fill ink across action-only keys (including
    // fill=none). Pole shapes read these registers, not the wire's final fill.
    const ink = raw === "draw" || raw === "tikzkit stroke ink" ? "tikzDrawInk"
      : raw === "fill" || raw === "tikzkit fill ink" ? "tikzFillInk" : null;
    if (ink) {
      if (typeof value === "string" && value && value !== "none" && result?.[ink] !== value) {
        if (result === state) result = { ...state };
        result[ink] = value;
      }
      continue;
    }
    let key = raw.replace(/^(?:\/tikz\/)?circuitikz\//, "");
    let stored = value;
    if (key === "color" && (stored === true || stored === "")) continue;
    if (key.endsWith("/.initial") && (sourceKey.test(key.slice(0, -9)) || passiveVoltageKey.test(key.slice(0, -9)))) key = key.slice(0, -9);
    // pgfcircbipoles.tex sets each family register at the point the class
    // key is executed. A later component-specific setting overrides just one.
    if (key === "capacitors/width" || key === "capacitors/height") {
      if (result === state) result = { ...state };
      const field = key.slice("capacitors/".length);
      result["bipoles/vcapacitor/" + field] = stored;
      key = "bipoles/capacitor/" + field;
    }
    if (key === "resistors/width" || key === "wiper pos") {
      if (result === state) result = { ...state };
      const field = key === "wiper pos" ? key : "width";
      result["bipoles/potentiometer/" + field] = stored;
      result["bipoles/generic potentiometer/" + field] = stored;
      if (key === "wiper pos") continue;
      for (const shape of ["vresistor", "tgeneric", "resistivesens", "thermistor"]) result["bipoles/" + shape + "/width"] = stored;
      result["bipoles/generic/width"] = stored;
      key = "bipoles/resistor/width";
    }
    if (key === "voltage shift") key = "voltage/shift";
    if (key === "open poles opacity") key = "poles/open fill opacity";
    if (key === "full poles opacity") key = "poles/full fill opacity";
    if (key === "american" || key === "american resistors" || key === "cute" ||
        key === "european" || key === "european resistors" ||
        (key === "resistor" && (value === "american" || value === "european"))) {
      stored = key === "resistor" ? value : key.startsWith("european") ? "european" : "american";
      key = "resistor/kind";
    } else if (key === "no i symbols" || key === "i symbols") {
      stored = key === "i symbols";
      key = "current/symbols";
    } else if (key === "no v symbols" || key === "v symbols") {
      stored = key === "v symbols";
      key = "voltage/symbols";
    } else if (key === "straight voltages" || key === "european voltages" ||
               (key === "voltage" && ["straight", "european", "curved"].includes(value))) {
      stored = key === "straight voltages" || value === "straight" ? "straight" : "european";
      key = "voltage/generator label mode";
    } else if (!keys.has(key) && !sourceKey.test(key) && !passiveVoltageKey.test(key) && !potentiometerKey.test(key) && !diagonalResistorKey.test(key) && !batteryKey.test(key) && !antennaKey.test(key) && !mosfetKey.test(key)) continue;
    if (result === state) result = { ...state };
    result[key] = stored;
  }
  return result;
}

// Both fixed resistors and capacitors use pgfcircdeclarebipolescaled and the
// same class/legacy pen and fill lookup. Rlen is independent of wire length.
export function fixedBipoleClass(name, keys = {}, variables, shapeScale = 1) {
  const number = (key, fallback) => {
    const raw = keys[key];
    if (raw == null || raw === true || raw === "none") return fallback;
    const value = evaluateMath(String(raw), variables);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  const length = parseDimension(String(keys["bipoles/length"] ?? "1.4cm"), variables);
  const unscaledRlen = Number.isFinite(length) && length >= 0 ? length : 1.4;
  return { number, unscaledRlen, rlen: unscaledRlen * number(name + "/scale", 1) * shapeScale,
    thickness: number(name + "/thickness", number("bipoles/thickness", 2)),
    fill: normalizeColor(String(keys[name + "/fill"] ?? "none")) };
}
