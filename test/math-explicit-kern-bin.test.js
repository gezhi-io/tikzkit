import test from "node:test";
import assert from "node:assert/strict";
import { layoutNativeMath } from "../src/tex/mathBox.js";

// pdfLaTeX: \setbox0=\hbox{$<formula>$}\typeout{\the\wd0}, default cmr10.
test("explicit math kerns do not terminate the binary-operator context", () => {
  for (const [formula, width] of [
    ["1.00\\,\\times\\,10^{}", 43.83325],
    ["\\,\\times\\,10^{}", 21.61108],
    ["1\\,+\\,", 16.11107],
    ["1\\,+\\,=2", 34.44430],
    ["1\\,+\\,+\\,2", 34.99985],
  ]) {
    const box = layoutNativeMath(formula);
    assert.ok(Math.abs(box.width - width) < 0.001, formula + ": " + box.width);
  }
});
