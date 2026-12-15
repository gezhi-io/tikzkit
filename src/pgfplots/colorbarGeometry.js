import { parseDimension } from "../engine/math.js";
import { parseOptions } from "../engine/options.js";
import { axisDescriptionPoint } from "./labels.js";

// pgfplots.code.tex: colorbar horizontal/left/right install *two* styles.
// Replacing "at" in every colorbar does not remove the later colorbar shift.
const presets = {
  horizontal: { at: "below south west", anchor: "north west", shift: { yshift: "-0.3cm" } },
  left: { at: "left of north west", anchor: "north east", shift: { xshift: "-0.3cm" } },
  right: { at: "right of north east", anchor: "north west", shift: { xshift: "0.3cm" } }
};

function dimension(raw, fallback, bounds) {
  if (raw == null || raw === true || String(raw).trim() === "") return fallback;
  const text = String(raw).trim();
  const parent = text.match(/^(?:([-+]?\d*\.?\d+)\s*\*\s*)?\\pgfkeysvalueof\{\/pgfplots\/parent axis (height|width)\}$/);
  const length = parent ? Number(parent[1] ?? 1) * bounds[parent[2]] : parseDimension(text, {});
  return Number.isFinite(length) && length > 0 ? length : fallback;
}

function shiftLength(value) {
  if (value == null || typeof value === "boolean") return 0;
  const length = parseDimension(String(value), {});
  return Number.isFinite(length) ? length : 0;
}

function colorbarShift(options, style, orientation) {
  const preset = presets[orientation].shift;
  let shifts = [preset];
  // An orientation key reinstalls the preset. Overrides inside the child
  // style run later, even if the parent supplied a replacement of its own.
  for (const layer of [options, style]) {
    for (const [key, value] of Object.entries(layer)) {
      if (key === "colorbar " + orientation) shifts = [preset];
      else if (key === "colorbar shift/.style") shifts = [parseOptions(value)];
      else if (key === "colorbar shift/.append style" || key === "colorbar shift/.prefix style") {
        shifts.push(parseOptions(value));
      }
    }
  }
  let x = 0, y = 0;
  for (const entry of [style, ...shifts]) {
    x += shiftLength(entry.xshift) + shiftLength(entry["/tikz/xshift"]);
    y += shiftLength(entry.yshift) + shiftLength(entry["/tikz/yshift"]);
  }
  return { x, y };
}

function compass(anchor) {
  return {
    x: anchor.includes("west") ? 0 : anchor.includes("east") ? 1 : .5,
    y: anchor.includes("south") ? 0 : anchor.includes("north") ? 1 : .5
  };
}

function parentPoint(options, style, orientation, bounds, outerEdge) {
  // A numeric "at" is evaluated late, in the parent's description space.
  // pgfplots@colorbar@position@hook looks up the origin under the inverse
  // child transform, cancelling both the user and preset translations.
  const frame = { origin: { x: bounds.minX, y: bounds.minY }, width: bounds.width, height: bounds.height };
  const raw = String(style.at ?? "").trim().replace(/^\{([\s\S]*)\}$/, "$1").trim();
  const numeric = raw && axisDescriptionPoint(raw.startsWith("(") ? raw : "(" + raw + ")", frame);
  if (numeric) return numeric;

  // TikZ freezes named coordinates at scan time. A mixed parent anchor
  // takes one dimension from the outer box (including titles), the other
  // from the inner frame. Matrix plots resolve that outer edge at draw time.
  const named = raw.match(/^\(?\s*parent axis\.(.+?)\s*\)?$/i);
  const anchor = named ? named[1].toLowerCase() : presets[orientation].at;
  const fraction = compass(anchor);
  const offset = colorbarShift(options, style, orientation);
  let x = bounds.minX + fraction.x * bounds.width;
  let y = bounds.minY + fraction.y * bounds.height;
  if (anchor.startsWith("above ")) y = outerEdge("maxY");
  if (anchor.startsWith("below ")) y = outerEdge("minY");
  if (anchor.startsWith("left of ")) x = outerEdge("minX");
  if (anchor.startsWith("right of ")) x = outerEdge("maxX");
  return { x: x + offset.x, y: y + offset.y };
}

export function colorbarBox(options, style, orientation, bounds, outerEdge) {
  const horizontal = orientation === "horizontal";
  const thickness = options["colorbar/width"];
  const width = dimension(style.width ?? (horizontal ? undefined : thickness), horizontal ? bounds.width : .5, bounds);
  const height = dimension(style.height ?? (horizontal ? thickness : undefined), horizontal ? .5 : bounds.height, bounds);
  const at = parentPoint(options, style, orientation, bounds, outerEdge);
  const anchor = compass(String(style.anchor || presets[orientation].anchor).trim().toLowerCase());
  const xMin = at.x - width * anchor.x;
  const yMin = at.y - height * anchor.y;
  return { xMin, xMax: xMin + width, yMin, yMax: yMin + height, width, height };
}
