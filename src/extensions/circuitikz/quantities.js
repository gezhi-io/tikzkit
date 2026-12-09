const CIRCUITIKZ_UNIT_SYMBOLS = {
  ohm: "Ω",
  volt: "V",
  ampere: "A",
  amp: "A",
  farad: "F",
  henry: "H",
  siemens: "S",
  watt: "W",
  second: "s",
  hertz: "Hz"
};

export function circuitikzFormatSiunitxLabel(text, siunitx) {
  const raw = String(text || "").trim();
  if (!raw) return "";
  if (!siunitx && !/<\\[A-Za-z]+>/.test(raw) && !/\\SI\b|\\(?:ohm|volt|ampere|farad|henry|siemens|watt)\b/.test(raw)) {
    return raw;
  }
  // pgfcirclabel.tex wraps angle-unit values in math-mode \SI. The native
  // quantity-product is a thin space; the letter unit is upright, not italic.
  const bare = raw.startsWith("$") && raw.endsWith("$") ? raw.slice(1, -1).trim() : raw;
  const quantity = bare.match(/^\\SI\{([+-]?(?:\d+(?:\.\d+)?|\.\d+))\}\{\\([A-Za-z]+)\}$/)
    ?? bare.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*<\\([A-Za-z]+)>$/);
  if (quantity && Object.hasOwn(CIRCUITIKZ_UNIT_SYMBOLS, quantity[2])) {
    const unit = quantity[2] === "ohm" ? "\\Omega" : "\\mathrm{" + CIRCUITIKZ_UNIT_SYMBOLS[quantity[2]] + "}";
    return "$" + quantity[1] + "\\," + unit + "$";
  }
  return raw
    .replace(/\\SI\{([^{}]+)\}\{\\([A-Za-z]+)\}/g, (_match, value, unit) => `${value.trim()} ${circuitikzUnitSymbol(unit)}`)
    .replace(/([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)\s*<\\([A-Za-z]+)>/g, (_match, value, unit) => {
      return `${value.trim()} ${circuitikzUnitSymbol(unit)}`;
    })
    .replace(/\\([A-Za-z]+)\b/g, (match, unit) => CIRCUITIKZ_UNIT_SYMBOLS[unit] || match)
    .replace(/\s+/g, " ")
    .trim();
}

function circuitikzUnitSymbol(unit) {
  return CIRCUITIKZ_UNIT_SYMBOLS[String(unit || "").trim()] || String(unit || "").trim();
}
