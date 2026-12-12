import { nativeMathFont } from "./mathFonts.js";

// ltplain.dtx: uppercase abbreviations suppress sentence spacing; closing
// punctuation with sfcode zero preserves the preceding space factor.
export function nativeSpaceFactor(previous, char) {
  if ([")", "'", "]", "\u2019", "\u201d"].includes(char)) return previous;
  const next = /[A-Z]/.test(char) ? 999
    : ({ ".": 3000, "?": 3000, "!": 3000, ":": 2000, ";": 1500, ",": 1250 }[char] || 1000);
  return next > 1000 && previous < 1000 ? 1000 : next;
}

// TFM parameter 2, in 2^-20 em. t1cmr.fd selects ecrm1000, ecrm1095 and
// ecrm1200 for the three article class sizes (not scaled copies of ecrm1000).
const ecRomanSpace = { 10: 349440, 10.95: 347663, 12: 342160 };

export function classRomanSpaceSp(sizePt, encoding = "OT1") {
  const em = encoding === "T1" ? ecRomanSpace[sizePt] / 1048576
    : nativeMathFont("CMR", sizePt).parameters.SPACE;
  // Scale the font parameter once, before TeX copies the glue for each token.
  return Math.trunc(em * Math.round(65536 * sizePt));
}
