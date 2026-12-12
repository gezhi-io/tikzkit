import { parseOptions } from "../engine/options.js";
import { tokenizeTikzLikeSource } from "./lexer.js";
import { findTopLevelPictures } from "./picture-command.js";

// These packages do not replace the article class's default text font. A
// different encoding or a begin-document hook may change fontdimen2.
const cmPackages = new Set(["tikz", "pgf", "pgfplots", "xcolor", "color", "graphicx",
  "amsmath", "amsfonts", "amssymb", "mathtools", "ifthen", "calc"]);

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
  const i = documentBodyStart(tokens);
  if (i < 0) return null;
  const count = countPrefixSpaces(tokens, i);
  if (!count) return null;
  const fontSizePt = options["12pt"] ? 12 : options["11pt"] ? 10.95 : 10;
  return { count, fontSizePt };
}

function documentBodyStart(tokens) {
  for (let i = nextArgument(tokens, 0); i < tokens.length; i = nextArgument(tokens, i)) {
    const cmd = tokens[i++].value;
    i = nextArgument(tokens, i);
    if (cmd === "\\begin") {
      return tokens[i]?.value === "{" && tokens[i + 1]?.value === "document" && tokens[i + 2]?.value === "}"
        ? i + 3 : -1;
    }
    if (cmd === "\\usepackage" || cmd === "\\RequirePackage") {
      if (tokens[i]?.value === "[") {
        i = afterGroup(tokens, i, "[");
        if (i < 0) return -1;
        i = nextArgument(tokens, i);
      }
      const end = afterGroup(tokens, i, "{");
      if (end < 0) return -1;
      const names = tokens.slice(i + 1, end - 1).filter(t => t.type !== "comment").map(t => t.value).join("");
      if (!names.split(",").every(name => cmPackages.has(name.trim()))) return -1;
      i = end;
    } else if (["\\usetikzlibrary", "\\usepgflibrary", "\\usepgfplotslibrary", "\\pgfplotsset", "\\tikzset"].includes(cmd)) {
      i = afterGroup(tokens, i, "{");
      if (i < 0) return -1;
    } else return -1; // Do not infer page metrics for an unknown preamble.
  }
  return -1;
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

function afterDeclaration(tokens, i, command) {
  i = nextArgument(tokens, i);
  if (command === "\\tikzset" || command === "\\pgfplotsset") return afterGroup(tokens, i, "{");
  if (command === "\\definecolor") {
    for (let n = 0; n < 3; n++) {
      i = afterGroup(tokens, nextArgument(tokens, i), "{");
      if (i < 0) return -1;
    }
    return i;
  }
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

function countPrefixSpaces(tokens, i) {
  let count = 0, midLine = false; // standalone starts with \ignorespaces
  while (i < tokens.length) {
    const { type, value } = tokens[i++];
    if (type === "space") {
      if (midLine) count++;
      midLine = false;
    } else if (type === "comment" || value === "\\relax" || value === "\\par") {
      midLine = false;
    } else if (value === "\\ ") {
      count++;
      midLine = false;
    } else {
      i = afterDeclaration(tokens, i, value);
      if (i < 0) return 0; // Unknown material may paint or consume glue.
      midLine = true;
    }
  }
  return count;
}
