# Vector accents, ellipses and endpoint labels

The [vector chain](../../test/fixtures/native-math-vectors.tex) checks
accent placement and node spacing together. A generic horizontal arrow
missed the skew of italic letters, and the wrong ellipsis width moved
every following node.

![Native TeX, tikztosvg, and Chrome comparisons for the vector chain](assets/vector-accents.png)

## Native rules

- MacTeX 2025: `fontmath.ltx` declares `\vec` as a math accent at OML
  slot 7E. `omlcmm.fd` selects skew character 127. The Computer Modern
  italic and bold italic fonts now expose the spacing glyph at U+E07E.
  The renderer uses its optical metrics, not a combining arrow.
- TeX sections 709 and 738-742 use the character advance plus italic
  correction, add the skew kern and give the accent zero advance.
  Scripts remain attached to the nucleus. The [metric probe](../../test/fixtures/native-math-accent-metrics.tex)
  gives a 1.474 pt rightward offset over `F_1` and -0.42708 pt over `g`.
- `latex.ltx` defines the low dots as an inner group of three punctuation
  dots. The thin spaces disappear in script style. The widths are
  11.66661 pt and 7.125 pt respectively. `\cdots` uses centered dots.
- `tikz.code.tex` (3813, 4160) applies `sloped` through a path timer.
  Untimed endpoint labels stay upright, while `midway,sloped` still rotates.

## Comparison

Chrome rendered the workbench at 4x. The two independent references were
pdfLaTeX with pdftocairo at 384 dpi and `tikztosvg --pdflatex -p qa-nodes`
with rsvg-convert. The five chain centers match TeX to within 0.001 pt,
including the last center at 100.08833 pt (TeX: 100.08781 pt).
All 36 vector examples improved against both references, and the 713
browser examples produced no diagnostics. The physics diagram's final
`p` and `E` no longer rotate with the preceding segments.

The magnetic tape outline still differs. In a separate bold-vector probe,
the converter's extra amsmath preamble produced a tilde for `\mathbf{\vec x}`;
the source document's PDF is authoritative there. Wide accents and
`\overrightarrow` are outside this change.
