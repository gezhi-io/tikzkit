export const texPackage = {
  "name": "amssymb",
  "status": "partial",
  "implementedBy": "src/tikz/text.js + src/tikz/textMetrics.js + src/renderers/svg/mathScriptFallback.js + src/renderers/svg/mathNode.js + src/tex/mathBox.js + src/tex/mathFonts.js:nativeMathFont + scripts/build-cm-math.py",
  "features": [
    "SVG-text fallback for common relation symbols (leqslant/geqslant, nleq/ngeq, nsubseteq/nsupseteq, rightsquigarrow/leadsto, therefore/because) and varnothing",
    "Native blackboard-bold capitals from the amsfonts MSBM 5/7/10 faces",
    "other symbols delegated to browser math or SVG text fallback"
  ],
  "requires": [],
  "localSource": "/usr/local/texlive/2025/texmf-dist/tex/latex/amsfonts/amssymb.sty",
  "localDoc": null,
  "localSourceReviewed": "amssymb.sty:34 (requires amsfonts) and AMS symbol declarations; amsfonts.sty:60,107-109 and umsb.fd:31-35 (inherited AMSb alphabet and optical sizes)",
  "caseCount": 17,
  "caseExamples": [
    "A3C execution / a3c_execution",
    "A3C neural network / a3c_neural_network",
    "muxstep pipeline / muxstep_pipeline",
    "Reinforcement learning greedy policy / reinforcement_learning_greedy_policy",
    "disk to plane",
    "ergodic",
    "operator orderings",
    "colorized equation equation",
    "doc ml cnn",
    "doc ml single cnn",
    "ml cnn",
    "ml single cnn"
  ],
  "observedOptions": [],
  "notes": "Reviewed local TeX Live amssymb.sty on 2026-08-08: the implemented relation symbols are declared with \\mathrel and varnothing with \\mathord. Broad AMSa/AMSb symbol coverage remains partial. amssymb.sty loads amsfonts; its \\mathbb capitals share the native MSBM 5/7/10 optical faces. This adds no general AMS symbol coverage. See docs/qa/2026-12-10-sized-node-paragraphs.md."
};
