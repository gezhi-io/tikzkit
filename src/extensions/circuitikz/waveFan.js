import { closePathCommand, createPathBuilder, lineToCommand, moveToCommand } from "../../engine/pathBuilder.js";
import { scaleCm } from "./monopoles.js";

// PGF clips the pen, not just the circle centerlines. Keep the triangle
// separate so the same path also contributes the correct unclipped bounds.
export function clippedWaveFan({ x, y, endX, halfHeight, radiusIncrement, first, last }) {
  const clipCommands = [moveToCommand(x, y), lineToCommand(endX, y + halfHeight),
    lineToCommand(endX, y - halfHeight), closePathCommand()];
  const path = createPathBuilder();
  for (let n = first; n >= last; n--) {
    const r = n * radiusIncrement, k = scaleCm(r, .55228475);
    path.moveTo(x + r, y)
      .curveTo(x + r, y + k, x + k, y + r, x, y + r)
      .curveTo(x - k, y + r, x - r, y + k, x - r, y)
      .curveTo(x - r, y - k, x - k, y - r, x, y - r)
      .curveTo(x + k, y - r, x + r, y - k, x + r, y).closePath();
  }
  return { commands: path.build(), clipCommands };
}
