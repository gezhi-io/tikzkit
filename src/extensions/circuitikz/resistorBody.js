import { roundNumber } from "../../engine/math.js";
import { pgfFixedVectorLength } from "../../engine/pgf-fixed-math.js";
import { pgfFixedMultiply, pgfFixedReciprocal } from "../../engine/pgf-fixed-point.js";
import { TIKZ_UNIT, lineWidthFromPt } from "../../tikz/metrics.js";
import { bipoleFrame, bipoleRegisters, scaledRegister, SP_PER_CM, toSp } from "./bipoleGeometry.js";
import { fixedResistorItem } from "./resistors.js";

const half = sp => Math.trunc(sp / 2);

// PGF halves its saved width and divides the zig step as integer TeX lengths.
// Both calculations start from the full width, before the shape transform.
export function resistorBodyRegisters(kind, prefix, keys, variables, shapeScale) {
  const { cm, scaledRlen, number, thickness, fill } = bipoleRegisters("resistors", keys, variables, shapeScale);
  const width = scaledRegister(number(prefix + "width", number("resistors/width", .8)), scaledRlen);
  const zigs = Math.max(1, Math.min(4096, Math.round(number("resistors/zigs", 3))));
  const stub = number("resistors/zigzag stub", 0), stubSp = scaledRegister(stub, width);
  const halfHeight = (key, fallback) => half(scaledRegister(number(prefix + key, fallback), scaledRlen));
  return { width, cm, halfHeight, number, settings: { kind, bodyLength: cm(2 * half(width)),
    shapeScale, zigs, stub, zigStub: cm(stubSp), zigStep: cm(Math.trunc((width - 2 * stubSp) / (4 * zigs))),
    thickness, modifierThickness: number("resistors/modifier thickness", 1), fill } };
}

export function resistorBodyPath(geometry, settings, pathStyle, fill, inverted, mirrored) {
  const frame = bipoleFrame(geometry, inverted, mirrored);
  const { kind, thickness, halfNormal, bodyLength, zigs, zigStep, zigStub, shapeScale } = settings;
  const wireWidth = pathStyle.lineWidth ?? lineWidthFromPt(.4);
  const penSp = scaledRegister(thickness, toSp(wireWidth / TIKZ_UNIT));
  const lineWidth = roundNumber(penSp * TIKZ_UNIT / SP_PER_CM);
  // CircuitikZ starts component drawing with arrows and corner arcs reset,
  // but inherits the surrounding dash and opacity (pgfcirc.defines.tex).
  const { dashArray, dashLineCap, opacity, fillOpacity, strokeOpacity } = pathStyle;
  const paint = { dashArray, dashLineCap, opacity, fillOpacity, strokeOpacity };
  if (kind === "european") {
    const body = fixedResistorItem(frame, settings,
      { ...pathStyle, lineWidth: wireWidth }, fill, inverted, mirrored);
    // pgfpathrectanglecorners emits a PDF rectangle for an identity matrix.
    // Its transformed path starts at the opposite corner (visible for dashes).
    const identity = frame.u.x * (inverted ? -1 : 1) === 1 && frame.u.y === 0 &&
      frame.n.y * (mirrored ? -1 : 1) === 1 && shapeScale === 1;
    if (!identity) {
      const [a, b, c, d, close] = body.commands;
      body.commands = [{ ...c, type: "moveTo" }, d, { ...a, type: "lineTo" }, b, close];
    }
    return { ...body, style: { ...paint, ...body.style, lineWidth } };
  }

  // pgf@circ@zigzag adds successive integer steps from the saved LEFT edge;
  // it does not center the rounded zigzag or move the wiper onto a peak.
  const { point } = frame;
  const axisLength = pgfFixedVectorLength(shapeScale * frame.u.x, shapeScale * frame.u.y);
  const adjustment = axisLength ? pgfFixedReciprocal(axisLength) : 0;
  const overlap = scaledRegister(pgfFixedMultiply(adjustment, .5), penSp) * shapeScale / SP_PER_CM;
  let x = -bodyLength / 2;
  const commands = [{ type: "moveTo", ...point(x - overlap, 0) }];
  const line = (along, normal) => commands.push({ type: "lineTo", ...point(along, normal) });
  x += zigStub;
  if (zigStub > 0) line(x - overlap, 0);
  for (let i = 0; i < 2 * zigs; i++) line(x + (2 * i + 1) * zigStep, i % 2 ? -halfNormal : halfNormal);
  x += 4 * zigs * zigStep;
  line(x + overlap, 0);
  if (zigStub > 0) line(x + zigStub + overlap, 0);
  return { type: "path", resistorKind: kind, zigs, paintAfterPath: true, commands,
    style: { ...paint, stroke: pathStyle.stroke || "black", fill: "none", lineWidth,
      lineCap: pathStyle.lineCap, lineJoin: "bevel", markerStart: undefined, markerEnd: undefined } };
}
