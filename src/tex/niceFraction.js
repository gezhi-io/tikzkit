import { extractBalanced, skipWhitespace } from "../shared/balanced.js";

// The browser fallback uses ordinary TeX primitives. Keep its exact syntax
// and the inverse operation together so fallback text, metrics and native
// layout all see the same arguments, including nested groups.
export function browserNiceFraction(numerator, denominator, style) {
  const part = value => style ? `${style}{${value}}` : value;
  return String.raw`\mathord{\raisebox{0.2em}{\scriptsize{}${part(numerator)}}\mkern-2mu/\mkern-1mu{\scriptsize{}${part(denominator)}}}`;
}

function readParts(body) {
  const start = /^\s*\\raisebox\s*\{0\.2em\}\s*/.exec(body);
  if (!start) return null;
  const top = extractBalanced(body, start[0].length, "{", "}");
  if (!top) return null;
  const kerns = /^\s*\\mkern\s*-2mu\s*\/\s*\\mkern\s*-1mu\s*/.exec(body.slice(top.end));
  if (!kerns) return null;
  const bottom = extractBalanced(body, top.end + kerns[0].length, "{", "}");
  if (!bottom || body.slice(bottom.end).trim()) return null;
  const size = /^\s*\\scriptsize\s*\{\}/;
  if (!size.test(top.content) || !size.test(bottom.content)) return null;
  return { numerator: top.content.replace(size, ""), denominator: bottom.content.replace(size, "") };
}

export function* browserNiceFractions(source) {
  const command = "\\mathord";
  let cursor = 0;
  while (cursor < source.length) {
    const start = source.indexOf(command, cursor);
    if (start < 0) break;
    cursor = start + command.length;
    const group = extractBalanced(source, skipWhitespace(source, cursor), "{", "}");
    const parts = group && readParts(group.content);
    if (!parts) continue;
    cursor = group.end;
    yield { ...parts, start, end: cursor };
  }
}

export function replaceNiceFractions(source, replace) {
  if (!source.includes("\\raisebox")) return source;
  let output = "", cursor = 0;
  for (const fraction of browserNiceFractions(source)) {
    output += source.slice(cursor, fraction.start) + replace(fraction);
    cursor = fraction.end;
  }
  return output + source.slice(cursor);
}

// nicefrac.sty uses the optional alphabet for both M probes as well as
// both arguments. Only a matching pair of whole wrappers selects it.
export function nativeNiceFraction({ numerator, denominator }) {
  const font = /^\\(?:mathrm|mathbf|mathnormal|mathcal|mathit)(?=\{)/.exec(numerator)?.[0];
  const wrapped = value => value.startsWith(font) &&
    extractBalanced(value, font.length, "{", "}")?.end === value.length;
  const probe = font && wrapped(numerator) && wrapped(denominator) ? font + "{M}" : "M";
  // A private KaTeX parse marker, never HTML: keep both arguments in math
  // mode instead of letting \raisebox parse its numerator as text.
  return String.raw`\htmlClass{tikzkit-nicefrac}{{${probe}}{${numerator}}{${denominator}}}`;
}
