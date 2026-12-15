import { layoutNativeParagraph, nativeParagraphLines } from "./paragraphBox.js";
import { nativeBaselineSkip } from "./mathFonts.js";

// A forced minipage break ends a line, not an unbreakable hbox. Keep
// original groups intact and leave separators inside math arrays alone.
export function paragraphBlocks(source) {
  const blocks = [];
  let depth = 0, inMath = false, start = 0;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === "$") { inMath = !inMath; continue; }
    if (char === "\\") {
      if (!inMath && !depth) {
        const rest = source.slice(i);
        // A declaration that spans several rows needs its enclosing font
        // state. Only a leading size change is handled by the caller.
        if (/^\\(?:Huge|huge|LARGE|Large|large|normalsize|small|footnotesize|scriptsize|tiny|bf|bfseries|mdseries|rm|rmfamily|tt|ttfamily|normalfont|color)\b/.test(rest)) return null;
        if (/^\\\\\s*(?:\[|\*)/.test(rest)) return null;
        const forced = /^\\(?:\\|newline\b\s*(?:\{\})?)/.exec(rest);
        if (forced) {
          blocks.push(source.slice(start, i));
          start = i + forced[0].length;
          i = start - 1;
          continue;
        }
      }
      i++;
    } else if (!inMath && char === "{") depth++;
    else if (!inMath && char === "}") depth--;
  }
  blocks.push(source.slice(start));
  return blocks;
}

// A text-width node is a minipage, not a halign. A body size declaration
// survives a forced row break. The enclosing group ends before endminipage
// finishes the last paragraph, so that paragraph uses the outer baseline skip.
export function sizeDeclaredParagraph(source, font, width, alignment, setupQuad, skips) {
  const prefix = /^\s*\\(?:(?:Huge|huge|LARGE|Large|large|normalsize|small|footnotesize|scriptsize|tiny)\b|fontsize\s*\{[^{}]+\}\s*\{[^{}]+\}\s*\\selectfont\b)\s*/.exec(source);
  if (!prefix || !font.paragraphSetup || !Number.isFinite(setupQuad)) return null;
  const blocks = paragraphBlocks(source.slice(prefix[0].length));
  const body = { ...font, spaceSkipPt: .3333 * setupQuad, extraSpaceSkipPt: .5 * setupQuad };
  return blocks && layoutParagraphBlocks(blocks, body, width, alignment, skips, font.paragraphSetup.baselineSkipPt);
}

export function layoutParagraphBlocks(blocks, font, width, alignment, skips, finalSkip = font.baselineSkipPt) {
  if (blocks.some(b => !b.trim()) || blocks.reduce((n, b) => n + b.length, 0) > 4096) return null;
  const out = { width, items: [], rows: [], measurementKind: "cm-text-box" };
  let last;
  for (const [i, block] of blocks.entries()) {
    const baselineSkipPt = (i + 1 === blocks.length ? finalSkip : font.baselineSkipPt)
      || nativeBaselineSkip(font.sizePt || 10);
    const face = { ...font, baselineSkipPt };
    const lines = nativeParagraphLines(block, face, width, skips);
    if (!lines) return null; // Unsupported controls must fall back with their scope intact.
    const box = layoutNativeParagraph(lines, face, width, alignment, skips);
    if (!box) return null;
    const firstH = box.rows[0].height;
    const minSkip = last ? last.depth + firstH : 0;
    const start = last ? last.baseline + (minSkip > baselineSkipPt ? minSkip + 1 : baselineSkipPt) : 0;
    for (const row of box.rows) out.rows.push({ ...row, baseline: start + row.baseline });
    last = out.rows.at(-1);
    for (const glyph of box.items) out.items.push({ ...glyph, y: glyph.y + last.baseline });
  }
  // PGF saves this minipage as a vtop, whose reference is the first baseline.
  return { ...out, height: out.rows[0].height, depth: last.baseline + last.depth };
}
