# Numeric table alignment in pgfplotstable

This review covers the gallery's five scientific superscript, subscript, generic,
standard scientific and fixed decimal separator-alignment fixtures. It does not
claim general LaTeX tabular preambles, arbitrary TeX callbacks or nonfinite values.

## What the number printer actually emits

The native `outfile` option exposes the input to LaTeX's table engine. For example,
in the superscript fixture the plain and aligned forms of the same number are:

```tex
\pgfutilensuremath{1.00^{-3}}   % one math box
$1.00$&$^{-3}$                  % two separately typeset math boxes
```

The direct subscript behaves analogously. In this fixture the right-hand fragment
is **not** empty. The previous August reviews inferred otherwise from the printer
names. In `pgfmathfloat.code.tex`, the shared scientific printer inserts the
exponent marker *between* fragments. In `pgfplotstable.code.tex` (lines 219-330),
the alignment styles replace the appropriate marker with a cell break, create an
`r@{}l` pair and span the header over the pair. A decimal splits before its separator.

TeX first measures the two physical columns independently, even if the widest
fragments occur on different rows. Extra width from a spanning header belongs
to the last column, not half on each side. The two halves must share a row
baseline, not a vertical center. In the default table, `array.sty` constructs a
row strut from the document's strut box (8.4 pt high, 3.6 pt deep at 10 pt).

The generic example has a separate content difference. A bare `#1` inside the
outer `columns/.../.style` binds to that style's absent argument. MacTeX prints
`10` with an empty superscript, not a numeric exponent. A doubled `##1` in the
same style or a direct `#1` on the formatter preserves the exponent. Once that
was fixed, the browser still under-spaced its multiplication sign. The native
box for `1.00\,\times\,10^{}` is 43.83325 TeX pt wide: a thin space does not
cancel the binary operator's normal spacing. At the start of the right half,
however, the multiply sign has no preceding operand.

## Visual check

![Five tables: Chrome before and after, original MacTeX PDF, tikztosvg and page-origin overlay](assets/pgfplotstable-pair-alignment.png)

Each row uses the same figure and physical scale throughout; there is no
translation or independent resize in the overlay. Chrome rendered the source
in the workbench at 384 dpi. MacTeX compiled each original document and local
tikztosvg used the same table body with matching rectangular page margins.
The two references agree on the row count and page dimensions. After the fix
all five had no unmatched ink beyond the 2-device-pixel tolerance in either
direction. All 394 non-space glyphs also matched the PDF in sequence; the
largest glyph-origin component difference was 0.037 bp (under 0.2 device
pixels at this scale). This is not a claim of pixel-identical antialiasing.

## Reproduce the reference

From the repository root, with MacTeX on PATH:

```sh
out=$(mktemp -d)
pdflatex -no-shell-escape -halt-on-error -output-directory="$out" \
  '\AtBeginDocument{\pgfplotstableset{outfile=expanded.txt}}\input{test/fixtures/examples/pgfplots/pgfplotstable-sci-superscript.tex}'
cat "$out/expanded.txt"
node --test test/pgfplotstable-{typeset,pair-geometry}.test.js test/math-explicit-kern-bin.test.js
```

In the unmodified standalone superscript PDF, the first aligned mantissa starts
at **(113.076, 22.316) bp** and the minus sign in its exponent at
**(130.788, 18.701) bp**, measured from the upper-left page corner.
The regression checks both glyph origins and the 195.047 by 75.716 bp page.
