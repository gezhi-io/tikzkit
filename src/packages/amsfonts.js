export const texPackage = {
  "name": "amsfonts",
  "status": "partial",
  "implementedBy": "src/tikz/textMetrics.js + src/renderers/svg/renderSvg.js + src/tex/mathBox.js + src/tex/mathFonts.js:nativeMathFont + scripts/build-cm-math.py",
  "features": [
    "Native MSBM optical faces for blackboard-bold capitals",
    "other math fonts delegated to KaTeX or SVG text fallback"
  ],
  "requires": [],
  "localSource": "/usr/local/texlive/2025/texmf-dist/tex/latex/amsfonts/amsfonts.sty",
  "localDoc": null,
  "localSourceReviewed": "amsfonts.sty:60,107-109 (AMSb symbol font and mathbb alphabet); umsb.fd:31-35 (MSBM design-size ranges)",
  "caseCount": 1,
  "caseExamples": [
    "kalman diagram set"
  ],
  "observedOptions": [],
  "notes": "amsfonts.sty assigns \\mathbb to AMSb. For A-Z, native math follows umsb.fd at the current math size: msbm5 below 6pt, msbm7 from 6pt to below 8pt, and msbm10 from 8pt. Lowercase and digits are not covered by this native alphabet; other AMS fonts and symbols remain partial. See docs/qa/2026-12-10-sized-node-paragraphs.md."
};
