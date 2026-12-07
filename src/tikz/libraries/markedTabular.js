import { parseDimension } from "../../engine/math.js";
import { layoutNativeTextRun } from "../../tex/textBox.js";
import { splitMathMatrixTopLevel } from "../mathMatrixSyntax.js";

const pt = value => Number(value.toFixed(5)) + "pt";
export const ptPoint = (x, y) => "(" + pt(x) + "," + pt(y) + ")";

function register(source, name, fallback) {
  const pattern = new RegExp(String.raw`\\setlength\s*\{?\\` + name
    + String.raw`\}?\s*\{\s*([+-]?[\d.]+\s*(?:pt|in|cm|mm))\s*\}`, "g");
  const value = [...source.matchAll(pattern)].at(-1)?.[1];
  return value ? parseDimension(value) / parseDimension("1pt") : fallback;
}

const spaceWidth = layoutNativeTextRun({ text: " " }).width;

function measureCell(source) {
  let width = 0, height = 0, depth = 0;
  const parts = [];
  const tokens = source.trim().replace(/\s+/g, " ").split(/(\\tikzmark\s*\{[^{}]+\})/);
  for (const token of tokens) {
    if (!token) continue;
    const mark = token.match(/^\\tikzmark\s*\{([^{}]+)\}$/);
    if (mark) {
      parts.push({ mark: mark[1].trim(), x: width });
      continue;
    }
    const box = layoutNativeTextRun({ text: token });
    if (!box) return null;
    const text = token.trim();
    if (text) parts.push({ text, x: width + (token.startsWith(" ") ? spaceWidth : 0) });
    width += box.width;
    height = Math.max(height, box.height);
    depth = Math.max(depth, box.depth);
  }
  return { width, height, depth, parts };
}

// Overlay pictures do not advance the text cursor. Include their preceding
// space in the hbox width, but place the mark itself directly on the baseline.
export function lowerMarkedTabular(body, document) {
  const table = /\\begin\{tabular\}\s*\{([lcr|\s]+)\}([\s\S]*?)\\end\{tabular\}/.exec(body);
  if (!table || !/\\tikzmark\s*\{/.test(table[2])) return null;
  const preamble = table[1].replace(/\s/g, "");
  const columns = [...preamble].filter(char => char !== "|");
  if (!columns.length) return null;
  const rows = [], widths = columns.map(() => 0);
  let finalRules = 0;
  const rawRows = splitMathMatrixTopLevel(table[2], "row");
  for (const [index, raw] of rawRows.entries()) {
    const rules = raw.trimStart().match(/^(?:\\hline\b\s*)*/)[0];
    const count = rules.match(/\\hline/g)?.length || 0;
    const content = raw.trimStart().slice(rules.length);
    if (!content && index === rawRows.length - 1) { finalRules = count; continue; }
    const cells = splitMathMatrixTopLevel(content, "col").map(measureCell);
    if (cells.length > columns.length || cells.some(cell => !cell)) return null;
    cells.forEach((cell, i) => { widths[i] = Math.max(widths[i], cell.width); });
    rows.push({ cells, rules: count });
  }
  if (!rows.length) return null;
  const prefix = body.slice(0, table.index).trimStart().replace(/\s+/g, " ");
  const prefixBox = prefix && layoutNativeTextRun({ text: prefix });
  if (prefix && !prefixBox) return null;
  const left = prefixBox?.width || 0;
  const sep = register(document, "tabcolsep", 6);
  const pen = register(document, "arrayrulewidth", 0.4);
  const gap = register(document, "doublerulesep", 2);
  let right = left, col = 0;
  const edges = [], starts = [];
  for (const [i, token] of [...preamble].entries()) {
    if (token === "|") {
      if (preamble[i - 1] === "|") right += gap;
      edges.push(right + pen / 2);
      right += pen;
    } else {
      starts.push(right + sep);
      right += widths[col++] + 2 * sep;
    }
  }

  const paint = [];
  const line = (x, y, xx, yy) => paint.push("\\draw[line width=" + pt(pen) + "] "
    + ptPoint(x, y) + " -- " + ptPoint(xx, yy) + ";");
  const label = (text, x, y) => paint.push("\\node[inner sep=0pt,outer sep=0pt,anchor=base west] at "
    + ptPoint(x, y) + " {" + text + "};");
  let top = 0;
  function horizontalRules(count) {
    for (let i = 0; i < count; i++) {
      if (i) top -= gap;
      line(left, top - pen / 2, right, top - pen / 2);
      top -= pen;
    }
  }
  for (const { cells, rules } of rows) {
    horizontalRules(rules);
    const height = Math.max(8.4, ...cells.map(cell => cell.height));
    const depth = Math.max(3.6, ...cells.map(cell => cell.depth));
    const baseline = top - height;
    for (const x of edges) line(x, top, x, baseline - depth);
    cells.forEach((cell, c) => {
      const start = starts[c] + (widths[c] - cell.width) * ({ l:0, c:0.5, r:1 })[columns[c]];
      for (const part of cell.parts) {
        if (part.mark) paint.push("\\coordinate (" + part.mark + ") at " + ptPoint(start + part.x, baseline) + ";");
        else label(part.text, start + part.x, baseline);
      }
    });
    top = baseline - depth;
  }
  horizontalRules(finalRules);
  if (prefix.trim()) label(prefix.trim(), 0, top / 2 - 2.5);

  const trailing = body.slice(table.index + table[0].length);
  const overlay = /\\begin\{tikzpicture\}\s*\[[^\]]*\boverlay\b[^\]]*\]([\s\S]*?)\\end\{tikzpicture\}/.exec(trailing);
  let pageWidth = right, pageBottom = top;
  // A completed paragraph in a preview vbox occupies its line measure. An
  // inline table without a paragraph break retains its natural hbox width.
  if (/^\s*(?:\n\s*\n|\\par\b)/.test(trailing)) {
    const standardArticle = /\\documentclass\s*\{article\}/.test(document) && !/\\usepackage(?:\[[^\]]*\])?\{geometry\}/.test(document);
    pageWidth = Math.max(right, register(document, "textwidth", standardArticle ? 345 : 0));
    if (overlay && !trailing.replace(overlay[0], "").replace(/\\par\b/g, "").trim()) {
      // The next line contains only the zero-size overlay picture. TeX
      // switches to lineskip if the preceding centered table is too deep.
      const glue = 12 - (-top / 2 - 2.5);
      pageBottom -= glue < 0 ? 1 : glue;
    }
  }
  return ["\\begin{tikzpicture}",
    "\\path[use as bounding box] " + ptPoint(0, pageBottom) + " rectangle " + ptPoint(pageWidth, 0) + ";",
    ...paint, overlay?.[1], "\\end{tikzpicture}", trailing.replace(overlay?.[0] || "", "")].join("\n");
}
