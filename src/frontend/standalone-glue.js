import { parseOptions } from "../engine/options.js";
import { tokenizeTikzLikeSource } from "./lexer.js";
import { parseLegacyTikzStyle } from "./legacy-tikzstyle.js";
import { findTopLevelPictures } from "./picture-command.js";

// These packages do not replace the article class's default text font. A
// different encoding or a begin-document hook may change fontdimen2.
const cmPackages = new Set(["tikz", "pgf", "pgfplots", "xcolor", "color", "graphicx",
  "amsmath", "amsfonts", "amssymb", "mathtools", "ifthen", "calc", "gensymb"]);

function skipSourceTrivia(source, i) {
  while (i < source.length) {
    if (/\s/.test(source[i])) i++;
    else if (source[i] === "%") {
      while (i < source.length && source[i] !== "\r" && source[i] !== "\n") i++;
    } else break;
  }
  return i;
}

// standalone.cls boxes the whole document in ordinary crop mode. This is
// document glue outside PGF's picture, not a change to any TikZ coordinate.
// Read the original tokens: stripping a % comment but retaining its newline
// would insert a word space that TeX never saw.
export function standaloneLeadingSpace(source) {
  if (!source.includes("standalone")) return null;
  const start = skipSourceTrivia(source, 0);
  const cls = /^\\documentclass\s*(?:\[([^\]]*)\]\s*)?\{\s*standalone\s*\}/.exec(source.slice(start));
  if (!cls) return null;
  const options = parseOptions(cls[1] || "");
  const switches = ["tikz", "pstricks", "beamer", "multi", "preview", "varwidth", "multido"];
  if (switches.some(k => k in options && options[k] !== "false") ||
      options.crop === "false" || (options.class && options.class !== "article")) return null;
  const pictures = findTopLevelPictures(source);
  if (pictures.length !== 1) return null;
  const { beginIndex, endIndex } = pictures[0];
  if (!/^\\end\s*\{document\}/.test(source.slice(skipSourceTrivia(source, endIndex)))) return null;
  const pre = source.slice(start + cls[0].length, beginIndex);
  const tokens = tokenizeTikzLikeSource(pre, { texTrivia: true });
  const preamble = documentPreamble(tokens, pre);
  if (!preamble) return null;
  const count = countPrefixSpaces(tokens, preamble.bodyStart, pre);
  if (!count) return null;
  const fontSizePt = options["12pt"] ? 12 : options["11pt"] ? 10.95 : 10;
  return { count, fontSizePt, encoding: preamble.encoding };
}

function literalList(tokens, start, end) {
  return tokens.slice(start + 1, end - 1).filter(t => t.type !== "comment")
    .map(t => t.value).join("").split(",").map(s => s.trim());
}

function afterLegacyStyle(tokens, i, source) {
  const style = parseLegacyTikzStyle(source, tokens[i].start);
  if (!style) return -1;
  // Stop at ']', leaving the following whitespace/comment for the TeX scanner.
  while (i < tokens.length && tokens[i].start < style.end) i++;
  return i;
}

function documentPreamble(tokens, source) {
  let encoding = "OT1";
  for (let i = nextArgument(tokens, 0); i < tokens.length; i = nextArgument(tokens, i)) {
    const start = i, cmd = tokens[i++].value;
    i = nextArgument(tokens, i);
    if (cmd === "\\begin") {
      return tokens[i]?.value === "{" && tokens[i + 1]?.value === "document" && tokens[i + 2]?.value === "}"
        ? { bodyStart: i + 3, encoding } : null;
    }
    if (cmd === "\\usepackage" || cmd === "\\RequirePackage") {
      let options = [];
      if (tokens[i]?.value === "[") {
        const end = afterGroup(tokens, i, "[");
        if (end < 0) return null;
        options = literalList(tokens, i, end);
        i = nextArgument(tokens, end);
      }
      const end = afterGroup(tokens, i, "{");
      if (end < 0) return null;
      for (const name of literalList(tokens, i, end)) {
        if (name === "fontenc") {
          // fontenc.sty processes options in order, then selects encodingdefault.
          if (!options.length || !options.every(o => o === "T1" || o === "OT1")) return null;
          encoding = options.at(-1);
        } else if (name === "babel") {
          // Other languages may select a new script and default font family.
          if (!options.length || !options.every(o => ["english", "german", "ngerman"].includes(o))) return null;
        } else if (name === "inputenc") {
          if (!options.every(o => o === "utf8" || o === "latin1")) return null;
        } else if (!cmPackages.has(name)) return null;
      }
      i = end;
    } else if (cmd === "\\makeatletter" || cmd === "\\makeatother") {
      continue;
    } else if (cmd.startsWith("\\pgfarrowsdeclare")) {
      i = afterArrowDeclaration(tokens, i, cmd);
      if (i < 0) return null;
    } else if (cmd === "\\tikzstyle") {
      i = afterLegacyStyle(tokens, start, source);
      if (i < 0) return null;
    } else if (["\\usetikzlibrary", "\\usepgflibrary", "\\usepgfplotslibrary", "\\pgfplotsset", "\\tikzset"].includes(cmd)) {
      i = afterGroup(tokens, i, "{");
      if (i < 0) return null;
    } else return null; // Do not infer page metrics for an unknown preamble.
  }
  return null;
}

function nextArgument(tokens, i) {
  while (tokens[i]?.type === "space" || tokens[i]?.type === "comment") i++;
  return i;
}

// Consume an argument without expanding its replacement text. A brace group
// shields a closing bracket in a LaTeX optional argument.
function afterGroup(tokens, i, open) {
  if (tokens[i]?.value !== open) return -1;
  let braces = 0;
  for (i++; i < tokens.length; i++) {
    const v = tokens[i].value;
    if (v === "{") braces++;
    else if (v === "}" && --braces < 0) return open === "{" ? i + 1 : -1;
    else if (v === "]" && !braces && open === "[") return i + 1;
  }
  return -1;
}

function afterArguments(tokens, i, count) {
  for (let n = 0; n < count; n++) {
    i = afterGroup(tokens, nextArgument(tokens, i), "{");
    if (i < 0) return -1;
  }
  return i;
}

// Scan the argument boundaries, not the setup or painting program. The
// final closing brace must leave any following space for countPrefixSpaces.
function afterArrowDeclaration(tokens, i, command) {
  const match = /^\\pgfarrowsdeclare(alias|reversed|combine|double|triple)?$/.exec(command);
  if (!match) return -1;
  const kind = match[1];
  i = nextArgument(tokens, i);
  if (kind === "combine" && tokens[i]?.value === "*") i = nextArgument(tokens, i + 1);
  if (["combine", "double", "triple"].includes(kind) && tokens[i]?.value === "[") {
    i = afterGroup(tokens, i, "[");
    if (i < 0) return -1;
  }
  return afterArguments(tokens, i, kind === "combine" ? 6 : 4);
}

function afterDeclaration(tokens, i, command) {
  i = nextArgument(tokens, i);
  if (command === "\\tikzset" || command === "\\pgfplotsset") return afterGroup(tokens, i, "{");
  if (command === "\\definecolor") return afterArguments(tokens, i, 3);
  if (command.startsWith("\\pgfarrowsdeclare")) return afterArrowDeclaration(tokens, i, command);
  if (command === "\\def" || command === "\\gdef") {
    if (tokens[i]?.type !== "control") return -1;
    i++;
    while (i < tokens.length && tokens[i].value !== "{") i++;
  } else if (["\\newcommand", "\\renewcommand", "\\providecommand"].includes(command)) {
    if (tokens[i]?.value === "*") i = nextArgument(tokens, i + 1);
    if (tokens[i]?.type === "control") i++;
    else if ((i = afterGroup(tokens, i, "{")) < 0) return -1;
    i = nextArgument(tokens, i);
    for (let n = 0; n < 2 && tokens[i]?.value === "["; n++) {
      i = afterGroup(tokens, i, "[");
      if (i < 0) return -1;
      i = nextArgument(tokens, i);
    }
  } else return -1;
  return afterGroup(tokens, i, "{");
}

function countPrefixSpaces(tokens, i, source) {
  let count = 0, midLine = false; // standalone starts with \ignorespaces
  while (i < tokens.length) {
    const { type, value } = tokens[i++];
    if (type === "space") {
      if (midLine) count++;
      midLine = false;
    } else if (type === "comment" || value === "\\relax" || value === "\\par" ||
               value === "\\makeatletter" || value === "\\makeatother") {
      midLine = false;
    } else if (value === "\\ ") {
      count++;
      midLine = false;
    } else {
      i = value === "\\tikzstyle" ? afterLegacyStyle(tokens, i - 1, source) : afterDeclaration(tokens, i, value);
      if (i < 0) return 0; // Unknown material may paint or consume glue.
      // pgfcorearrows.code.tex leaves a literal space after the alias's
      // inner declaration and before the first combine in a triple.
      if (value === "\\pgfarrowsdeclarealias" || value === "\\pgfarrowsdeclaretriple") count++;
      midLine = true;
    }
  }
  return count;
}
