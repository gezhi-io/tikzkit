import {
  BUILTIN_TIKZ_LIBRARIES, replaceTikzLibraryDeclarations, resolveTikzLibraries
} from "../tikz/libraries/declarations.js";

// The catalog is local to one conversion. A TeX name can select supplied
// text, never a filesystem path, a URL or JavaScript to evaluate.
export function loadTikzLibraries(source, supplied, embedded, diagnostics) {
  const sources = new Map();
  const loaded = new Set();
  const report = (code, message) => diagnostics.push({ severity: "error", code, message });

  function register(name, text) {
    if (typeof name !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name) || typeof text !== "string") {
      report("custom-library-invalid", "Expected a TikZ library name and its TeX source string.");
    } else if (Object.hasOwn(BUILTIN_TIKZ_LIBRARIES, name) || sources.has(name)) {
      report("custom-library-conflict", "TikZ library '" + name + "' is already registered.");
    } else {
      sources.set(name, text);
    }
  }

  if (supplied instanceof Map) {
    for (const [name, text] of supplied) register(name, text);
  } else if (supplied != null) {
    if (typeof supplied !== "object" || Array.isArray(supplied)) {
      report("custom-library-invalid", "customLibraries must be an object or a Map of TeX sources.");
    } else {
      for (const name of Object.keys(supplied)) {
        register(name, Object.getOwnPropertyDescriptor(supplied, name)?.value);
      }
    }
  }
  for (const [name, text] of embedded) register(name, text);

  function load(name, depth) {
    // tikz.code.tex marks the name as loaded *before* reading its body.
    // This also handles self-imports and cycles without a second expansion.
    if (loaded.has(name)) return "";
    loaded.add(name);
    if (Object.hasOwn(BUILTIN_TIKZ_LIBRARIES, name)) return "";
    if (!sources.has(name)) {
      if (supplied != null || embedded.length) {
        report("custom-library-missing", "No source was supplied for TikZ library '" + name + "'.");
      }
      return "";
    }
    if (depth >= 64) {
      report("custom-library-depth", "TikZ library dependency depth exceeded at '" + name + "'.");
      return "";
    }
    const body = replaceTikzLibraryDeclarations(sources.get(name), dep => load(dep, depth + 1), true);
    // A final % in an included file must not swallow the caller's next line.
    return "\n" + body + "\n";
  }

  return {
    source: replaceTikzLibraryDeclarations(source, name => load(name, 0)),
    libraries: resolveTikzLibraries([...loaded], sources)
  };
}
