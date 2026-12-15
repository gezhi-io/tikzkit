import katex from "katex";
import { nativeDelimiter } from "./mathDelimiters.js";
import { nativeMathSize, nativeMathFont, nativeMathFontSize as fontSize, nativeBaselineSkip } from "./mathFonts.js";
import { layoutMathArray } from "./mathArrays.js";
import { nativeNiceFraction, replaceNiceFractions } from "./niceFraction.js";
import { relativeMathContext, relativeMathParseOptions, scaledMathAttributes } from "./relativeMath.js";

// Renderer-neutral TeX boxes for supported CM formulas. KaTeX supplies syntax;
// TeX's math-list rules and local TFM metrics determine glyph placement.
const cache = new Map();
const symbols = new Map();
const spacing = {
  ord: { op: 3, bin: 4, rel: 5, inner: 3 },
  op: { ord: 3, op: 3, rel: 5, inner: 3 },
  bin: { ord: 4, op: 4, open: 4, inner: 4 },
  rel: { ord: 5, op: 5, open: 5, inner: 5 },
  close: { op: 3, bin: 4, rel: 5, inner: 3 },
  punct: { ord: 3, op: 3, rel: 3, open: 3, close: 3, punct: 3, inner: 3 },
  inner: { ord: 3, op: 3, bin: 4, rel: 5, open: 3, punct: 3, inner: 3 }
};
class UnsupportedMath extends Error {}
const unsupported = () => { throw new UnsupportedMath(); };
const empty = () => ({ width: 0, height: 0, depth: 0, items: [], atom: "ord" });
const parameters = ctx => nativeMathFont(ctx.bold ? "CMBSY" : "CMSY", fontSize(ctx)).parameters;
const parameter = (ctx, name) => parameters(ctx)[name] * fontSize(ctx);
const ruleThickness = ctx => ctx.mathExtension === "ams"
  ? nativeMathFont("CMEX", fontSize(ctx)).parameters.DEFAULTRULETHICKNESS * fontSize(ctx)
  : nativeMathFont("CMEX", 10).parameters.DEFAULTRULETHICKNESS * 10;
const scriptContext = (ctx, cramped = ctx.cramped) => ({ ...ctx, style: ctx.style < 2 ? 2 : 3, cramped });

/** Returns null for unsupported syntax/fonts; never partially drops a formula. */
export function layoutNativeMath(tex, options = {}) {
  // TikZ scales an already typeset hbox. Select the original optical face
  // and script sizes before magnifying the entire box, just as for text.
  const zoom = options.geometricScale;
  if (Number.isFinite(zoom) && zoom > 0 && zoom !== 1) {
    const box = layoutNativeMath(tex, { ...options, geometricScale: 1,
      fontSizePt: (options.fontSizePt ?? 10) / zoom,
      baselineSkipPt: options.baselineSkipPt == null ? undefined : options.baselineSkipPt / zoom });
    return box && scaleNativeMathBox(box, zoom);
  }
  const source = String(tex || "");
  const base = nativeMathSize(Number(options.fontSizePt ?? 10));
  // TeX measures an ordinary math atom with the same TFM rules as a fraction
  // or script. Formula complexity must not select a different font/box model.
  if (!base || (options.mathVersion && !["normal", "bold"].includes(options.mathVersion))) return null;
  const key = JSON.stringify([source, base, Boolean(options.displayMode), options.mathExtension, options.mathVersion, options.baselineSkipPt, options.markOffsets]);
  if (cache.has(key)) return cache.get(key);
  let result = null;
  try {
    const input = replaceNiceFractions(source, nativeNiceFraction);
    const ast = katex.__parse(input, { strict: "ignore", maxExpand: 1000,
      trust: context => context.command === "\\htmlClass" && context.class === "tikzkit-nicefrac"
        || relativeMathParseOptions.trust(context),
      // KaTeX's operatorname AST merges the default and explicit nolimits.
      // A private mathop wrapper retains the parser's explicit-modifier flag.
      macros: { ...relativeMathParseOptions.macros,
        // KaTeX defaults to AMS contextual dots. Base LaTeX instead aliases
        // \dots to \ldots and does not insert a thin space after \cdots.
        ...(options.mathExtension === "ams" ? {} : { "\\dots": "\\ldots", "\\cdots": "\\@cdots" }),
        "\\operatornamewithlimits": "\\mathop{\\operatorname@{#1}}" } });
    result = list(ast, { base, style: options.displayMode ? 0 : 1, cramped: false,
      bold: options.mathVersion === "bold", baselineSkip: options.baselineSkipPt ?? nativeBaselineSkip(base),
      mathExtension: options.mathExtension, markOffsets: options.markOffsets && new Set(options.markOffsets) });
    if (options.markOffsets) {
      result.positions = result.items.filter(item => item.type === "position");
      result.items = result.items.filter(item => item.type !== "position");
    }
    result = { ...result, fontSizePt: base, measurementKind: "cm-tex-box" };
  } catch (error) {
    if (!(error instanceof UnsupportedMath) && !(error instanceof katex.ParseError)) throw error;
  }
  if (cache.size >= 512) cache.delete(cache.keys().next().value);
  cache.set(key, result);
  return result;
}

function append(box, child, x, y = 0) {
  box.items.push(...child.items.map(item => ({ ...item, x: item.x + x, y: item.y + y })));
  box.height = Math.max(box.height, child.height - y);
  box.depth = Math.max(box.depth, child.depth + y);
}

export function scaleNativeMathBox(box, scale) {
  if (scale === 1) return box;
  return { ...box, width: box.width * scale, height: box.height * scale, depth: box.depth * scale,
    italic: (box.italic || 0) * scale,
    ...(box.rows ? { rows: box.rows.map(row => ({ ...row, width: row.width * scale,
      height: row.height * scale, depth: row.depth * scale, baseline: row.baseline * scale })) } : {}),
    items: box.items.map(item => ({ ...item, x: item.x * scale, y: item.y * scale,
      ...(item.type === "glyph" ? { size: item.size * scale }
        : { width: item.width * scale, height: item.height * scale }) })) };
}

// TeX simplifies braces around one ordinary character, but a multi-atom
// subformula or explicit glue interrupts the ligature program (TeX section 1186).
function romanLetter(node, ctx) {
  if (!node || ctx.textFace || ctx.operatorName) return null;
  if (node.type === "ordgroup" && node.body.length === 1) return romanLetter(node.body[0], ctx);
  if (node.type === "font" && (node.font === "mathrm" || node.font === "mathbf")) {
    return romanLetter(node.body, { ...ctx, roman: node.font === "mathbf" ? "bold" : true, calligraphic: false });
  }
  if (node.type === "supsub") {
    const letter = romanLetter(node.base, ctx);
    if (letter && !letter.script) return { ...letter, script: node, scriptContext: ctx };
  }
  if (!ctx.roman || !["mathord", "textord"].includes(node.type) || !/^[A-Za-z0-9]$/.test(node.text)) return null;
  return { box: glyph(node.text, ctx, false), ctx };
}

function mathEntries(nodes, ctx) {
  const entries = [];
  let previous;
  for (const node of nodes) {
    const letter = romanLetter(node, ctx);
    if (!letter) {
      entries.push({ node, box: build(node, ctx) });
      previous = null;
      continue;
    }
    let box = letter.box;
    if (previous && previous.font === box.font) {
      const font = box.font;
      const ligature = font.ligatures[previous.glyph]?.[box.glyph];
      if (ligature) {
        entries.pop();
        box = fontGlyph(font, ligature, letter.ctx, "ord");
      } else {
        // make_ord (TeX sections 752-755) suppresses the internal italic correction
        // in a text family even when this particular pair has no TFM kern.
        previous.width += (font.kern[previous.glyph]?.[box.glyph] ?? 0) * fontSize(ctx) - previous.italic;
        previous.italic = 0;
        previous.glyph = null; // pair already shaped, including a scripted right letter
      }
    }
    previous = letter.script ? null : box;
    entries.push({ node, box: letter.script ? scripts(letter.script, letter.scriptContext, box) : box });
  }
  return entries;
}

function list(nodes, ctx) {
  const entries = mathEntries(nodes, ctx);
  // TeX classifies a binary operator by neighboring math atoms. Explicit
  // glue and kerns advance the cursor but do not count as either neighbor.
  let lastAtom;
  for (const { box: entry } of entries) {
    if (!entry.atom) continue;
    if (entry.atom === "bin" && (!lastAtom || ["bin", "op", "rel", "open", "punct"].includes(lastAtom.atom))) {
      entry.atom = "ord";
    } else if (lastAtom?.atom === "bin" && ["rel", "close", "punct"].includes(entry.atom)) {
      lastAtom.atom = "ord";
    }
    lastAtom = entry;
  }
  if (lastAtom?.atom === "bin") lastAtom.atom = "ord";
  const box = empty();
  box.paragraphParts = [];
  let previous;
  for (const { node, box: entry } of entries) {
    const spacingCtx = entry.spacingContext || ctx;
    let mu = spacing[previous?.atom]?.[entry.atom] || 0;
    if (spacingCtx.style >= 2 && !(mu === 3 && (previous?.atom === "op" || entry.atom === "op"))) mu = 0;
    // Top-level math glue remains stretchable in an inline paragraph. Nested
    // fraction/script boxes are already packed and do not contribute glue.
    if (mu >= 4) (box.paragraphGlues ||= []).push({ itemIndex: box.items.length,
      stretch: (mu === 4 ? 2 : 5) * parameter(ctx, "QUAD") / 18,
      shrink: (mu === 4 ? 4 : 0) * parameter(ctx, "QUAD") / 18 });
    const glueWidth = mu * parameter(spacingCtx, "QUAD") / 18;
    let kernWidth = 0;
    box.width += glueWidth;
    if (previous?.glyph && entry.glyph && previous.font === entry.font) {
      const kern = entry.font.kern[previous.glyph]?.[entry.glyph];
      if (kern !== undefined) {
        // TeX's math lig/kern pass replaces the previous character's italic
        // correction with the pair kern; it does not add both (notably Va).
        kernWidth = kern * fontSize(ctx) - (ctx.textFace ? 0 : previous.italic || 0);
        box.width += kernWidth;
      }
    }
    if (["styling", "color"].includes(node.type) && entry.paragraphGlues) {
      (box.paragraphGlues ||= []).push(...entry.paragraphGlues.map(glue => ({
        ...glue, itemIndex: glue.itemIndex + box.items.length
      })));
    }
    append(box, entry, box.width);
    box.width += entry.width;
    // TeX emits binoppenalty/relpenalty after a top-level noad. Keep these
    // opportunities separate from its shaped nucleus: re-parsing a line's
    // trailing binary operator would incorrectly reclassify it as ordinary.
    if (glueWidth || kernWidth) box.paragraphParts.push({ width: glueWidth + kernWidth,
      stretch: mu >= 4 ? (mu === 4 ? 2 : 5) * parameter(ctx, "QUAD") / 18 : 0,
      shrink: mu === 4 ? 4 * parameter(ctx, "QUAD") / 18 : 0, glue: true });
    if (["styling", "color"].includes(node.type) && entry.paragraphParts) {
      box.paragraphParts.push(...entry.paragraphParts);
    } else box.paragraphParts.push({ ...entry,
      breakPenalty: entry.atom === "bin" ? 700 : entry.atom === "rel" ? 500 : undefined });
    // TeX keeps the preceding noad across an explicit kern. Do not lose
    // punctuation glue, but do prevent character kerning across that kern.
    previous = entry.atom ? entry : previous && { ...previous, glyph: null };
  }
  if (entries.length === 1) Object.assign(box, {
    atom: entries[0].box.atom, character: entries[0].box.character, italic: entries[0].box.italic
  });
  return box;
}

function unicode(text) {
  if ([...text].length === 1 && text !== "-") return text;
  if (symbols.has(text)) return symbols.get(text);
  const tree = katex.__renderToHTMLTree(text, { strict: "ignore", trust: false });
  const glyphs = [];
  const visit = node => {
    if (typeof node.text === "string" && node.text !== "\u200b") glyphs.push(node.text);
    for (const child of node.children || []) visit(child);
  };
  visit(tree);
  const result = glyphs.join("");
  if ([...result].length !== 1) unsupported();
  symbols.set(text, result);
  return result;
}

function glyph(text, ctx, mathItalic, atom = "ord") {
  // amsopn's newmcodes@: hyphen/star/slash are ordinary OT1 characters;
  // colon is OT1 punctuation and dot is CMMI punctuation (math class 6).
  if (ctx.operatorName && ["-", "*", "/", ":"].includes(text))
    return glyph(text, { ...ctx, operatorName: false, textFace: ctx.bold ? "CMBX" : "CMR" }, false,
      text === ":" ? "punct" : "ord");
  if (ctx.operatorName && text === ".")
    return glyph(text, { ...ctx, operatorName: false }, false, "punct");
  const codepoint = ctx.textFace ? text : unicode(text);
  // fontmath.ltx maps a literal math * to the same CMSY slot 03 as \ast.
  // Text and amsopn names above keep the taller OT1 asterisk. The Type 1
  // outlines for \cdot and \circ use periodcentered and openbullet.
  const char = ctx.textFace ? codepoint
    : ({ "*": "\u2217", "\u22c5": "\u00b7", "\u2218": "\u25e6", "\u2225": "\u2016" })[codepoint] || codepoint;
  // fontmath.ltx's mathcal selects the symbols alphabet. Capitals keep
  // their ASCII slots in CMSY; they are not Unicode script characters in CMMI.
  // Non-capital variable slots need their own symbol mapping, not a roman
  // lookalike. Retain the complete fallback until that mapping is available.
  if (ctx.calligraphic && /^[a-z0-9]$/.test(char)) unsupported();
  // fontmath.ltx assigns math punctuation and /, <, > to the letters family.
  // CMR has similar-looking glyphs, but different small optical-size advances.
  let roles = ctx.calligraphic && /^[A-Z]$/.test(char) ? ["CMSY"]
    : ["/", ",", ".", "<", ">"].includes(char) ? ["CMMI"]
    : ctx.roman && /^[A-Za-z0-9\u0391-\u03a9]$/.test(char) ? [ctx.roman === "bold" ? "CMBX" : "CMR"]
    : mathItalic ? ["CMMI"] : ["CMR", "CMSY", "CMMI"];
  if (ctx.bold) roles = roles.map(role => ({ CMR: "CMBX", CMMI: "CMMIB", CMSY: "CMBSY" })[role] || role);
  if (ctx.textFace) roles = [ctx.textFace];
  const size = fontSize(ctx);
  const font = roles.map(role => nativeMathFont(role, size)).find(font => font.glyphs[char]);
  if (!font) unsupported();
  return fontGlyph(font, char, ctx, atom);
}

function fontGlyph(font, char, ctx, atom) {
  const size = fontSize(ctx);
  const [advance, height, depth, italic] = font.glyphs[char].map(value => value * size);
  return { width: advance + (ctx.textFace ? 0 : italic), height, depth, italic, character: true, atom, glyph: char, font,
    items: [{ type: "glyph", text: char, family: font.family, style: font.style,
      weight: font.weight, size, color: ctx.color, x: 0, y: 0 }] };
}

function build(node, ctx) {
  switch (node.type) {
    case "mathord": return glyph(node.text, ctx, true);
    case "textord": return glyph(node.text, ctx, false);
    case "atom": {
      if (["\\ldots", "\\@cdots", "\u2026", "\u22ef"].includes(node.text)) {
        // fontmath.ltx: one inner noad containing three mathpunct noads.
        // Let the math list supply the two thin skips (none in scripts).
        const low = node.text === "\\ldots" || node.text === "\u2026";
        const point = { type: "atom", family: "punct", text: low ? "\\ldotp" : "\\cdotp" };
        return { ...list([point, point, point], ctx), atom: "inner" };
      }
      if (node.text !== "\\ddots") return glyph(node.text, ctx, false, node.family);
      // fontmath.ltx: three raised text periods separated by math kerns;
      // the first vbox also contains a 7pt kern above its period.
      const dot = glyph(".", { ...ctx, style: 1, textFace: "CMR" }, false);
      const mu = parameter(ctx, "QUAD") / 18;
      const box = { ...empty(), atom: "inner", height: 14 + dot.height };
      for (const [i, raise] of [7, 4, 1].entries()) append(box, dot, mu + i * (dot.width + 2 * mu), -raise);
      box.width = 3 * dot.width + 6 * mu;
      return box;
    }
    case "ordgroup": {
      // An empty group stands in for a zero-advance remembered picture.
      // Carry its baseline through the same translations as the real glyphs.
      if (!node.body.length && ctx.markOffsets?.has(node.loc?.start)) {
        return { ...empty(), items: [{ type: "position", offset: node.loc.start, x: 0, y: 0 }] };
      }
      const box = list(node.body, ctx);
      // An explicit {...} is an ordinary noad to its neighbors: PGF's
      // 8{,}000 suppresses the comma glue that a mathematical list needs.
      // KaTeX also uses this node for transparent \begingroup scopes.
      if (!node.semisimple) box.atom = "ord";
      return box;
    }
    case "phantom":
    case "vphantom": {
      // latex.ltx's finph@nt copies dimensions into an empty box. In math
      // mode mathpalette retains the size/style but typesets a fresh list.
      const inner = { ...ctx, cramped: false };
      const box = Array.isArray(node.body) ? list(node.body, inner) : build(node.body, inner);
      return { ...empty(), width: node.type === "vphantom" ? 0 : box.width,
        height: box.height, depth: box.depth };
    }
    case "smash": {
      // KaTeX also expands hphantom into a smashed phantom.
      const box = build(node.body, { ...ctx, cramped: false });
      return { ...empty(), width: box.width, items: box.items,
        height: node.smashHeight ? 0 : box.height, depth: node.smashDepth ? 0 : box.depth };
    }
    case "color": return list(node.body, { ...ctx, color: node.color });
    case "mclass": return { ...list(node.body, ctx), atom: node.mclass.slice(1), character: false };
    case "font":
      if (node.font === "mathit") return italicMathWord(node.body, ctx);
      if (node.font === "mathbb") {
        const letters = node.body.type === "ordgroup" ? node.body.body : [node.body];
        if (!letters.every(n => n.type === "mathord" && /^[A-Z]$/.test(n.text))) return unsupported();
        // AMSb is an upright symbol alphabet in both normal and bold math.
        return build(node.body, { ...ctx, textFace: "MSBM" });
      }
      if (!["mathrm", "mathnormal", "mathbf", "boldsymbol", "mathcal"].includes(node.font)) return unsupported();
      if (node.font === "boldsymbol") return { ...build(node.body, { ...ctx, bold: true }), character: false };
      return build(node.body, { ...ctx, calligraphic: node.font === "mathcal",
        roman: node.font === "mathbf" ? "bold" : node.font === "mathrm" });
    case "styling": {
      const spacingContext = { ...ctx, style: ["display", "text", "script", "scriptscript"].indexOf(node.style) };
      return { ...list(node.body, spacingContext), spacingContext };
    }
    case "html": {
      if (node.attributes?.class === "tikzkit-nicefrac") return niceFraction(node.body, ctx);
      const scaled = scaledMathAttributes(node.attributes);
      if (scaled) {
        const base = scaled.size ? nativeMathSize(scaled.size) : ctx.base;
        if (!base) return unsupported();
        // graphicx first typesets an hbox, then transforms its finished glyphs
        // and rules. It must not select the optical font at the scaled size.
        const body = list(node.body, { ...ctx, base, style: 1, cramped: false,
          baselineSkip: scaled.size ? nativeBaselineSkip(base) : ctx.baselineSkip });
        return { ...scaleNativeMathBox(body, scaled.scale), atom: "ord", character: false };
      }
      const relative = relativeMathContext(node, ctx);
      if (!relative) return unsupported();
      // relsize wraps its result in a group: neighboring atoms retain their
      // original font and glue, even when this atom changes math style.
      return { ...list(node.body, relative), atom: "ord", character: false };
    }
    case "supsub": return ctx.operatorName ? unsupported() : scripts(node, ctx);
    case "accent": return accent(node, ctx);
    case "genfrac": return fraction(node, ctx);
    case "sqrt": return radical(node, ctx);
    case "array": return matrix(node, ctx);
    case "leftright": return delimited(node, ctx);
    case "text": return textBox(node, ctx);
    case "htmlmathml": {
      // KaTeX expands \ne into HTML overlap nodes. TeX instead overlays the
      // zero-advance CMSY negation slash and equals in the relation list.
      if (node.mathml?.length !== 1 || node.mathml[0].mclass !== "mrel"
          || node.mathml[0].body?.length !== 1 || node.mathml[0].body[0].text !== "≠") return unsupported();
      return { ...list([{type:"atom",family:"rel",text:"\u0338"},
        {type:"atom",family:"rel",text:"="}], ctx), atom:"rel", character:false };
    }
    case "kern": return { ...empty(), width: dimension(node.dimension, ctx), atom: null };
    case "spacing":
      if ([" ", "~", "\\ ", "\\space", "\\nobreakspace"].includes(node.text)) {
        // An explicit control space in math uses the surrounding text font,
        // not the script-size math alphabet selected for the next letter.
        const size = ctx.textFace ? fontSize(ctx) : ctx.base;
        return { ...empty(), width: nativeMathFont(ctx.textFace || "CMR", size).parameters.SPACE * size, atom: null };
      }
      return unsupported();
    case "op": {
      if (!node.symbol && node.body?.length === 1 && node.body[0].type === "operatorname") {
        const box = build(node.body[0], ctx);
        return { ...box, sideScripts: !(node.alwaysHandleSupSub ? node.limits : ctx.style === 0) };
      }
      if (node.symbol || !/^\\[a-z]+$/.test(node.name || "")) return unsupported();
      // Compound names and forced limits on non-limit operators have distinct
      // amsopn expansions. Keep their complete fallback until mapped as well.
      if (node.limits && !/^\\(?:det|gcd|inf|lim|max|min|sup)$/.test(node.name)) return unsupported();
      const box = list([...node.name.slice(1)].map(text => ({ type: "textord", text })), { ...ctx, roman: true });
      return { ...box, atom: "op", character: false,
        sideScripts: !(node.limits && (ctx.style === 0 || node.alwaysHandleSupSub)) };
    }
    case "operatorname": {
      // qopname uses a zero kern plus the operators font in a mathop nucleus.
      // Even a single-letter name stays a box, without character-axis shifting.
      const font = nativeMathFont(ctx.bold ? "CMBX" : "CMR", fontSize(ctx));
      const body = [];
      for (const item of node.body) {
        const previous = body.at(-1);
        const ligature = ["mathord", "textord"].includes(item.type)
          && ["mathord", "textord"].includes(previous?.type) && font.ligatures[previous.text]?.[item.text];
        if (ligature) { previous.text = ligature; previous.type = "textord"; }
        else body.push({ ...item });
      }
      const box = list(body, { ...ctx, roman: true, calligraphic: false, operatorName: true });
      return { ...box, atom: "op", character: false, sideScripts: !node.limits && !node.alwaysHandleSupSub };
    }
    default: return unsupported();
  }
}

function niceFraction(parts, ctx) {
  if (parts.length !== 3 || parts.some(part => part.type !== "ordgroup")) return unsupported();
  const [probe, top, bottom] = parts;
  // nicefrac.sty's mathchoice raises by the difference between two M
  // heights. Even scriptscript uses the script-to-scriptscript difference.
  const parent = { ...ctx, style: Math.min(ctx.style, 2), cramped: false };
  const small = scriptContext(parent, false);
  const raise = build(probe, parent).height - build(probe, small).height;
  const numerator = build(top, small);
  const denominator = build(bottom, small);
  const slash = glyph("/", ctx, false);
  const mu = parameter(ctx, "QUAD") / 18;
  const box = empty();
  append(box, numerator, 0, -raise);
  append(box, slash, numerator.width - 2 * mu);
  const x = numerator.width + slash.width - 3 * mu;
  append(box, denominator, x);
  box.width = x + denominator.width;
  return box;
}

function dimension(value, ctx) {
  const size = fontSize(ctx);
  const text = nativeMathFont("CMR", ctx.base).parameters;
  const units = {pt:1,em:text.QUAD * ctx.base,ex:text.XHEIGHT * ctx.base,
    mu:parameter(ctx,"QUAD") / 18,cm:72.27 / 2.54,mm:72.27 / 25.4};
  if (!(value.unit in units) || !Number.isFinite(value.number) || !size) return unsupported();
  return value.number * units[value.unit];
}

function textBox(node, ctx) {
  if (!["\\text", "\\textrm", "\\textnormal", "\\textbf", "\\mbox"].includes(node.font)) return unsupported();
  const textFace = node.font === "\\textbf" ? "CMBX" : "CMR";
  return { ...textRun(node.body, ctx, textFace), atom: "ord", character: false };
}

function textRun(nodes, ctx, textFace) {
  const font = nativeMathFont(textFace, fontSize(ctx));
  const body = [];
  for (const item of nodes) {
    const previous = body.at(-1);
    const ligature = item.type === "textord" && previous?.type === "textord"
      && font.ligatures[previous.text]?.[item.text];
    if (ligature) previous.text = ligature;
    else body.push({ ...item });
  }
  return list(body, { ...ctx, textFace, bold: false });
}

function italicMathWord(node, ctx) {
  const size = fontSize(ctx);
  // OT1/cmr/m/it uses cmti10 at these two sizes. Don't substitute it for
  // a missing optical size or for the bx/it face in the bold math version.
  if (ctx.bold || (size !== 10 && size !== 10.95)) return unsupported();
  const letters = node.type === "ordgroup" ? node.body : [node];
  if (!letters.every(n => ["mathord", "textord"].includes(n.type) && /^[A-Za-z0-9]$/.test(n.text))) return unsupported();
  const box = textRun(letters.map(n => ({ type: "textord", text: n.text })), ctx, "CMTI");
  // TeX lig/kerns consecutive math letters in a text family and adds the
  // italic correction only to the final glyph, including a final ligature.
  const last = box.items.at(-1);
  const italic = last ? nativeMathFont("CMTI", size).glyphs[last.text][3] * size : 0;
  return { ...box, width: box.width + italic, italic, atom: "ord", character: letters.length === 1 };
}

function radical(node, ctx) {
  const body = build(node.body, { ...ctx, cramped: true });
  const rule = ruleThickness(ctx);
  let clearance = rule + Math.abs(ctx.style === 0 ? parameter(ctx, "XHEIGHT") : rule) / 4;
  const sign = nativeDelimiter("√", ctx, body.height + body.depth + clearance + rule);
  if (!sign) return unsupported();
  clearance += Math.max(0, sign.depth - body.height - body.depth - clearance) / 2;
  const box = empty();
  append(box, sign, 0, -body.height - clearance);
  append(box, body, sign.width);
  box.items.push({ type: "rule", x: sign.width, y: -body.height - clearance - sign.height,
    width: body.width, height: sign.height, color: ctx.color });
  box.width = sign.width + body.width;
  // overbar includes an unpainted rule-thickness kern above the bar.
  box.height = Math.max(box.height, body.height + clearance + 2 * sign.height);
  if (!node.index) return box;
  const index = build(node.index, { ...ctx, style: 3, cramped: false });
  const mu = parameter(ctx, "QUAD") / 18;
  const indexed = empty();
  append(indexed, index, 5 * mu, -0.6 * (box.height - box.depth));
  append(indexed, box, index.width - 5 * mu);
  indexed.width = box.width + index.width - 5 * mu;
  return indexed;
}

function delimited(node, ctx) {
  const body = list(node.body, ctx);
  const axis = parameter(ctx, "AXISHEIGHT");
  const extent = Math.max(body.height - axis, body.depth + axis);
  const target = Math.max(2 * extent * 0.901, 2 * extent - 5);
  const left = nativeDelimiter(node.left, ctx, target);
  const right = nativeDelimiter(node.right, ctx, target);
  if (!left || !right) return unsupported();
  const box = empty();
  append(box, left, 0, (left.height - left.depth) / 2 - axis);
  append(box, body, left.width);
  append(box, right, left.width + body.width, (right.height - right.depth) / 2 - axis);
  box.width = left.width + body.width + right.width;
  box.atom = "inner";
  return box;
}

function matrix(node, ctx) {
  return layoutMathArray(node, ctx, { build, append, empty, unsupported, dimension, axis:parameter(ctx,"AXISHEIGHT") });
}

function singleAccentCharacter(node, ctx) {
  if (node.type === "ordgroup" && node.body.length === 1) return singleAccentCharacter(node.body[0], ctx);
  if (node.type === "font" && node.font === "mathbb" && node.body.type === "mathord") return build(node, ctx);
  if (node.type === "font" && ["mathrm", "mathbf", "mathnormal"].includes(node.font)) {
    return singleAccentCharacter(node.body, { ...ctx,
      roman: node.font === "mathbf" ? "bold" : node.font === "mathrm" });
  }
  return ["mathord", "textord"].includes(node.type) || (node.type === "atom" && node.family === "ord")
    ? build(node, ctx) : null;
}

// fontmath.ltx's fixed mathalpha accents use spacing glyphs from OT1,
// not combining characters. Wide accents and \vec use different families.
const operatorAccents = {
  "\\grave": "\u02cb", "\\acute": "\u00b4", "\\check": "\u02c7",
  "\\breve": "\u02d8", "\\bar": "\u00af", "\\mathring": "\u02da",
  "\\hat": "\u02c6", "\\dot": "\u02d9", "\\tilde": "\u02dc", "\\ddot": "\u00a8"
};

function fixedAccentMark(node, ctx) {
  if (node.isStretchy) return unsupported();
  // fontmath.ltx: \vec is mathord in letters (OML slot 7E). Only the
  // math version changes its face; \mathbf affects the nucleus instead.
  if (node.label === "\\vec")
    return glyph("\ue07e", { ...ctx, textFace: ctx.bold ? "CMMIB" : "CMMI" }, false);
  const glyphText = operatorAccents[node.label];
  // TeX section 1165 lets a mathalpha accent use the current family:
  // \mathbf{\hat{x}} selects CMBX, unlike \hat{\mathbf{x}}. An outer
  // \mathnormal selects the same slot in CMMI, not an OT1 accent.
  if (!glyphText || ctx.roman === false) return unsupported();
  const role = ctx.bold || ctx.roman === "bold" ? "CMBX" : "CMR";
  return glyph(glyphText, { ...ctx, textFace: role }, false);
}

function accent(node, ctx, attachedScripts = null) {
  const mark = fixedAccentMark(node, ctx);
  // TeX section 709: char_box includes the italic correction, unlike
  // the raw advance of a glyph fetched from an explicit text face.
  const markWidth = mark.width + mark.italic;
  const cramped = { ...ctx, cramped: true };
  const nucleus = build(node.base, cramped);
  const character = singleAccentCharacter(node.base, cramped);
  const skew = character ? (character.font.skewKern?.[character.glyph] || 0) * fontSize(ctx) : 0;
  let body = nucleus;
  let delta = Math.min(nucleus.height, mark.font.parameters.XHEIGHT * fontSize(ctx));
  // TeX sections 738-742: scripts on a character accentee move inside the
  // nucleus box, but the accent stays centered on its original clean width.
  if (attachedScripts && character) {
    body = scripts({ ...attachedScripts, base: node.base }, ctx);
    delta += body.height - nucleus.height;
  }
  const box = empty();
  append(box, mark, skew + (nucleus.width - markWidth) / 2, delta - body.height - mark.depth);
  append(box, body, 0);
  box.width = body.width;
  box.character = false;
  return box;
}

function fraction(node, ctx) {
  if (!node.hasBarLine || node.barSize || node.leftDelim || node.rightDelim || node.continued) return unsupported();
  const childStyle = ctx.style === 0 ? 1 : Math.min(3, ctx.style + 1);
  const num = build(node.numer, { ...ctx, style: childStyle });
  const den = build(node.denom, { ...ctx, style: childStyle, cramped: true });
  const rule = ruleThickness(ctx);
  const axis = parameter(ctx, "AXISHEIGHT");
  const clearance = (ctx.style === 0 ? 3 : 1) * rule;
  const up = Math.max(parameter(ctx, ctx.style === 0 ? "NUM1" : "NUM2"), num.depth + axis + rule / 2 + clearance);
  const down = Math.max(parameter(ctx, ctx.style === 0 ? "DENOM1" : "DENOM2"), den.height - axis + rule / 2 + clearance);
  const width = Math.max(num.width, den.width);
  const box = empty();
  // TeX inserts \nulldelimiterspace (1.2pt) at each end of an ordinary \over.
  box.width = width + 2.4;
  append(box, num, 1.2 + (width - num.width) / 2, -up);
  append(box, den, 1.2 + (width - den.width) / 2, down);
  box.items.push({ type: "rule", x: 1.2, y: -axis - rule / 2, width, height: rule, color: ctx.color });
  return box;
}

function scripts(node, ctx, shapedBase) {
  let accentee = node.base;
  // TeX section 1186 removes braces around a lone accent noad before
  // attaching scripts; KaTeX retains an ordgroup in that spelling.
  while (accentee?.type === "ordgroup" && accentee.body.length === 1) accentee = accentee.body[0];
  if (accentee?.type === "accent" && singleAccentCharacter(accentee.base, ctx)) {
    return accent(accentee, ctx, node);
  }
  const base = shapedBase ?? (node.base ? build(node.base, ctx) : empty());
  if (base.atom === "op" && typeof base.sideScripts !== "boolean") return unsupported();
  const subCtx = scriptContext(ctx, true);
  const supCtx = scriptContext(ctx);
  const sub = node.sub ? build(node.sub, subCtx) : null;
  const sup = node.sup ? build(node.sup, supCtx) : null;
  if (base.atom === "op" && !base.sideScripts) return namedOperatorLimits(base, sub, sup, ctx);
  let up = base.character ? 0 : base.height - parameter(supCtx, "SUPDROP");
  let down = base.character ? 0 : base.depth + parameter(subCtx, "SUBDROP");
  const xHeight = parameter(ctx, "XHEIGHT");
  if (sup) up = Math.max(up, parameter(ctx, ctx.cramped ? "SUP3" : ctx.style === 0 ? "SUP1" : "SUP2"), sup.depth + xHeight / 4);
  if (sub && !sup) down = Math.max(down, parameter(ctx, "SUB1"), sub.height - 0.8 * xHeight);
  if (sub && sup) {
    down = Math.max(down, parameter(ctx, "SUB2"));
    const gap = (up - sup.depth) - (sub.height - down);
    const minGap = 4 * ruleThickness(ctx);
    if (gap < minGap) {
      down += minGap - gap;
      const correction = 0.8 * xHeight - (up - sup.depth);
      if (correction > 0) { up += correction; down -= correction; }
    }
  }
  const italic = base.character ? base.italic || 0 : 0;
  const box = empty();
  append(box, base, 0);
  if (sup) append(box, sup, base.width, -up);
  if (sub) append(box, sub, base.width - italic, down);
  box.width = base.width + Math.max(sup ? sup.width : -italic, sub ? sub.width - italic : 0) + 0.5;
  box.atom = base.atom;
  return box;
}

function namedOperatorLimits(base, sub, sup, ctx) {
  const size = ctx.mathExtension === "ams" ? fontSize(ctx) : 10;
  const metrics = nativeMathFont("CMEX", size).parameters;
  const gap = n => metrics[`BIGOPSPACING${n}`] * size;
  const box = { ...empty(), atom: "op", character: false,
    width: Math.max(base.width, sub?.width || 0, sup?.width || 0) };
  // TeX's boxed operator nucleus has no italic skew. Extension-font spacing
  // sets the clearance and the invisible outer kern, even for an empty limit.
  // Paint in vlist order: upper limit, nucleus, lower limit.
  if (sup) {
    const y = -base.height - Math.max(gap(1), gap(3) - sup.depth) - sup.depth;
    append(box, sup, (box.width - sup.width) / 2, y);
    box.height = Math.max(box.height, sup.height - y + gap(5));
  }
  append(box, base, (box.width - base.width) / 2);
  if (sub) {
    const y = base.depth + Math.max(gap(2), gap(4) - sub.height) + sub.height;
    append(box, sub, (box.width - sub.width) / 2, y);
    box.depth = Math.max(box.depth, sub.depth + y + gap(5));
  }
  return box;
}
