export const texPackage = {
  "name": "fontenc",
  "status": "partial",
  "implementedBy": "src/frontend/standalone-glue.js:standaloneLeadingSpace + src/tex/textSpacing.js:classRomanSpaceSp",
  "features": [
    "OT1/T1 option order and native Roman interword glue for a supported standalone document prefix"
  ],
  "requires": [],
  "localSource": "/usr/local/texlive/2025/texmf-dist/tex/latex/base/fontenc.sty",
  "localDoc": null,
  "localSourceReviewed": [
    "fontenc.sty:78-116 (option order and usefont), t1cmr.fd (EC family genb), ecrm1000/ecrm1095/ecrm1200.tfm (fontdimen2)"
  ],
  "caseCount": 7,
  "caseExamples": [
    "kalman diagram set",
    "nn stacked blocks neuralnet 3d def pgf set style",
    "table color",
    "table comparison many",
    "table comparison med",
    "time snake frames and arrows timeline figure foreach",
    "time vertical multiple on year timeline text environment command learn"
  ],
  "observedOptions": [
    "T1"
  ],
  "notes": "Standalone page prefixes use the last explicit OT1/T1 encoding and the class-sized Roman font's native word space. This does not select T1 glyphs throughout a picture or implement arbitrary font encodings. Evidence: docs/qa/2026-12-12-flowchart-standalone.md."
};
