export const texPackage = {
  "name": "units",
  "status": "partial",
  "implementedBy": "src/tikz/text.js:normalizeBrowserMathMacros + src/tex/niceFraction.js + src/tex/mathBox.js + src/tikz/textMetrics.js + src/renderers/svg/mathUprightFallback.js + src/renderers/svg/mathNiceFractionFallback.js",
  "features": [
    "Loads nicefrac semantics for math-mode \\nicefrac output",
    "Math-mode \\unit[<value>]{<unit>} with tight spacing, italic variables, and scoped upright unit text",
    "Math-mode \\unitfrac[<value>]{<numerator>}{<denominator>} through upright \\nicefrac, including nested denominator scripts"
  ],
  "requires": ["ifthen", "nicefrac"],
  "localSource": "/usr/local/texlive/2025/texmf-dist/tex/latex/units/units.sty",
  "localDoc": null,
  "localSourceReviewed": true,
  "caseCount": 4,
  "caseExamples": [
    "3d hypersurface 3",
    "hidden-markov-model-abc-2"
  ],
  "observedOptions": ["tight", "loose"],
  "notes": "Reviewed TeX Live 2025 units.sty and nicefrac.sty. Math-mode \\unit and \\unitfrac retain the optional value, tight 3mu gap and scoped \\mathrm. Fraction parts and nested scripts use native CM boxes on shared row baselines. Evidence: docs/qa/2026-08-08-units-math-mode.md and docs/qa/2026-12-15-multiline-node-math.md. Text-mode spacing and the loose option remain unsupported."
};
