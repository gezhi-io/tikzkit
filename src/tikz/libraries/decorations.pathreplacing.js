import { pathLength } from "../../engine/geometry.js";
import { evaluateMath, parseDimension, roundPoint } from "../../engine/math.js";
import { parseFinitePgfLength, pgfPointExpressionCm, SP_PER_CM } from "../../engine/units.js";
import { tikzBoolean } from "../../engine/options.js";
import { moveToCommand, lineToCommand, curveToCommand } from "../../engine/pathBuilder.js";
import {
  createPgfDecorationPathWalker, flattenDecorationPath, measureDecorationPath, pointOnPolyline
} from "../decorations/pathGeometry.js";

export const tikzLibrary = {
  "name": "decorations.pathreplacing",
  "status": "partial",
  "implementedBy": "src/tikz/libraries/decorations.pathreplacing.js:applyBraceDecoration/appendBraceLine/applyTicksDecoration/applyBorderDecoration/applyWavesDecoration/applySteppedDecoration/appendSteppedPath/appendPathReplacingWaves + src/tikz/decorations/pathGeometry.js:flattenDecorationPath/pointOnPolyline/measureDecorationPath/createPgfDecorationPathWalker + src/engine/units.js:literalCartesianPoint/pgfPointExpressionCm + src/engine/evaluate.js:addShowPathConstructionItems/addPostactionShowPathConstructionItems/postactionDecorationPathItems/showPathConstructionCallbackEnvironment",
  "localSource": "/usr/local/texlive/2025/texmf-dist/tex/generic/pgf/libraries/decorations/pgflibrarydecorations.pathreplacing.code.tex",
  "localDoc": "/usr/local/texlive/2025/texmf-dist/doc/generic/pgf/pgfmanual-en-library-decorations.tex",
  "localSourceReviewed": "/usr/local/texlive/2025/texmf-dist/tex/generic/pgf/libraries/decorations/pgflibrarydecorations.pathreplacing.code.tex; /usr/local/texlive/2025/texmf-dist/tex/generic/pgf/modules/pgfmoduledecorations.code.tex; /usr/local/texlive/2025/texmf-dist/tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarydecorations.code.tex; /usr/local/texlive/2025/texmf-dist/tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarydecorations.pathreplacing.code.tex; /usr/local/texlive/2025/texmf-dist/doc/generic/pgf/pgfmanual-en-library-decorations.tex; /usr/local/texlive/2025/texmf-dist/tex/generic/pgf/math/pgfmathfunctions.misc.code.tex",
  "features": [
    "brace path replacement",
    "mirror",
    "raise",
    "amplitude",
    "aspect",
    "whole remaining subpath length in the initial tangent direction",
    "recursive cubic brace length with exact initial tangent",
    "ticks path replacement",
    "ticks segment length",
    "ticks amplitude",
    "ticks local line and curve tangents",
    "ticks final input frame",
    "ticks mirror and raise transforms",
    "scaled-point decoration state boundaries",
    "curved post-section progress",
    "border path replacement",
    "border segment length",
    "border amplitude",
    "border angle",
    "border tick, last, and final states",
    "border last-state amplitude boundary",
    "border pre length and post length",
    "border mirror and raise transforms",
    "border local line and curve tangents",
    "path-replacing consumed-state post boundary",
    "fixed-radius waves path replacement",
    "fixed waves pre length and post length",
    "fixed waves mirror and raise transforms",
    "fixed waves complete-state boundary",
    "expanding waves path replacement",
    "waves segment length",
    "waves radius",
    "waves angle",
    "expanding waves pre length and post length",
    "expanding waves mirror and raise transforms",
    "expanding waves exact-endpoint state boundary",
    "show path construction callbacks",
    "moveto/lineto/curveto/closepath code",
    "input segment first/last/support coordinates",
    "supported decorate postactions preserve source path",
    "named postaction styles",
    "source paint-state inheritance for callbacks",
    "callback every node/nodes font inheritance"
  ],
  "implements": [
    "brace path replacement",
    "mirror",
    "raise",
    "amplitude",
    "aspect",
    "whole remaining subpath length in the initial tangent direction",
    "recursive cubic brace length with exact initial tangent",
    "ticks path replacement",
    "ticks segment length",
    "ticks amplitude",
    "ticks local line and curve tangents",
    "ticks final input frame",
    "ticks mirror and raise transforms",
    "scaled-point decoration state boundaries",
    "curved post-section progress",
    "border path replacement",
    "border segment length",
    "border amplitude",
    "border angle",
    "border tick, last, and final states",
    "border last-state amplitude boundary",
    "border pre length and post length",
    "border mirror and raise transforms",
    "border local line and curve tangents",
    "path-replacing consumed-state post boundary",
    "fixed-radius waves path replacement",
    "fixed waves pre length and post length",
    "fixed waves mirror and raise transforms",
    "fixed waves complete-state boundary",
    "expanding waves path replacement",
    "waves segment length",
    "waves radius",
    "waves angle",
    "expanding waves pre length and post length",
    "expanding waves mirror and raise transforms",
    "expanding waves exact-endpoint state boundary",
    "show path construction callbacks",
    "moveto/lineto/curveto/closepath code",
    "input segment first/last/support coordinates",
    "supported decorate postactions preserve source path",
    "named postaction styles",
    "source paint-state inheritance for callbacks",
    "callback every node/nodes font inheritance"
  ],
  "notes": "Brace replacement mirrors PGF's remaining-distance state: it measures the complete decorated subpath, then draws the replacement in the initial tangent frame. Curved input now reuses PGF's always-split, recursive 1pt chord-threshold measurement and takes the initial direction from the cubic's first support point, rather than from a sampled chord. mirror, raise, amplitude, and aspect are supported. Permanent flowchart, mathematics, and physics evidence is in docs/qa/2026-09-04-pathreplacing-brace-curves.md. `ticks`, `border`, fixed-radius and expanding waves compare segment widths, amplitudes and remainders in scaled points. Literal Cartesian vertices retain the distinction between physical dimensions and basis multiples, including postactions. The final tick uses the current input frame. The border last state requires a positive remainder at least one amplitude wide. Fixed-radius `waves` needs a full segment; `expanding waves` reserves the initial segment and draws strictly before the main-section endpoint, even for a 1sp remainder. Straight and cubic inputs share a tangent walker with mirror, raise, angle, radius, pre/post line sections and a 32768-state limit. A curved post section advances over the unused width before drawing its outgoing line. General transforms and curve lengths are approximate. Evidence: docs/qa/2026-12-15-decoration-states.md. `show path construction` invokes moveto/lineto/curveto/closepath callback code against original input-segment first, last, and cubic support points, reusing the normal TikZ command interpreter with the decoration transform disabled. It resolves the documented named `postaction=style` form, preserves the foreground source path, and lets callback draw/fill commands inherit the source paint state while stripping nested decoration/registration behavior. Callback labels materialize inherited `every node` and `nodes` fonts into their SVG FontSpec, so the documented `font=\\tiny` callback style controls physical text size rather than only layout scale. Arbitrary TeX-only callback bodies, low-level PGF point macros, arbitrary postaction keys, and custom decoration transforms remain partial."
};

export function applyBraceDecoration(commands, decoration, env) {
  const replaced = [];
  let subpath = [];

  const flushSubpath = () => {
    if (!subpath.length) return;
    const startsWithMove = subpath[0]?.type === "moveTo";
    const hasDrawableSegment = subpath.some((command) => ["lineTo", "quadTo", "curveTo", "closePath"].includes(command.type));
    if (!startsWithMove || !hasDrawableSegment) {
      replaced.push(...subpath);
      subpath = [];
      return;
    }

    // PGF's brace state consumes the whole remaining decorated subpath. Its
    // coordinate frame stays aligned to the initial tangent, even for a
    // polyline, so the replacement endpoint is the total traversal length
    // along that initial direction rather than the source subpath endpoint.
    const points = flattenDecorationPath(subpath);
    const start = points[0];
    const length = pathLength(points);
    const initial = pointOnPolyline(points, 0);
    const tangent = initial?.normal
      ? { x: initial.normal.y, y: -initial.normal.x }
      : null;
    if (!start || !tangent || Math.hypot(tangent.x, tangent.y) <= 1e-12 || length <= 1e-12) {
      replaced.push(...subpath);
      subpath = [];
      return;
    }
    appendBraceLine(replaced, start, {
      x: start.x + tangent.x * length,
      y: start.y + tangent.y * length
    }, decoration, env);
    subpath = [];
  };

  for (const command of commands) {
    if (command.type === "moveTo") {
      flushSubpath();
      subpath.push(command);
      continue;
    }
    if (subpath.length && ["lineTo", "quadTo", "curveTo", "closePath"].includes(command.type)) {
      subpath.push(command);
      if (command.type === "closePath") flushSubpath();
      continue;
    }
    flushSubpath();
    replaced.push(command);
  }
  flushSubpath();
  return replaced.length ? replaced : commands;
}

export function applyTicksDecoration(commands, decoration, env, survey) {
  return applySteppedDecoration("ticks", commands, decoration, env, survey);
}

export function applyBorderDecoration(commands, decoration, env, survey) {
  return applySteppedDecoration("border", commands, decoration, env, survey);
}

export function applyWavesDecoration(commands, decoration, env, survey) {
  const kind = tikzBoolean(decoration["expanding waves"]) ? "expanding waves" : "waves";
  return applySteppedDecoration(kind, commands, decoration, env, survey);
}

function stateWidth(raw, env) {
  // Preserve the public drawing units, but make all state transitions on
  // dimensions scanned by TeX, not an epsilon applied to a ratio in cm.
  const scanned = pgfPointExpressionCm(raw, env);
  const cm = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:pt|cm|mm|in)?$/.test(String(raw).trim())
    ? parseFinitePgfLength(raw, env, scanned) : scanned;
  return { cm: Math.max(0, cm), sp: Math.max(0, Math.round(scanned * SP_PER_CM)) };
}

const MAX_STATES = 32768;

function applySteppedDecoration(kind, commands, decoration, env, survey = {}) {
  const step = stateWidth(decoration["segment length"] ?? "10pt", env);
  if (!(step.sp > 0)) {
    survey.diagnostics?.push({ severity: "warning", code: "decoration-step", message: "Decoration segment length must be positive." });
    return commands;
  }
  const pre = stateWidth(decoration["pre length"] ?? "0pt", env);
  const post = stateWidth(decoration["post length"] ?? "0pt", env);
  const amplitude = stateWidth(decoration.amplitude ?? "2.5pt", env);
  const angleDegrees = evaluateMath(String(decoration.angle ?? "45"), env.variables || {});
  const spec = {
    kind, step, pre, post, amplitude,
    angle: (Number.isFinite(angleDegrees) ? angleDegrees : 45) * Math.PI / 180,
    radius: Math.max(0, parseFinitePgfLength(decoration.radius ?? decoration["start radius"] ?? "2.5pt", env, 0)),
    sign: tikzBoolean(decoration.mirror) ? -1 : 1,
    raise: parseFinitePgfLength(decoration.raise ?? "0", env, 0)
  };

  const replaced = [];
  let subpath = [];
  const flush = () => {
    if (subpath.length > 1) {
      const path = measureDecorationPath(subpath, survey.scannedPoints);
      if (path.lengthSp - pre.sp - post.sp > MAX_STATES * step.sp) {
        survey.diagnostics?.push({ severity: "warning", code: "decoration-state-limit", message: "Decoration exceeds " + MAX_STATES + " states." });
        replaced.push(...subpath);
      } else if (path.lengthSp > 0) {
        // pgf@protocolsizes sees the original path (including controls)
        // before replacement. Its pen affects the paper, not the drawing.
        if (survey.boundsMoves) {
          for (const command of subpath) survey.boundsMoves.push(command);
        }
        appendSteppedPath(replaced, path, spec);
      } else {
        replaced.push(...subpath);
      }
    } else if (subpath.length) replaced.push(subpath[0]);
    subpath = [];
  };
  for (const command of commands) {
    if (command.type === "moveTo") {
      flush();
      subpath.push(command);
    } else if (subpath.length && ["lineTo", "quadTo", "curveTo", "closePath"].includes(command.type)) {
      subpath.push(command);
      if (command.type === "closePath") flush();
    } else {
      flush();
      replaced.push(command);
    }
  }
  flush();
  return replaced;
}

function appendSteppedPath(commands, { points, segments, lengthSp }, spec) {
  const { kind, step, pre, post, amplitude } = spec;
  const activeSp = Math.max(0, lengthSp - pre.sp - post.sp);
  const walker = createPgfDecorationPathWalker(points, activeSp / SP_PER_CM, segments);
  if (pre.sp > 0) {
    walker.advance(pre.cm, pre.sp);
    commands.push(moveToCommand(roundPoint(points[0])), lineToCommand(roundPoint(walker.frame())));
  }

  // pgflibrarydecorations.pathreplacing: a full width always runs. Expanding
  // waves reserve the first width without painting, then their zero-width
  // "last" state requires *positive* remaining distance. A border's last
  // state instead consumes one amplitude. Ticks paint in "final" as well.
  const count = Math.floor(activeSp / step.sp);
  let remainingSp = activeSp - count * step.sp;
  for (let index = 0; index < count; index++) {
    if (kind !== "expanding waves" || index > 0) appendState(commands, walker.frame(), index * step.cm, spec);
    walker.advance(step.cm, step.sp);
  }
  if (kind === "ticks" && activeSp > 0) {
    appendState(commands, walker.finalFrame(), count * step.cm, spec);
  } else if (remainingSp > 0) {
    if (kind === "border" && remainingSp >= amplitude.sp) {
      appendState(commands, walker.frame(), count * step.cm, spec);
      walker.advance(amplitude.cm, amplitude.sp);
      remainingSp -= amplitude.sp;
    } else if (kind === "expanding waves" && count > 0) {
      appendState(commands, walker.frame(), count * step.cm, spec);
    }
  }
  if (post.sp > 0) {
    // PGF moves through the unused width before computing the outgoing
    // point on a cubic. On a line movealonginputsegment is a no-op.
    if (walker.onCurve() && remainingSp) walker.advance(remainingSp / SP_PER_CM, remainingSp);
    commands.push(moveToCommand(roundPoint(walker.frame())), lineToCommand(roundPoint(points.at(-1))));
  } else if (kind !== "ticks") {
    commands.push(moveToCommand(roundPoint(points.at(-1))));
  }
}

function appendState(commands, point, distance, spec) {
  const tangent = { x: point.normal.y, y: -point.normal.x };
  const normal = { x: point.normal.x * spec.sign, y: point.normal.y * spec.sign };
  const local = (along, across) => roundPoint({
    x: point.x + tangent.x * along + normal.x * (spec.raise + across),
    y: point.y + tangent.y * along + normal.y * (spec.raise + across)
  });
  if (spec.kind === "ticks") {
    commands.push(moveToCommand(local(0, spec.amplitude.cm)), lineToCommand(local(0, -spec.amplitude.cm)));
  } else if (spec.kind === "border") {
    commands.push(moveToCommand(local(0, 0)), lineToCommand(local(
      spec.amplitude.cm * Math.cos(spec.angle), spec.amplitude.cm * Math.sin(spec.angle)
    )));
  } else {
    appendPathReplacingWaves(commands, local, tangent, normal, distance, spec);
  }
}

function appendPathReplacingWaves(commands, local, tangent, normal, distance, spec) {
  const expanding = spec.kind === "expanding waves";
  const radius = expanding ? distance : spec.radius;
  if (!(radius > 0)) return;
  const center = local(expanding ? -distance : spec.step.cm - radius, 0);
  appendOrientedCircularArc(commands, center, tangent, normal, radius, spec.angle, -spec.angle);
}

function appendOrientedCircularArc(commands, center, tangent, normal, radius, startAngle, endAngle) {
  const steps = Math.max(1, Math.ceil(Math.abs(endAngle - startAngle) / (Math.PI / 2)));
  const pointAt = (angle) => ({
    x: center.x + radius * (tangent.x * Math.cos(angle) + normal.x * Math.sin(angle)),
    y: center.y + radius * (tangent.y * Math.cos(angle) + normal.y * Math.sin(angle))
  });
  const derivativeAt = (angle) => ({
    x: radius * (-tangent.x * Math.sin(angle) + normal.x * Math.cos(angle)),
    y: radius * (-tangent.y * Math.sin(angle) + normal.y * Math.cos(angle))
  });
  commands.push(moveToCommand(roundPoint(pointAt(startAngle))));
  for (let index = 1; index <= steps; index += 1) {
    const fromAngle = startAngle + ((endAngle - startAngle) * (index - 1)) / steps;
    const toAngle = startAngle + ((endAngle - startAngle) * index) / steps;
    const k = (4 / 3) * Math.tan((toAngle - fromAngle) / 4);
    const from = pointAt(fromAngle);
    const to = pointAt(toAngle);
    const fromDerivative = derivativeAt(fromAngle);
    const toDerivative = derivativeAt(toAngle);
    commands.push(curveToCommand(
      roundPoint({ x: from.x + k * fromDerivative.x, y: from.y + k * fromDerivative.y }),
      roundPoint({ x: to.x - k * toDerivative.x, y: to.y - k * toDerivative.y }),
      roundPoint(to)
    ));
  }
}

function appendBraceLine(commands, from, to, decoration, env) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-12) {
    commands.push({ type: "moveTo", x: from.x, y: from.y });
    return;
  }
  const raise = parseFinitePgfLength(decoration.raise || "0", env, 0);
  const mirrored = decoration.mirror === true || String(decoration.mirror).trim() === "true";
  const side = mirrored ? -1 : 1;
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy * side;
  const ny = ux * side;
  const amplitude = Math.max(
    0,
    parseFinitePgfLength(decoration.amplitude ?? "2.5pt", env, parseDimension("2.5pt", env.variables))
  );
  if (amplitude <= 1e-12) {
    const p0 = bracePoint(from, ux, uy, nx, ny, 0, raise);
    const p1 = bracePoint(from, ux, uy, nx, ny, length, raise);
    commands.push({ type: "moveTo", x: p0.x, y: p0.y });
    commands.push({ type: "lineTo", x: p1.x, y: p1.y });
    return;
  }

  const aspectRaw = evaluateMath(decoration.aspect ?? "0.5", env.variables);
  const aspect = Number.isFinite(aspectRaw) ? Math.min(0.95, Math.max(0.05, aspectRaw)) : 0.5;
  const apexDistance = length * aspect;
  const beforeCurl = Math.min(amplitude, Math.max(0, apexDistance / 2));
  const afterCurl = Math.min(amplitude, Math.max(0, (length - apexDistance) / 2));
  const point = (distance, normalOffset) => bracePoint(from, ux, uy, nx, ny, distance, raise + normalOffset);
  const pushLineTo = (distance, normalOffset) => {
    const previous = commands.at(-1);
    const p = point(distance, normalOffset);
    if (previous && Math.hypot((previous.x ?? 0) - p.x, (previous.y ?? 0) - p.y) < 1e-9) return;
    commands.push({ type: "lineTo", x: p.x, y: p.y });
  };
  const pushCurveTo = (c1Distance, c1Normal, c2Distance, c2Normal, endDistance, endNormal) => {
    const c1 = point(c1Distance, c1Normal);
    const c2 = point(c2Distance, c2Normal);
    const end = point(endDistance, endNormal);
    commands.push({
      type: "curveTo",
      x1: c1.x,
      y1: c1.y,
      x2: c2.x,
      y2: c2.y,
      x: end.x,
      y: end.y
    });
  };

  const start = point(0, 0);
  commands.push({ type: "moveTo", x: start.x, y: start.y });
  pushCurveTo(
    beforeCurl * 0.15,
    amplitude * 0.3,
    beforeCurl * 0.5,
    amplitude * 0.5,
    beforeCurl,
    amplitude * 0.5
  );
  pushLineTo(apexDistance - beforeCurl, amplitude * 0.5);
  pushCurveTo(
    apexDistance - beforeCurl * 0.5,
    amplitude * 0.5,
    apexDistance - beforeCurl * 0.15,
    amplitude * 0.7,
    apexDistance,
    amplitude
  );
  pushCurveTo(
    apexDistance + afterCurl * 0.15,
    amplitude * 0.7,
    apexDistance + afterCurl * 0.5,
    amplitude * 0.5,
    apexDistance + afterCurl,
    amplitude * 0.5
  );
  pushLineTo(length - afterCurl, amplitude * 0.5);
  pushCurveTo(
    length - afterCurl * 0.5,
    amplitude * 0.5,
    length - afterCurl * 0.15,
    amplitude * 0.3,
    length,
    0
  );
}

function bracePoint(origin, ux, uy, nx, ny, distance, normalDistance) {
  return roundPoint({
    x: origin.x + ux * distance + nx * normalDistance,
    y: origin.y + uy * distance + ny * normalDistance
  });
}
