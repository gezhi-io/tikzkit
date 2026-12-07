import { extractBalanced } from "../../shared/balanced.js";
import { layoutNativeMath } from "../../tex/mathBox.js";
import { ptPoint } from "./markedTabular.js";

export function lowerMeasuredArray(body) {
  const inline = body.trim().match(/^\$([\s\S]*)\$$/);
  if (!inline || !inline[1].includes("\\begin{array}")) return null;
  const overlays = [];
  let equation = inline[1].replace(/\\begin\{tikzpicture\}\s*\[([^\]]*)\]([\s\S]*?)\\end\{tikzpicture\}/g,
    (picture, options, commands) => {
      if (!options.split(",").some(opt => opt.trim() === "overlay")) return picture;
      overlays.push(commands.trim());
      // A zero-width picture is still an ordinary atom for math glue.
      return "{}";
    }).trim();
  // KaTeX's array parser accepts literal l/c/r preambles, not TeX's
  // repetition shorthand. Expand it only inside the column declaration.
  const begin = /\\begin\{array\}\s*/.exec(equation);
  if (!begin) return null;
  const preamble = extractBalanced(equation, begin.index + begin[0].length, "{", "}");
  if (!preamble) return null;
  const columns = preamble.content.replace(/\*\s*(?:\{(\d+)\}|(\d))\s*\{([lcr]+)\}/g,
    (repeat, braced, token, spec) => Number(braced || token) * spec.length <= 256
      ? spec.repeat(Number(braced || token)) : repeat);
  equation = equation.slice(0, preamble.start) + "{" + columns + "}" + equation.slice(preamble.end);

  let plain = "", cursor = 0;
  const marks = new Map();
  const command = /\\tikzmark\s*(?=\{)/g;
  let match;
  while ((match = command.exec(equation))) {
    const name = extractBalanced(equation, command.lastIndex, "{", "}");
    if (!name) return null;
    const contentStart = name.end + equation.slice(name.end).match(/^\s*/)[0].length;
    const content = extractBalanced(equation, contentStart, "{", "}");
    if (!content) return null;
    plain += equation.slice(cursor, match.index);
    marks.set(plain.length, { name: name.content.trim(), text: content.content.trim() });
    plain += "{}";
    cursor = command.lastIndex = content.end;
  }
  if (!marks.size) return null;
  plain += equation.slice(cursor);
  const box = layoutNativeMath(plain, { markOffsets: [...marks.keys()] });
  if (box?.positions.length !== marks.size) return null;

  const statements = ["\\begin{tikzpicture}",
    "\\path[use as bounding box] " + ptPoint(0, -box.depth) + " rectangle " + ptPoint(box.width, box.height) + ";",
    "\\node[inner sep=0pt,outer sep=0pt] at " + ptPoint(box.width / 2, (box.height - box.depth) / 2)
      + " {$" + plain + "$};"];
  for (const { offset, x, y } of box.positions) {
    const mark = marks.get(offset);
    statements.push("\\node[anchor=base] (" + mark.name + ") at " + ptPoint(x, -y) + " {" + mark.text + "};");
  }
  statements.push(...overlays, "\\end{tikzpicture}");
  return statements.join("\n");
}
