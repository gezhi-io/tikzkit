import { parseOptions, splitTopLevel } from "../engine/options.js";
import { extractBalanced, parseOptionalOptions, skipWhitespace, stripOuterBracesText } from "../shared/balanced.js";
import { renderLegendEntries } from "./legend.js";

const PGFPLOTS_CUSTOM_LEGEND_INITIALIZER = "\\csname pgfplots@init@cleared@structures\\endcsname";
const PGFPLOTS_CUSTOM_LEGEND_IMAGE = "\\csname pgfplots@addlegendimage\\endcsname";
const PGFPLOTS_CUSTOM_LEGEND_RENDERER = "\\csname pgfplots@createlegend\\endcsname";

// A common PGFPlots recipe declares a lightweight environment which exposes
// \addlegendimage outside an axis. Once TeX-lite expands that environment, the
// recipe consists of the three internal commands below. Lower it to ordinary
// TikZ primitives so it uses the shared path/node renderer and remains useful
// in diagrams without an axis.
export function lowerStandalonePgfplotsCustomLegends(source, textOptions = {}) {
  const text = String(source || "");
  if (!text.includes(PGFPLOTS_CUSTOM_LEGEND_INITIALIZER)) return text;
  let output = "";
  let cursor = 0;
  while (cursor < text.length) {
    const start = text.indexOf("\\begingroup", cursor);
    if (start === -1) {
      output += text.slice(cursor);
      break;
    }
    const end = findTexGroupEnd(text, start);
    if (end === -1) {
      output += text.slice(cursor);
      break;
    }
    const lowered = lowerStandalonePgfplotsCustomLegendBlock(text, start, end, textOptions);
    if (!lowered) {
      output += text.slice(cursor, start + "\\begingroup".length);
      cursor = start + "\\begingroup".length;
      continue;
    }
    output += text.slice(cursor, start);
    output += lowered;
    cursor = end;
  }
  return output;
}

function findTexGroupEnd(source, start) {
  let depth = 0;
  const commandPattern = /\\(?:begin|end)group\b/g;
  commandPattern.lastIndex = start;
  for (let match = commandPattern.exec(source); match; match = commandPattern.exec(source)) {
    if (match[0] === "\\begingroup") depth += 1;
    else depth -= 1;
    if (depth === 0) return commandPattern.lastIndex;
  }
  return -1;
}

function lowerStandalonePgfplotsCustomLegendBlock(source, start, end, textOptions) {
  const block = source.slice(start, end);
  // A surrounding TeX group may also contain unrelated drawing commands.
  const initializer = skipWhitespace(block, "\\begingroup".length);
  if (!block.startsWith(PGFPLOTS_CUSTOM_LEGEND_INITIALIZER, initializer)) return null;
  const renderer = block.lastIndexOf(PGFPLOTS_CUSTOM_LEGEND_RENDERER);
  if (renderer < initializer) return null;

  let cursor = skipWhitespace(block, initializer + PGFPLOTS_CUSTOM_LEGEND_INITIALIZER.length);
  const options = extractBalanced(block, cursor, "[", "]");
  if (!options) return null;
  const { "legend entries": rawEntries, ...legendOptions } = parseOptions(options.content);
  // parseOptions removed the list braces. Remaining braces protect commas
  // inside a single label, even when every label is individually grouped.
  const entries = splitTopLevel(String(rawEntries || "")).map(stripOuterBracesText);
  if (!entries.length) return null;

  const picture = "\\begin{tikzpicture}";
  const position = source.lastIndexOf(picture, start);
  if (position > source.lastIndexOf("\\end{tikzpicture}", start)) {
    const { raw } = parseOptionalOptions(source, position + picture.length);
    const pictureOptions = parseOptions(raw);
    for (const key of ["font", "node font"]) {
      if (pictureOptions[key] !== undefined) legendOptions[key] ??= pictureOptions[key];
    }
  }

  cursor = options.end;
  const samples = [];
  while (cursor < renderer) {
    const image = block.indexOf(PGFPLOTS_CUSTOM_LEGEND_IMAGE, cursor);
    if (image === -1 || image >= renderer) break;
    const argumentStart = skipWhitespace(block, image + PGFPLOTS_CUSTOM_LEGEND_IMAGE.length);
    const argument = extractBalanced(block, argumentStart, "{", "}");
    if (!argument) return null;
    const style = argument.content.trim();
    samples.push({
      options: { ...parseOptions(style), "pgfplots explicit options": true },
      legendImageStyle: style
    });
    cursor = argument.end;
  }
  if (samples.length !== entries.length) return null;

  // Without a parent axis the matrix lives in the current TikZ picture.
  // Its 'at' coordinate doesn't need an axis-description transformation.
  const geometry = { standalone: true, mapAxisDescriptionPoint: point => point };
  const commands = renderLegendEntries(legendOptions, null, geometry, entries, samples, textOptions);
  return "\n" + commands.join("\n") + "\n";
}
