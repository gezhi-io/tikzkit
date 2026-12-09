export const texPackage = {
  "name": "pgfplotstable",
  "status": "partial",
  "implementedBy": "src/frontend/pgfplotstable.js:collectPgfplotstableReads/lowerPgfplotstableTypeset; src/pgf/numberFormat.js; src/frontend/parser.js:extractTabularPictureLayouts; src/engine/evaluate.js:appendTabularPictureLayouts; src/engine/tabularText.js",
  "features": [
    "\\pgfplotstableread macro data for addplot table",
    "\\pgfplotstabletypeset inline or read-table output with basic headers, rows, columns, and col sep",
    "per-column int detect, fixed/fixed zerofill, sci/sci zerofill/sci subscript/sci superscript, controlled sci generic templates, precision, sci precision, and use comma number printing",
    "per-column dec sep align for supported fixed decimal cells",
    "sci sep align and dec sep align: independent TeX fragment widths, spanning l/c/r headers, shared row baselines"
  ],
  "requires": [
    "pgfplots",
    "array"
  ],
  "localSource": "/usr/local/texlive/2025/texmf-dist/tex/latex/pgfplots/pgfplotstable.sty",
  "localDoc": "/usr/local/texlive/2025/texmf-dist/doc/latex/pgfplots/pgfplotstable.pdf",
  "localSourceReviewed": [
    "/usr/local/texlive/2025/texmf-dist/tex/latex/pgfplots/pgfplotstable.sty (loads pgfplots, pgfplotstable.code.tex, and array for decimal alignment, lines 29-37)",
    "/usr/local/texlive/2025/texmf-dist/tex/generic/pgfplots/numtable/pgfplotstable.code.tex (the default typeset path begins/ends a tabular, selects all columns when columns is empty, accepts the documented column separators, and dec/sci sep align create r@{}l pairs with spanning headers, lines 219-330, 361-362, 1086-1105, and 1307-1348)",
    "/usr/local/texlive/2025/texmf-dist/tex/generic/pgf/math/pgfmathfloat.code.tex (shared scientific printer inserts the exponent marker before the second fragment, including superscript, subscript and generic presentations; lines 866-941)",
    "/usr/local/texlive/2025/texmf-dist/tex/latex/tools/array.sty (tabular baseline struts and preamble; lines 208-215)",
    "/usr/local/texlive/2025/texmf-dist/doc/latex/pgfplots/pgfplotstable.pdf (basic table typesetting, header/column selection, fixed/scientific formatting, and decimal-alignment overview, pages 5-15)"
  ],
  "caseCount": 314,
  "caseExamples": [
    "fileIO circles from data",
    "fileIO table read data fileio pgf table",
    "fileIO time read data timeline fileio pgf foreach text",
    "agronomia",
    "analise covarianca efeitos",
    "anotacoes intersecao",
    "anova one factor null hypothesis",
    "association is not causation",
    "barras erro",
    "barras",
    "bias variance mse",
    "bias variance mse2"
  ],
  "observedOptions": [
    "col sep=space|comma|tab|&",
    "columns={...}",
    "columns/<name>/.style",
    "column name",
    "int detect",
    "fixed",
    "fixed zerofill",
    "sci",
    "sci zerofill",
    "precision",
    "sci precision",
    "sci subscript",
    "sci superscript",
    "sci generic",
    "sci generic/mantissa sep",
    "sci generic/empty mantissa sep",
    "sci generic/exponent",
    "retain unit mantissa=false",
    "use comma",
    "dec sep align",
    "sci sep align"
  ],
  "notes": "Inline and registered tables support basic headers, column selection and a subset of fixed and scientific number printing. For dec sep align and sci sep align, data occupy a right/left column pair without a gap; a single header spans both. Mantissa and exponent are independent math boxes sharing a baseline, including direct superscript/subscript and supported sci generic templates. Column widths use independent maxima, not centered row groups. Full TeX callback expansion, dcolumn, non-finite values and arbitrary postprocessing are not implemented. Native and browser evidence: docs/qa/2026-12-10-pgfplotstable-pair-alignment.md."
};
