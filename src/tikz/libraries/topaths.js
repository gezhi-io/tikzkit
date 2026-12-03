import { pgfCos } from "../../engine/safe-expression.js";

const CURVE_DISTANCE_KEYS = new Set([
  "distance",
  "min distance",
  "max distance",
  "out distance",
  "in distance",
  "out min distance",
  "out max distance",
  "in min distance",
  "in max distance"
]);

const LOOP_HANDLER = "tikzkit loop to path";
const CURVE_KEYS = new Set([
  "curve to", "bend left", "bend right", "in", "out", "looseness",
  "in looseness", "out looseness", "in control", "out control", "controls", ...CURVE_DISTANCE_KEYS
]);

export const toPathStyles = {
  loop: { [LOOP_HANDLER]: true },
  "loop above": { above: true, out: 105, in: 75, loop: true },
  "loop below": { below: true, out: 285, in: 255, loop: true },
  "loop left": { left: true, out: 195, in: 165, loop: true },
  "loop right": { right: true, out: 15, in: -15, loop: true },
  "every loop": { "->": true, "shorten >=": "1pt" },
  "line to": { "to path": "-- (\\tikztotarget) \\tikztonodes" },
  "move to": { "to path": "(\\tikztotarget) \\tikztonodes" }
};

// The loop is a to-path replacement, not a test for coincident points. TikZ's
// curve setters replace it again; only the handler still installed at use time
// may discard the target and execute the loop's defaults and every-loop hook.
export function selectToPath(options) {
  let kind = "line";
  let template;
  for (const [key, value] of Object.entries(options)) {
    if (key === LOOP_HANDLER) kind = "loop";
    else if (CURVE_KEYS.has(key)) kind = "curve";
    else if (key === "to path") {
      kind = "template";
      template = value;
    }
  }
  return { kind, template: kind === "template" ? template : undefined };
}

export const loopPathOptions = { looseness: 8, "min distance": "5mm", "every loop": true };

export const TO_PATH_START_ALIAS = "tikzkit@to@start";
export const TO_PATH_TARGET_ALIAS = "tikzkit@to@target";
const TO_PATH_NODES_SENTINEL = "tikzkit@to@nodes";
const SUPPORTED_TEMPLATE_OPERATORS = new Set(["--", "|-", "-|"]);

export function parseCustomToPathTemplate(value, parsePathSegments) {
  if (value === undefined || value === null || value === true || value === "") return null;
  if (typeof parsePathSegments !== "function") return null;

  let source = stripTexComments(stripBalancedOuterBraces(String(value).trim()));
  if (!/\\tikztotarget\b/.test(source)) return null;
  source = replaceCoordinatePlaceholder(source, "tikztostart", TO_PATH_START_ALIAS);
  source = replaceCoordinatePlaceholder(source, "tikztotarget", TO_PATH_TARGET_ALIAS);
  source = source.replace(/\\tikztonodes\b/g, ` node {${TO_PATH_NODES_SENTINEL}} `);

  const parsed = parsePathSegments(source);
  const segments = [];
  const nodeSlots = [];
  let pendingOperator = null;
  let targetOperation = null;

  for (const segment of parsed) {
    if (segment.kind === "node") {
      if (segment.at) return null;
      if (String(segment.text || "").trim() === TO_PATH_NODES_SENTINEL) {
        nodeSlots.push({ kind: "to-nodes" });
      } else {
        nodeSlots.push({ kind: "template-node", node: segment });
      }
      continue;
    }
    if (segment.kind === "operator") {
      if (!SUPPORTED_TEMPLATE_OPERATORS.has(segment.value)) return null;
      pendingOperator = segment.value;
      segments.push(segment);
      continue;
    }
    if (segment.kind === "coordinate") {
      if (isTemplateAliasCoordinate(segment.raw, TO_PATH_TARGET_ALIAS)) {
        targetOperation = pendingOperator || "move";
      }
      pendingOperator = null;
      segments.push(segment);
      continue;
    }
    if (segment.kind === "curveTo") {
      if (isTemplateAliasCoordinate(segment.to, TO_PATH_TARGET_ALIAS)) targetOperation = "curve";
      pendingOperator = null;
      segments.push(segment);
      continue;
    }
    if (segment.kind === "options") {
      segments.push(segment);
      continue;
    }
    return null;
  }

  if (!targetOperation) return null;
  return {
    segments,
    nodeSlots,
    targetOperation,
    startsAtSource: firstCoordinateIsAlias(segments, TO_PATH_START_ALIAS)
  };
}

export function curveToSpecFromOptions(options = {}, from, to, helpers = {}) {
  const state = createCurveToState();
  const parseAngle = helpers.parseAngle || ((value, fallback) => numericOption(value, fallback));
  const parseLooseness = helpers.parseLooseness || ((value, fallback) => numericOption(value, fallback));
  const parseDistance = helpers.parseDistance || (() => null);

  for (const [key, value] of Object.entries(options || {})) {
    if (key === "curve to") {
      state.active = true;
    } else if (key === "bend angle") {
      state.bendAngle = parseAngle(value, state.bendAngle);
    } else if (key === "bend left" || key === "bend right") {
      state.bendAngle = parseAngle(value, state.bendAngle);
      state.out = key === "bend left" ? state.bendAngle : -state.bendAngle;
      state.in = 180 - state.out;
      state.relative = true;
      state.active = true;
    } else if (key === "relative") {
      state.relative = curveRelativeOption(value);
    } else if (key === "out" || key === "in") {
      state[key] = parseAngle(value, state[key]);
      state.active = true;
    } else if (key === "looseness") {
      const looseness = parseLooseness(value, state.outLooseness);
      setCurveLooseness(state, "out", looseness);
      setCurveLooseness(state, "in", looseness);
    } else if (key === "out looseness" || key === "in looseness") {
      const side = key.startsWith("out") ? "out" : "in";
      setCurveLooseness(state, side, parseLooseness(value, state[`${side}Looseness`]));
    } else if (key === "out control" || key === "in control") {
      setCurveControl(state, key.startsWith("out") ? "out" : "in", value);
    } else if (key === "controls") {
      const controls = parseCurveControls(value);
      if (controls) {
        // PGF installs the incoming callback first and the outgoing callback second.
        setCurveControl(state, "in", controls.in);
        setCurveControl(state, "out", controls.out);
      }
    } else if (CURVE_DISTANCE_KEYS.has(key)) {
      applyCurveDistanceOption(state, key, parseDistance(value));
    }
  }

  if (!state.active) return null;
  const base = state.relative ? chordAngle(from, to) : 0;
  return {
    relative: state.relative,
    out: base + state.out,
    in: base + state.in,
    outLooseness: state.outLooseness,
    inLooseness: state.inLooseness,
    outMinDistance: state.outMinDistance,
    outMaxDistance: state.outMaxDistance,
    inMinDistance: state.inMinDistance,
    inMaxDistance: state.inMaxDistance,
    // PGF's relative branch computes both controls from angles and looseness.
    outControl: !state.relative && state.outMode === "control" ? state.outControl : null,
    inControl: !state.relative && state.inMode === "control" ? state.inControl : null
  };
}

export function createCurveToState() {
  return {
    active: false,
    relative: false,
    bendAngle: 30,
    out: 45,
    in: 135,
    outLooseness: 1,
    inLooseness: 1,
    outMinDistance: 0,
    outMaxDistance: Number.POSITIVE_INFINITY,
    inMinDistance: 0,
    inMaxDistance: Number.POSITIVE_INFINITY,
    outMode: "looseness",
    inMode: "looseness",
    outControl: null,
    inControl: null
  };
}

export function parseCurveControls(value) {
  const text = stripBalancedOuterBraces(String(value === true ? "" : value || "").trim());
  const match = text.match(/^([\s\S]+?)\s+and\s+([\s\S]+)$/);
  if (!match) return null;
  const out = match[1].trim();
  const incoming = match[2].trim();
  return out && incoming ? { out, in: incoming } : null;
}

export function constrainedCurveControlDistance(distance, minimum = 0, maximum = Number.POSITIVE_INFINITY) {
  let constrained = distance;
  if (Number.isFinite(minimum) && constrained < minimum) constrained = minimum;
  if (Number.isFinite(maximum) && constrained > maximum) constrained = maximum;
  return constrained;
}

export function tikzCurveControlDistance(from, to) {
  // tikz@to@compute@distance@main uses a quantized normal, two factors of
  // sixteen and integer division by (normal / 255), not Euclidean length.
  const sp = 65536;
  const spPerCm = sp * 72.27 / 2.54;
  const x = Math.abs(Math.round(to.x * spPerCm) - Math.round(from.x * spPerCm));
  const y = Math.abs(Math.round(to.y * spPerCm) - Math.round(from.y * spPerCm));
  if (x === 0 && y === 0) return 0;
  const angle = Math.atan2(y, x) * 180 / Math.PI;
  const normalX = Math.round(pgfCos(angle) * sp);
  const normalY = Math.round(pgfCos(angle - 90) * sp);
  const divisor = Math.trunc(Math.max(normalX, normalY) / 255);
  const dominant = normalX > normalY ? x : y;
  const length = 16 * Math.trunc(16 * dominant / divisor);
  return Math.trunc(Math.round(.3915 * sp) * length / sp) / spPerCm;
}

function setCurveControl(state, side, value) {
  const control = stripBalancedOuterBraces(String(value === true ? "" : value || "").trim());
  if (!control) return;
  state[`${side}Control`] = control;
  state[`${side}Mode`] = "control";
  state.active = true;
}

function setCurveLooseness(state, side, value) {
  state[`${side}Looseness`] = value;
  state[`${side}Mode`] = "looseness";
  state.active = true;
}

function applyCurveDistanceOption(state, key, distance) {
  if (!Number.isFinite(distance) || distance < 0) return;
  if (key === "distance") {
    setCurveDistanceRange(state, "out", distance, distance);
    setCurveDistanceRange(state, "in", distance, distance);
  } else if (key === "min distance") {
    setCurveDistanceRange(state, "out", distance, null);
    setCurveDistanceRange(state, "in", distance, null);
  } else if (key === "max distance") {
    setCurveDistanceRange(state, "out", null, distance);
    setCurveDistanceRange(state, "in", null, distance);
  } else if (key === "out distance") {
    setCurveDistanceRange(state, "out", distance, distance);
  } else if (key === "in distance") {
    setCurveDistanceRange(state, "in", distance, distance);
  } else if (key === "out min distance") {
    setCurveDistanceRange(state, "out", distance, null);
  } else if (key === "out max distance") {
    setCurveDistanceRange(state, "out", null, distance);
  } else if (key === "in min distance") {
    setCurveDistanceRange(state, "in", distance, null);
  } else if (key === "in max distance") {
    setCurveDistanceRange(state, "in", null, distance);
  }
  state.active = true;
}

function setCurveDistanceRange(state, side, minimum, maximum) {
  if (minimum !== null) state[`${side}MinDistance`] = minimum;
  if (maximum !== null) state[`${side}MaxDistance`] = maximum;
  state[`${side}Mode`] = "looseness";
}

function curveRelativeOption(value) {
  if (value === false) return false;
  if (value === true || value === undefined || value === null || value === "") return true;
  return !/^(?:false|0|no|off)$/i.test(String(value).trim());
}

function chordAngle(from = {}, to = {}) {
  return (Math.atan2((to.y || 0) - (from.y || 0), (to.x || 0) - (from.x || 0)) * 180) / Math.PI;
}

function numericOption(value, fallback) {
  if (value === true || value === undefined || value === null || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function stripBalancedOuterBraces(value) {
  let text = String(value || "").trim();
  while (text.startsWith("{") && text.endsWith("}") && enclosesWholeValue(text)) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

function stripTexComments(value) {
  return String(value || "")
    .split(/\r?\n/)
    .map((line) => {
      for (let index = 0; index < line.length; index += 1) {
        if (line[index] !== "%") continue;
        let escapes = 0;
        for (let cursor = index - 1; cursor >= 0 && line[cursor] === "\\"; cursor -= 1) escapes += 1;
        if (escapes % 2 === 0) return line.slice(0, index);
      }
      return line;
    })
    .join("\n");
}

function replaceCoordinatePlaceholder(source, macro, alias) {
  const parenthesized = new RegExp(`\\(\\s*\\\\${macro}\\s*\\)`, "g");
  const bare = new RegExp(`\\\\${macro}\\b`, "g");
  return source.replace(parenthesized, `(${alias})`).replace(bare, `(${alias})`);
}

function firstCoordinateIsAlias(segments, alias) {
  const first = segments.find((segment) => segment.kind !== "options");
  return first?.kind === "coordinate" && isTemplateAliasCoordinate(first.raw, alias);
}

function isTemplateAliasCoordinate(raw, alias) {
  let text = String(raw || "").trim().replace(/^\+\+?/, "").trim();
  while (text.startsWith("(") && text.endsWith(")")) text = text.slice(1, -1).trim();
  while (text.startsWith("{") && text.endsWith("}")) text = text.slice(1, -1).trim();
  return text === alias;
}

function enclosesWholeValue(text) {
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "{") depth += 1;
    else if (text[index] === "}") depth -= 1;
    if (depth === 0 && index < text.length - 1) return false;
  }
  return depth === 0;
}

export const tikzLibrary = {
  name: "topaths",
  status: "partial",
  implementedBy: "src/tikz/libraries/topaths.js:curveToSpecFromOptions/parseCustomToPathTemplate; src/engine/evaluate.js:customToPathEnvironment/flushCustomToPathNodes and edge curve coordinate resolution/node-border clipping",
  features: [
    "default curve-to angles out=45 and in=135",
    "bend left/right with relative chord directions",
    "out/in and relative angle controls",
    "looseness plus independent out/in looseness",
    "ordered loop path replacement, default or customized every loop, and cubic-timed labels",
    "distance and independent in/out exact distances",
    "min/max distance and independent in/out bounds",
    "source-ordered updates for distinct curve option keys",
    "explicit out control, in control, and paired controls",
    "mixed explicit and automatic control arms",
    "custom path-only to path templates for to and edge",
    "tikztostart and tikztotarget coordinate substitution",
    "tikztonodes reinsertion with template-owned nodes",
    "straight, orthogonal, relative preleg, and explicit cubic template geometry"
  ],
  implements: [
    "to",
    "edge",
    "loop", "loop above", "loop below", "loop left", "loop right", "every loop",
    "bend left",
    "bend right",
    "out",
    "in",
    "relative",
    "looseness",
    "out looseness",
    "in looseness",
    "distance",
    "min distance",
    "max distance",
    "out distance",
    "in distance",
    "out min distance",
    "out max distance",
    "in min distance",
    "in max distance",
    "out control",
    "in control",
    "controls",
    "to path",
    "tikztostart",
    "tikztotarget",
    "tikztonodes"
  ],
  localSource: "/usr/local/texlive/2025/texmf-dist/tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarytopaths.code.tex",
  localDoc: "/usr/local/texlive/2025/texmf-dist/doc/generic/pgf/pgfmanual-en-library-edges.tex",
  localSourceReviewed: "/usr/local/texlive/2025/texmf-dist/tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarytopaths.code.tex; /usr/local/texlive/2025/texmf-dist/tex/generic/pgf/frontendlayer/tikz/tikz.code.tex (to/edge collection, placeholders, and template execution); /usr/local/texlive/2025/texmf-dist/doc/generic/pgf/pgfmanual-en-library-edges.tex; /usr/local/texlive/2025/texmf-dist/doc/generic/pgf/pgfmanual-en-tikz-paths.tex; /usr/local/texlive/2025/texmf-dist/doc/generic/pgf/pgfmanual-en-tutorial-chains.tex",
  notes: "Reviewed locally on 2026-09-04. PGF initializes curve-to with out=45, in=135 and a 30-degree bend angle. Its base control distance is approximately 0.3915 times the endpoint distance, then each side applies its looseness and independent minimum/maximum clamp. Exact distance sets both bounds. Explicit controls replace distance computation independently per side; a later same-side looseness or distance key restores automatic computation. The relative branch computes controls from angles and looseness, matching the local PGF implementation even when explicit controls are also present. TikZ core collects to/edge nodes first, binds tikztostart and tikztotarget, executes the configured to path replacement, and expands tikztonodes at the replacement's chosen position. TikZKit now compiles path-only custom templates into ordinary path segments and reuses the shared path engine for node-border clipping, arrows, straight/orthogonal routing, relative prelegs, explicit cubic controls, and template/original node placement across both to and edge. Arbitrary pgfextra callbacks, execute-at-begin/end hooks, nested to/edge operations inside a template, arc/plot template bodies, and repeated identical-key timeline preservation remain partial."
};

tikzLibrary.implementedBy += "; src/engine/evaluate.js:resolveDynamicOptions for edge segments; src/engine/options.js:substituteDynamicOptionValues";
tikzLibrary.features.push("foreach-bound edge option keys resolved before to-path geometry");
tikzLibrary.localSourceReviewed += "; /usr/local/texlive/2025/texmf-dist/tex/generic/pgf/utilities/pgffor.code.tex (iteration variables are bound while each edge body is executed)";
tikzLibrary.notes += " Reviewed again on 2026-09-05 using the Bellman-Ford Beamer fixture: a slash-bound option variable whose value is `bend right` is expanded before curve-to selection, so both directed b/e edges receive independent cubic geometry and tangent-aligned arrow tips in every frame. The three selected-frame QA directories contain MacTeX, TikZKit, tikztosvg, and registered-diff artifacts. Arbitrary macro-generated comma lists and repeated identical-key timelines remain partial.";

tikzLibrary.implementedBy += "; src/tikz/libraries/topaths.js:selectToPath/toPathStyles; src/engine/evaluate.js:buildPath/flushCubicInlineNodes";
tikzLibrary.localSourceReviewed += "; tikzlibrarytopaths.code.tex:361-375 (loop replacement and every loop); tikz.code.tex:3032-3103 (separate edge paint versus grouped to)";
tikzLibrary.notes += " Reviewed 2026-12-03: a selected loop replaces the target with its source, including for an empty target. A later curve key restores the written destination. Directional styles, the every loop hook, cubic-time labels and edge-local arrow shortening are covered by native probes and browser comparisons. See docs/qa/2026-12-03-topaths-loops.md.";

tikzLibrary.implementedBy += "; src/engine/evaluate.js:measuredNodeRecord/addInlinePathNode/buildPath (inline edge sources)";
tikzLibrary.features.push("independent edges from inline nodes and coordinates without advancing the parent path");
tikzLibrary.localSourceReviewed += "; tikz.code.tex:2522-2555,2971-3113,4192-4205,5181-5184 (path group, edge source selector and point scanner); pgfmanual-en-tikz-shapes.tex (edge operation)";
tikzLibrary.notes += " For an independent edge, the last inline node or coordinate supplies the source without moving the path pen or relative origin. Named and anonymous borders, repeated edges and grouped labels are covered by native probes; see docs/qa/2026-12-03-inline-edge-origins.md.";
