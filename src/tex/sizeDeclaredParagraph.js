import { layoutNativeParagraph, nativeParagraphLines } from "./paragraphBox.js";

// A text-width node is a minipage, not a halign. A body size declaration
// survives a forced row break. The enclosing group ends before endminipage
// finishes the last paragraph, so that paragraph uses the outer baseline skip.
export function sizeDeclaredParagraph(source, font, width, alignment, setupQuad, skips) {
  const prefix = /^\s*\\(?:(?:Huge|huge|LARGE|Large|large|normalsize|small|footnotesize|scriptsize|tiny)\b|fontsize\s*\{[^{}]+\}\s*\{[^{}]+\}\s*\\selectfont\b)\s*/.exec(source);
  if (!prefix || !font.paragraphSetup || !Number.isFinite(setupQuad)) return null;
  const content = source.slice(prefix[0].length);
  if (/\\\\\s*(?:\[|\*)/.test(content) || content.length > 4096) return null;
  const blocks = content.split(/\\\\/);
  if (blocks.some(b => !b.trim())) return null;
  const out = { width, items: [], rows: [], measurementKind: "cm-text-box" };
  let last;
  for (const [i, block] of blocks.entries()) {
    const baselineSkipPt = i + 1 === blocks.length ? font.paragraphSetup.baselineSkipPt : font.baselineSkipPt;
    const face = { ...font, baselineSkipPt, spaceSkipPt: .3333 * setupQuad, extraSpaceSkipPt: .5 * setupQuad };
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
