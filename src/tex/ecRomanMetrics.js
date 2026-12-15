// t1cmr.fd selects ecrm1000 for the upright 10pt T1 face. These are the
// height fix_words (2^-20 em) from its TFM, grouped by height index. They
// describe TeX boxes, not the ink extents of the browser's CM outlines.
const heights = new Map();
for (const [height, chars] of [
  [0, " "],
  [110656, ",."],
  [384606, "="],
  [451360, "-:;acegmnopqrsuvwxyz"],
  [559216, "<>"],
  [611520, "+"],
  [644802, "t"],
  [672672, "0123456789"],
  [695554, "ij\u00e4\u00eb\u00ef\u00f6\u00fc"],
  [722176, "!?@ABCDEFGHIJKLMNOPQRSTUVWXYZbdfhkl\u00df"],
  [786240, "()*/[]|"],
  [934752, "\u00c4\u00cb\u00cf\u00d6\u00dc"]
]) {
  for (const char of chars) heights.set(char, height);
}

export function ecRomanHeightPt(text, font) {
  if (font.sizePt !== 10 || font.family !== "serif" || font.weight !== 400 ||
      font.style !== "normal" || font.variant !== "normal") return undefined;
  let maximum = 0;
  for (const char of text) {
    const height = heights.get(char);
    if (height === undefined) return undefined;
    maximum = Math.max(maximum, height);
  }
  return Math.trunc(maximum * 10 / 16) / 65536;
}
