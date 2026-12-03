import { formatSvgNumber as format } from "./format.js";

export function wrapNodeRotation(svg, item, unit) {
  if (!item.rotation) return svg;
  const cx = format(item.x * unit);
  const cy = format(-item.y * unit);
  return `<g transform="rotate(${format(-item.rotation)} ${cx} ${cy})">${svg}</g>`;
}

export function wrapTextTransform(svg, item, unit) {
  if (!item.textLinearTransform) return wrapNodeRotation(svg, item, unit);
  const { a, b, c, d } = item.textLinearTransform;
  if (a === 1 && b === 0 && c === 0 && d === 1) return svg;
  // The box centre is already in page coordinates. Conjugate the shape's
  // linear transform about it and switch from TikZ's y-up to SVG's y-down.
  const x = item.x * unit, y = -item.y * unit;
  const matrix = [a, -b, -c, d, (1 - a) * x + c * y, b * x + (1 - d) * y];
  return `<g transform="matrix(${matrix.map(format).join(" ")})">${svg}</g>`;
}
