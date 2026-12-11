import assert from "node:assert/strict";
import test from "node:test";
import { layoutNativeMixedParagraph, layoutNativeParagraph, nativeParagraphLines } from "../src/tex/paragraphBox.js";

// TikZ installs these skips at 10pt, before executing the node body.
const centered = { backgroundStretch: 40, lastLineStretch: false };
const font = { sizePt: 10, spaceSkipPt: 3.333, extraSpaceSkipPt: 5 };

test("convolution's centered caption takes the already printed hyphen on TeX's first pass", () => {
  const body = { ...font, sizePt: 12, baselineSkipPt: 12 };
  const width = 4 * 72.27 / 2.54;
  const lines = nativeParagraphLines("Result of point-wise multiplication", body, width,
    { ...centered, hyphenate: false });
  assert.deepEqual(lines, ["Result of point-", "wise multiplication"]);
  const box = layoutNativeParagraph(lines, body, width, "center");
  const [r, w] = ["R", "w"].map(letter => box.items.find(item => item.text === letter));
  // First glyph origins from the standalone MacTeX PDF, in bp.
  const bp = 72 / 72.27;
  assert.ok(Math.abs((r.x - w.x) * bp - (389.679 - 381.339)) < 0.001);
  assert.ok(Math.abs((w.y - r.y) * bp - 11.956) < 0.001);
});

test("printed hyphens are optional breaks after a glyph, not arbitrary character boundaries", () => {
  for (const dash of ["-", "--", "---"]) {
    const source = `AA${dash}www`;
    assert.deepEqual(nativeParagraphLines(source, font, 30, centered), [`AA${dash}`, "www"]);
    assert.deepEqual(nativeParagraphLines(source, font, 60, centered), [source]);
  }
  assert.deepEqual(nativeParagraphLines("AA-www-iii", font, 28, centered), ["AA-", "www-", "iii"]);
  assert.deepEqual(nativeParagraphLines("AA- www", font, 28, centered), ["AA-", "www"]);
  assert.deepEqual(nativeParagraphLines("-12", font, 15, centered), ["-12"]);
  // No legal fitting break: do not synthesize one inside a word or unary math.
  for (const source of ["AA", "www", "$-12$"]) assert.equal(nativeParagraphLines(source, font, 8, centered), null);
  assert.equal(nativeParagraphLines("AA-www", { ...font, family: "monospace" }, 30, centered), null);
});

test("mixed paragraphs preserve a printed text hyphen and keep a unary math minus with its operand", () => {
  const box = layoutNativeMixedParagraph("AA-www $-1$", font, 30, "center", centered);
  assert.ok(box);
  const rowText = y => box.items.filter(item => item.y === y).map(item => item.text).join("");
  assert.deepEqual([...new Set(box.items.map(item => item.y))].map(rowText), ["AA-", "www", "\u22121"]);
});

test("centered string lines distribute finite side glue and math relation glue together", () => {
  const box = layoutNativeParagraph(["Filter kernel", String.raw`$F\in R$`],
    { ...font, sizePt: 12, baselineSkipPt: 12 }, 4 * 72.27 / 2.54, "center", centered);
  const [f, relation, r] = box.items.slice(-3);
  assert.deepEqual([f.text, relation.text, r.text], ["F", "\u2208", "R"]);
  // MacTeX PDF origins for the 4cm centered node with a leading \large.
  const bp = 72 / 72.27;
  assert.ok(Math.abs((relation.x - f.x) * bp - (56.124110 - 37.847)) < 0.002);
  assert.ok(Math.abs((r.x - relation.x) * bp - (73.168638 - 56.124110)) < 0.002);
});
