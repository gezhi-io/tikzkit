export const texPackage = {
  "name": "array",
  "status": "partial",
  "implementedBy": "src/frontend/parser.js:extractTabularPictureLayouts/inlineNodePicture, src/engine/evaluate.js:tabularPictureBox/measureInlineNodePicture, src/engine/tabularPictures.js, src/engine/tabularText.js, src/tikz/libraries/tikzmark.js:lowerInlineTabularTikzmarks",
  "localSourceReviewed": true,
  "features": [
    "marked top-level tabular lowered to a TikZ matrix",
    "vertical rules and single/double hline rules",
    "tikzmark anchors for a same-picture overlay",
    "document tabular layout for nested tikzpictures with l/c/r columns",
    "explicit blank rows, row skips, single and double rules, and inter-picture glue",
    "per-picture baseline from bottom edge, dimension or local coordinate"
  ],
  "requires": [],
  "localSource": "/usr/local/texlive/2025/texmf-dist/tex/latex/tools/array.sty",
  "localDoc": null,
  "caseCount": 3,
  "caseExamples": [
    "flow direction of arrival diagram matrrix table",
    "table color",
    "LaTeX-examples B-tree 3 evolution"
  ],
  "observedOptions": [],
  "notes": "Document tabular measures l/c/r cells, inline text and TikZ boxes on row baselines. The 10pt article layout supports default, length and coordinate baselines, blank rows, explicit row skips, empty intercolumn material, and single/double rules with or without array. General preambles, paragraph columns, spanning cells, custom table registers, tabular* and remembered page positions remain partial. See docs/qa/2026-12-15-tabular-pictures.md."
};

texPackage.registryImplementedByLatest = "src/tikz/libraries/markedTabular.js;src/tex/mathBox.js";
texPackage.localSourceReviewedLatest = "array.sty, latex.ltx, fontmath.ltx, tikz.code.tex, pgfcorescopes.code.tex and pgfsys.code.tex (rule advances, struts, inline picture baselines, array math spacing and diagonal dots)";
texPackage.registryNoteSuffixLatest = "Marked plain-text tabular cells retain l/c/r alignment, struts and double rules; marked math arrays retain math-list positions for fit overlays. See docs/qa/2026-12-08-high-difference-eight.md.";
