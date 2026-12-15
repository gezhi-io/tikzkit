// The installed positioning library assigns a self anchor, a reference
// anchor, two direction signs and a scalar-only diagonal factor per key.
export const POSITIONING_ANCHORS = {
  above: { self: "south", reference: "north", x: 0, y: 1, factor: 1 },
  "above left": { self: "south east", reference: "north west", x: -1, y: 1, factor: Math.SQRT1_2 },
  "above right": { self: "south west", reference: "north east", x: 1, y: 1, factor: Math.SQRT1_2 },
  below: { self: "north", reference: "south", x: 0, y: -1, factor: 1 },
  "below left": { self: "north east", reference: "south west", x: -1, y: -1, factor: Math.SQRT1_2 },
  "below right": { self: "north west", reference: "south east", x: 1, y: -1, factor: Math.SQRT1_2 },
  left: { self: "east", reference: "west", x: -1, y: 0, factor: 1 },
  right: { self: "west", reference: "east", x: 1, y: 0, factor: 1 },
  "base left": { self: "base east", reference: "base west", x: -1, y: 0, factor: 1 },
  "base right": { self: "base west", reference: "base east", x: 1, y: 0, factor: 1 },
  "mid left": { self: "mid east", reference: "mid west", x: -1, y: 0, factor: 1 },
  "mid right": { self: "mid west", reference: "mid east", x: 1, y: 0, factor: 1 }
};

// The core "right of" family shares the eight compass vectors, but has
// neither the library's base/mid variants nor its border anchors.
const legacyVectors = new Map();
for (const [name, { x, y, factor }] of Object.entries(POSITIONING_ANCHORS)) {
  if (!/^(base|mid) /.test(name)) legacyVectors.set(name + " of", { x: x * factor, y: y * factor });
}

export function legacyPositioningDirection(key) {
  return legacyVectors.get(key);
}

// tikz@of overwrites the center reference but appends a polar shift.
// Keep the vector in radii until the final node distance is known.
export function appendLegacyPlacement(previous, direction, target) {
  return {
    target,
    x: (previous?.x ?? 0) + direction.x,
    y: (previous?.y ?? 0) + direction.y
  };
}

export function legacyDistanceComponent(value) {
  const radius = String(value ?? "1cm").split("and", 1)[0].trim();
  return /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(radius) ? radius + "pt" : radius;
}

export function normalizePositioningKey(key) {
  if (!key.startsWith("/tikz/") && !/\s{2,}/.test(key)) return key;
  const bare = key.replace(/^\/tikz\//, "").replace(/\s+/g, " ");
  return Object.hasOwn(POSITIONING_ANCHORS, bare) || legacyPositioningDirection(bare) ||
    ["node distance", "on grid", "at", "anchor"].includes(bare) ? bare : key;
}

export function positioningRegisterName(key) {
  if (key.startsWith("tikzkit prior ")) key = key.slice(14).replace(/ \d+$/, "");
  return key === "node distance" || key === "on grid" || legacyPositioningDirection(key) ? key : null;
}
