import { tokenizeTikzLikeSource } from "./lexer.js";

const command = "\\tikzstyle";

// TeX discards the comment, its endline, and leading blanks on the next line.
function afterComment(source, index) {
  while (index < source.length && !/[\r\n]/.test(source[index])) index++;
  if (source[index] === "\r") index++;
  if (source[index] === "\n") index++;
  while (index < source.length && /[ \t]/.test(source[index])) index++;
  return index;
}

function skipTrivia(source, index) {
  while (index < source.length) {
    if (source[index] === "%") index = afterComment(source, index);
    else if (/\s/.test(source[index])) index++;
    else break;
  }
  return index;
}

// tikz@style@parseA/C take delimited TeX arguments. Only braces (not
// nested square brackets) shield the delimiter; control symbols are atomic.
function readUntil(source, start, delimiter, forbidden) {
  let depth = 0;
  let content = "";
  for (let i = start; i < source.length;) {
    const c = source[i++];
    if (c === "%") {
      i = afterComment(source, i);
      continue;
    }
    if (depth === 0 && c === delimiter) return { content, end: i };
    if (forbidden?.test(c)) return null;
    content += c;
    if (c === "\\" && i < source.length) content += source[i++];
    else if (c === "{") depth++;
    else if (c === "}" && --depth < 0) return null;
  }
  return null;
}

// start addresses the control word; end excludes trailing trivia or a semicolon.
export function parseLegacyTikzStyle(source, start = 0) {
  if (!source.startsWith(command, start) || /[A-Za-z@]/.test(source[start + command.length] || "")) return null;
  let i = skipTrivia(source, start + command.length);
  let name, defaultValue = null, append = false;
  if (source[i] === "{") {
    const group = readUntil(source, i + 1, "}");
    if (!group) return null;
    name = group.content.trim();
    let adjacent = group.end;
    while (source[adjacent] === "%") adjacent = afterComment(source, adjacent);
    i = skipTrivia(source, adjacent);
    if (source[i] === "[") {
      // A space before '[' changes parseC's delimited name in native TikZ.
      if (i !== adjacent) return null;
      const arg = readUntil(source, i + 1, "]");
      if (!arg) return null;
      defaultValue = arg.content;
      i = skipTrivia(source, arg.end);
    }
    // parseC/D test for a '+' anywhere before '='. Do not scan through
    // another command or group to rescue a malformed declaration.
    const modifier = readUntil(source, i, "=", /[\\{}[\];]/);
    if (!modifier) return null;
    append = modifier.content.includes("+");
    i = modifier.end;
  } else {
    // tikz@style@parseB takes the entire unbraced name up to '='.
    const arg = readUntil(source, i, "=", /[\\{};]/);
    if (!arg) return null;
    name = arg.content.replace(/\s+/g, " ");
    i = arg.end;
  }
  const beforeBody = readUntil(source, i, "[", /[\\{};\]]/);
  if (!name.trim() || !beforeBody) return null;
  const body = readUntil(source, beforeBody.end, "]");
  return body && { end: body.end, name, options: body.content, append, defaultValue };
}

// Expand this spelling once, before ordinary option processing. In particular
// the delimiter reader needs the original comments, not reconstructed lines.
export function lowerLegacyTikzStyles(source) {
  if (!source.includes(command)) return source;
  let output = "", last = 0;
  for (const token of tokenizeTikzLikeSource(source, { texTrivia: true })) {
    if (token.start < last || token.type !== "control" || token.value !== command) continue;
    const declaration = parseLegacyTikzStyle(source, token.start);
    if (!declaration) continue;
    const { name, append, defaultValue, options, end } = declaration;
    const body = `${name}/.${append ? "append style" : "style"}={${options}}`;
    const fallback = defaultValue === null ? "" : `,${name}/.default={${defaultValue}}`;
    output += source.slice(last, token.start) + `\\tikzset{${body}${fallback}}`;
    last = end;
  }
  return output + source.slice(last);
}
