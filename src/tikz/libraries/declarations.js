import { tikzLibraryCatalog } from "./index.js";
import { environment, literalEnvironmentEnd, literalEnvs, nextToken, tokenizeTikzLikeSource } from "../../frontend/lexer.js";

export const BUILTIN_TIKZ_LIBRARIES = tikzLibraryCatalog;

export function collectTikzLibraries(source) {
  const names = new Set();
  replaceTikzLibraryDeclarations(source, name => { names.add(name); });
  return resolveTikzLibraries([...names]);
}

export function stripTikzLibraryDeclarations(source) {
  return replaceTikzLibraryDeclarations(source, () => "");
}

function readLibraryList(tokens, start) {
  const open = nextToken(tokens, start);
  const delimiter = tokens[open]?.value;
  if (delimiter !== "[" && delimiter !== "{") return null;
  const close = delimiter === "[" ? "]" : "}";
  let list = "";
  for (let i = open + 1; i < tokens.length; i++) {
    if (tokens[i].value === close) {
      const next = nextToken(tokens, i + 1);
      // Also preserve the optional prefix accepted by earlier TikZKit versions.
      if (delimiter === "[" && tokens[next]?.value === "{") return readLibraryList(tokens, next);
      return { names: parseTikzLibraryList(list), end: tokens[next]?.value === ";" ? next : i };
    }
    if (tokens[i].value === "{" || tokens[i].value === "}") return null;
    if (tokens[i].type !== "comment") list += tokens[i].value;
  }
  return null;
}

// Collect, strip and load the same declarations. A sample in a comment,
// verbatim block or macro body must not activate a library.
export function replaceTikzLibraryDeclarations(source, load, inLibrary = false) {
  const text = String(source);
  if (!text.includes("\\usetikzlibrary") && !(inLibrary && text.includes("\\endinput"))) return text;
  const tokens = tokenizeTikzLikeSource(text, { texTrivia: true });
  let result = "", last = 0, depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.value === "{") { depth++; continue; }
    if (token.value === "}") { depth = Math.max(0, depth - 1); continue; }
    if (depth) continue;
    if (token.value === "\\begin") {
      const env = environment(tokens, i);
      if (literalEnvs.has(env)) i = literalEnvironmentEnd(text, tokens, i, env);
    }
    if (inLibrary && token.value === "\\endinput") return result + text.slice(last, token.start);
    if (token.value !== "\\usetikzlibrary") continue;
    const declaration = readLibraryList(tokens, i + 1);
    if (!declaration) continue;
    result += text.slice(last, token.start);
    for (const name of declaration.names) result += load(name) ?? "";
    i = declaration.end;
    last = tokens[i].end;
  }
  return result + text.slice(last);
}

export function resolveTikzLibraries(names = [], custom) {
  return names.map((rawName) => {
    const name = String(rawName).trim();
    if (custom?.has(name)) {
      return { name, status: "custom", implementedBy: "customLibraries", features: [] };
    }
    if (Object.hasOwn(BUILTIN_TIKZ_LIBRARIES, name)) {
      const support = BUILTIN_TIKZ_LIBRARIES[name];
      return {
        name: support.name,
        status: support.status,
        implementedBy: support.implementedBy,
        features: [...support.features],
        localSource: support.localSource || null,
        localDoc: support.localDoc || null,
        localSourceReviewed: support.localSourceReviewed || null,
        notes: support.notes || ""
      };
    }
    return {
      name,
      status: "unsupported",
      implementedBy: null,
      features: []
    };
  });
}

export function parseTikzLibraryList(input = "") {
  return String(input)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}
