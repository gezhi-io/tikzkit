import { extractBalanced } from "../shared/balanced.js";
import { layoutNativeMath } from "../tex/mathBox.js";
import { layoutNativeTextRun } from "../tex/textBox.js";
import { estimateFormulaBox, texTextWidthCm } from "../tikz/textMetrics.js";

const ptPerCm = 72.27 / 2.54;

function cellBox(text, native) {
  const math = /^\$([\s\S]*)\$$/.exec(text);
  const box = native && (math ? layoutNativeMath(math[1]) : layoutNativeTextRun({ text }));
  if (box) return { text, width: box.width / ptPerCm, height: box.height / ptPerCm, depth: box.depth / ptPerCm };
  const width = math && estimateFormulaBox(text, 1)?.width;
  return { text, width: width || texTextWidthCm(text) };
}

// A column pair is one logical pgfplotstable column. Keep the boundary
// supplied by the number printer; it can be inside a nested TeX expression.
export function tabularCellTextLayout(raw, native = false) {
  const text = String(raw || "").trim();
  const marker = /^\\tikzkit(decimal|scifrag)(?=\{)/.exec(text);
  if (marker) {
    const first = extractBalanced(text, marker[0].length, "{", "}");
    const second = first && extractBalanced(text, first.end, "{", "}");
    if (second?.end === text.length) {
      const half = group => cellBox(group.content ? "$" + group.content + "$" : "", true);
      const left = half(first), right = half(second);
      return { alignment: marker[1] === "decimal" ? "decimal" : "scientific", left, right,
        width: left.width + right.width, height: Math.max(left.height || 0, right.height || 0),
        depth: Math.max(left.depth || 0, right.depth || 0) };
    }
  }
  return cellBox(text, native);
}

// SVG and the scene position a text item by its box center. TeX's tabular
// places every cell on the row baseline, even a script on an empty nucleus.
export function tabularCellCenterY(box, baseline, fallback) {
  return Number.isFinite(baseline) && box.height !== undefined
    ? baseline + (box.height - box.depth) / 2 : fallback;
}
