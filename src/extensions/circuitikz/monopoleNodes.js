import { createBoundingBoxShape } from "../../scene/shapes.js";
import { bareAntennaGeometry, bareAntennaLocalAnchor, bareAntennaParts } from "./bareAntennas.js";
import { legacyAntennaGeometry, legacyAntennaLocalAnchor, legacyAntennaParts } from "./legacyAntennas.js";
import { circuitikzGroundGeometry, circuitikzGroundLocalAnchor, circuitikzGroundParts } from "./grounds.js";
import { circuitikzSupplyGeometry, circuitikzSupplyLocalAnchor, circuitikzSupplyParts } from "./powerSupplies.js";
import { bareAntennaKinds, isSupplyKind, legacyAntennaKinds, rfWaveKinds } from "./monopoles.js";
import { rfWaveGeometry, rfWaveLocalAnchor, rfWaveParts } from "./rfWaves.js";

const compass = ["center", "north", "north east", "east", "south east", "south", "south west", "west", "north west", "text"];
const sides = [...compass, "left", "right"];
const bare = { shape: "circuitikzAntenna", anchors: [...sides, "top", "bottom"],
  geometry: bareAntennaGeometry, anchor: bareAntennaLocalAnchor, parts: bareAntennaParts };
const withWaves = { ...bare, anchors: [...bare.anchors, "waves"] };
const wave = { shape: "circuitikzRfWave", anchors: bare.anchors,
  geometry: rfWaveGeometry, anchor: rfWaveLocalAnchor, parts: rfWaveParts };
const legacy = { shape: "circuitikzAntenna", anchors: compass,
  geometry: legacyAntennaGeometry, anchor: legacyAntennaLocalAnchor, parts: legacyAntennaParts };
const supply = { shape: "circuitikzSupply", anchors: sides,
  geometry: circuitikzSupplyGeometry, anchor: circuitikzSupplyLocalAnchor, parts: circuitikzSupplyParts };
const ground = { shape: "ground", anchors: sides,
  geometry: circuitikzGroundGeometry, anchor: circuitikzGroundLocalAnchor,
  parts: (g, options, env, style) => circuitikzGroundParts(g.kind, g, options, env, style) };

const monopoleShapes = new Set([ground.shape, supply.shape, bare.shape, wave.shape]);
export const isMonopoleShape = shape => monopoleShapes.has(shape);

export function monopoleModel(kind) {
  if (rfWaveKinds.has(kind)) return wave;
  if (kind === "bareTXantenna" || kind === "bareRXantenna") return withWaves;
  if (bareAntennaKinds.has(kind)) return bare;
  if (legacyAntennaKinds.has(kind)) return legacy;
  return isSupplyKind(kind) ? supply : ground;
}

export function monopolePaintItems(g, options, env, style, transform, canvasScale, mapCommands) {
  const items = [];
  for (const { clipCommands, ...part } of monopoleModel(g.kind).parts(g, options, env, style, transform, canvasScale)) {
    const item = { ...part, commands: mapCommands(part.commands) };
    if (clipCommands) {
      // PGF surveys the triangle before activating it. The full circles
      // painted inside it must neither grow the picture nor clip later wires.
      const clip = { commands: mapCommands(clipCommands) };
      if (!env.pictureBoundsDisabled) items.push(createBoundingBoxShape(clip.commands));
      item.scopeClips = [...(env.scopeClips || []), clip];
      item.excludeFromBounds = true;
    }
    items.push(item);
  }
  return items;
}
