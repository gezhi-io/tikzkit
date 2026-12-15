import { mathFallbackText } from "../../tikz/text.js";
import { browserNiceFractions } from "../../tex/niceFraction.js";
import {
  TIKZ_MATH_ITALIC_FONT_FAMILY,
  TIKZ_MATH_MAIN_FONT_FAMILY
} from "../../tikz/metrics.js";
import { escapeAttribute, escapeText } from "./escape.js";
import { formatSvgNumber as format } from "./format.js";
import { readBalancedGroup, skipInlineWhitespace } from "./mathFallbackSyntax.js";
import { renderMathTextWithUprightOperators, renderScriptedSegmentsContent, scriptedMathFallback } from "./mathScriptFallback.js";
import { renderScopedUprightMathContent } from "./mathUprightFallback.js";
import { svgTextAnchorPoint } from "./textLayout.js";

const CMR7_FONT_FAMILY = "TikZKitCMR7, TikZKitCMUSerif, serif";

export function niceFractionMathFallback(tex) {
  const source = String(tex || "");
  const fraction = browserNiceFractions(source).next().value;
  if (!fraction) return null;
  const { start, end, numerator, denominator } = fraction;
  return { prefix: source.slice(0, start), suffix: source.slice(end), numerator, denominator };
}

export function renderNiceFractionMathFallback(item, parts, baseFontSize, unit, color, fontWeight) {
  const anchor = svgTextAnchorPoint(item, unit);
  return `<text class="tikz-nicefrac" x="${format(anchor.x)}" y="${format(anchor.y)}" fill="${color}" text-anchor="${anchor.anchor}" dominant-baseline="middle" font-size="${format(
    baseFontSize
  )}" font-style="italic"${fontWeight ? ` font-weight="${fontWeight}"` : ""} font-family="${escapeAttribute(
    TIKZ_MATH_ITALIC_FONT_FAMILY
  )}">${renderNiceFractionMathContent(parts, baseFontSize)}</text>`;
}

export function renderNiceFractionMathContent(parts, baseFontSize) {
  const scriptFontSize = baseFontSize * 0.7;
  const numeratorRaise = baseFontSize * 0.2;
  const beforeSolidusKern = -2 * (baseFontSize / 18);
  const afterSolidusKern = -(baseFontSize / 18);
  const binaryOperatorSpace = 4 * (baseFontSize / 18);
  const prefix = renderSurroundingMath(parts.prefix, baseFontSize, binaryOperatorSpace);
  const suffix = renderSurroundingMath(parts.suffix, baseFontSize, binaryOperatorSpace, true);
  const numerator = renderNiceFractionPart(parts.numerator, scriptFontSize);
  const denominator = renderNiceFractionPart(parts.denominator, scriptFontSize);
  return `${prefix}<tspan class="tikz-nicefrac-numerator" dy="${format(-numeratorRaise)}" font-size="${format(
    scriptFontSize
  )}" font-family="${escapeAttribute(niceFractionPartFont(parts.numerator))}" font-style="${niceFractionPartStyle(
    parts.numerator
  )}">${numerator}</tspan><tspan class="tikz-nicefrac-solidus" dy="${format(numeratorRaise)}" dx="${format(
    beforeSolidusKern
  )}" font-size="${format(baseFontSize)}" font-family="${escapeAttribute(
    TIKZ_MATH_MAIN_FONT_FAMILY
  )}" font-style="normal">/</tspan><tspan class="tikz-nicefrac-denominator" dx="${format(
    afterSolidusKern
  )}" font-size="${format(scriptFontSize)}" font-family="${escapeAttribute(
    niceFractionPartFont(parts.denominator)
  )}" font-style="${niceFractionPartStyle(parts.denominator)}">${denominator}</tspan>${suffix}`;
}


function renderNiceFractionPart(value, fontSize) {
  const source = unwrapUprightMathScope(value);
  const scripted = scriptedMathFallback(source, { allowSimpleScripts: true });
  if (scripted) return renderScriptedSegmentsContent(scripted, fontSize);
  return renderMathTextWithUprightOperators(mathFallbackText(source).replace(/\s+/g, " ").trim());
}

function niceFractionPartFont(value) {
  const source = String(value || "");
  if (/\\(?:mathrm|textrm|textnormal)\b/.test(source) || !/[A-Za-z]/.test(mathFallbackText(source))) {
    return CMR7_FONT_FAMILY;
  }
  return TIKZ_MATH_ITALIC_FONT_FAMILY;
}

function niceFractionPartStyle(value) {
  return niceFractionPartFont(value) === CMR7_FONT_FAMILY ? "normal" : "italic";
}

function renderSurroundingMath(value, baseFontSize, binaryOperatorSpace, isSuffix = false) {
  const source = String(value || "");
  const preserveLeadingSpace = /^\s*~/.test(source);
  const preserveTrailingSpace = /~\s*$/.test(source);
  const preserveTrailingThinSpace = /\\,\s*$/.test(source);
  const sourceWithoutThinSpace = source.replace(/\\,\s*$/, "");
  const plain = mathFallbackText(sourceWithoutThinSpace).replace(/\s+/g, " ").trim();
  if (!plain && !renderScopedUprightMathContent(sourceWithoutThinSpace, baseFontSize)) return "";
  const scoped = renderScopedUprightMathContent(sourceWithoutThinSpace, baseFontSize);
  const spaced = `${preserveLeadingSpace ? "\u00a0" : ""}${plain}${preserveTrailingSpace ? "\u00a0" : ""}`;
  const content = scoped || renderMathTextWithUprightOperators(spaced);
  const trailingThinSpace = preserveTrailingThinSpace
    ? `<tspan class="tikz-math-thin-space" dx="${format(baseFontSize / 6)}"></tspan>`
    : "";
  if (isSuffix && spaced.startsWith("⋅")) {
    const remainder = spaced.slice(1).trimStart();
    return `<tspan class="tikz-nicefrac-suffix" dx="${format(binaryOperatorSpace)}"><tspan font-family="${escapeAttribute(
      TIKZ_MATH_MAIN_FONT_FAMILY
    )}" font-style="normal">⋅</tspan><tspan dx="${format(binaryOperatorSpace)}"></tspan>${renderMathTextWithUprightOperators(remainder)}</tspan>${trailingThinSpace}`;
  }
  const className = isSuffix ? "tikz-nicefrac-suffix" : "tikz-nicefrac-prefix";
  return `<tspan class="${className}">${content}</tspan>${trailingThinSpace}`;
}

function unwrapUprightMathScope(value) {
  const source = String(value || "").trim();
  const match = source.match(/^\\(?:mathrm|textrm|textnormal)\b/);
  if (!match) return source;
  const group = readBalancedGroup(source, skipInlineWhitespace(source, match[0].length));
  return group && group.end === source.length ? group.content : source;
}
