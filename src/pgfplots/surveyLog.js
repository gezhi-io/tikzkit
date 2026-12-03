import { PGF_SP, pgfDimension, pgfFixedMultiply, pgfFixedReciprocal, pgfPrintDimension } from "../engine/pgf-fixed-point.js";

// pgfmathlog@float decomposes M*10^E. Its basic ln reduces the positive
// mantissa to [1,2] and approximates log2 by Horner steps in TeX dimensions.
// Comparing exact JS logarithms is visibly wrong at some *inclusive* bounds.
const coefficients = [.04300521312, -.4025153233, 1.589480044, -3.489886985, 5.047861502, -2.787927935].map(pgfDimension);
const lnTwo = pgfDimension(.6931471806), lnTen = pgfDimension(2.302585);

function naturalLogRegister(value) {
  if (!(value > 0) || !Number.isFinite(value)) return NaN;
  const [digits, exponent] = value.toExponential().split("e");
  const mantissa = pgfDimension(digits);
  const shifts = mantissa > 2 ? Math.floor(Math.log2(mantissa)) : 0;
  const x = Math.trunc(mantissa * PGF_SP / 2 ** shifts) / PGF_SP;
  let result = coefficients[0];
  for (let i = 1; i < coefficients.length; i++) result = pgfFixedMultiply(result, x) + coefficients[i];
  return pgfFixedMultiply(result + shifts, lnTwo) + Number(exponent) * lnTen;
}

export function surveyLogTransform(base) {
  const multiplier = base === Math.E ? null : pgfFixedReciprocal(naturalLogRegister(base));
  return raw => {
    const value = naturalLogRegister(raw);
    if (!Number.isFinite(value)) return NaN;
    return Number(pgfPrintDimension(multiplier === null ? value : pgfFixedMultiply(value, multiplier)));
  };
}
