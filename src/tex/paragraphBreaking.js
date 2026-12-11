import { englishHyphenationPoints } from "./hyphenation.js";

// CM shapes -- and --- before TeX appends the empty discretionary after
// the glyph. At a following space the ordinary glue break already suffices.
export function* explicitHyphenOffsets(token, following) {
  if (/[\\{}]/.test(token)) return;
  for (const match of token.matchAll(/-{1,3}/g)) {
    const end = match.index + match[0].length;
    if (end < token.length || (following && following !== " ")) yield end;
  }
}

// Minimum-demerit paragraph breaking with the local LaTeX minipage settings.
// Math is an indivisible inline box here; unsupported material is rejected by
// measure instead of silently disappearing. This is not a general TeX engine.
export function breakNativeParagraph(source, width, measure, options = {}) {
  const text = source.trim().replace(/\s+/g, " ");
  if (!text || text.length > 4096) return null;
  const breaks = [{ end: 0, next: 0 }];
  let math = false;
  for (const { 0: token, index: i } of text.matchAll(/\$| |[^ $]+/g)) {
    if (token === "$") { math = !math; continue; }
    if (math) continue;
    if (token === " ") breaks.push({ end: i, next: i + 1 });
    else if (options.hasHyphenChar !== false) {
      if (token.includes("-")) {
        for (const offset of explicitHyphenOffsets(token, text[i + token.length])) {
          breaks.push({ end: i + offset, next: i + offset, hyphen: "explicit" });
        }
      } else if (options.hyphenate !== false) {
        for (const letters of token.matchAll(/[A-Za-z]+/g)) {
          for (const offset of englishHyphenationPoints(letters[0])) {
            const end = i + letters.index + offset;
            breaks.push({ end, next: end, hyphen: "automatic" });
          }
        }
      }
    }
  }
  if (math || breaks.length > 512) return null;
  breaks.push({ end: text.length, next: text.length });
  const measured = new Map();
  const candidate = (start, end) => {
    const key = `${start}:${end}`;
    if (!measured.has(key)) {
      const line = text.slice(breaks[start].next, breaks[end].end) + (breaks[end].hyphen === "automatic" ? "-" : "");
      measured.set(key, { line, box: measure(line) });
    }
    return measured.get(key);
  };
  return breakMeasuredParagraph(breaks, width, candidate, options);
}

// Both source-string paragraphs and shaped inline math use the same TeX
// badness/demerit search. A candidate can carry a string or a packed run list.
export function breakMeasuredParagraph(breaks, width, candidate, options = {}) {
  for (const [hyphenate, tolerance, emergency] of [[false, 100, 0], [true, 9999, 0], [true, 9999, options.emergencyStretch || 0]]) {
    const states = breaks.map(() => new Map());
    states[0].set(2, { cost: 0, fitness: 2, lines: [] });
    for (let end = 1; end < breaks.length; end++) {
      if (!hyphenate && breaks[end].hyphen === "automatic") continue;
      const last = end === breaks.length - 1;
      for (let start = end - 1; start >= 0; start--) {
        if (!states[start].size) continue;
        const { line, box } = candidate(start, end);
        if (!box) return null;
        const delta = width - box.width;
        if (delta < -box.shrink - 1 / 65536) continue;
        const available = delta < 0 ? box.shrink : box.stretch + emergency + (options.backgroundStretch || 0);
        const badness = delta >= 0 && last && options.lastLineStretch !== false ? 0 : texBadness(Math.abs(delta), available);
        if (badness > tolerance) continue;
        const fitness = badness <= 12 ? 2 : delta < 0 ? 3 : badness > 99 ? 0 : 1;
        for (const previous of states[start].values()) {
          const cost = previous.cost + (10 + badness) ** 2 + (breaks[end].penalty ?? (breaks[end].hyphen ? 50 : 0)) ** 2
            + (Math.abs(fitness - previous.fitness) > 1 ? 10000 : 0)
            + (breaks[start].hyphen ? last ? (options.finalHyphenDemerits ?? 5000) : breaks[end].hyphen ? 10000 : 0 : 0);
          if (cost <= (states[end].get(fitness)?.cost ?? Infinity)) {
            states[end].set(fitness, { cost, fitness, lines: [...previous.lines, line] });
          }
        }
      }
    }
    const best = [...states.at(-1).values()].sort((a, b) => a.cost - b.cost)[0];
    if (best) return best.lines;
  }
  return null;
}

function texBadness(amount, capacity) {
  const t = Math.round(amount * 65536), s = Math.round(capacity * 65536);
  if (!t) return 0;
  if (s <= 0) return 10000;
  const r = t <= 7230584 ? Math.floor(t * 297 / s)
    : s >= 1663497 ? Math.floor(t / Math.floor(s / 297)) : t;
  return r > 1290 ? 10000 : Math.floor((r ** 3 + 131072) / 262144);
}
