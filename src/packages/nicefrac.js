export const texPackage = {
  name: "nicefrac",
  status: "partial",
  implementedBy: "src/tikz/text.js + src/tex/niceFraction.js + src/tex/mathBox.js + src/tikz/textMetrics.js + src/renderers/svg/mathNiceFractionFallback.js",
  features: [
    "math-mode nice fractions",
    "optical script and scriptscript sizes with math-alphabet M-height offsets",
    "TeX -2mu/-1mu solidus kerning",
    "optional math alphabet style"
  ],
  requires: ["ifthen"],
  localSource: "/usr/local/texlive/2025/texmf-dist/tex/latex/units/nicefrac.sty",
  localDoc: null,
  localSourceReviewed: true,
  caseCount: 3,
  caseExamples: [
    "linear-functions",
    "hidden-markov-model-abc",
    "hidden-markov-model-abc-2"
  ],
  observedOptions: ["nice"],
  notes: "Reviewed TeX Live 2025 nicefrac.sty. Native math uses optical script sizes, the difference of M heights, and -2mu/-1mu around the CMMI slash. Multiline rows and edge labels share the same box. See docs/qa/2026-12-15-multiline-node-math.md. Text mode and the ugly option remain unsupported."
};
