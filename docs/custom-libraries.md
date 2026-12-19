# Personal TikZ libraries

A library is a piece of TikZ source, not a fork of the renderer. Keep your
colors, node styles and commands together. Register its **text** with TikZKit,
then use `\usetikzlibrary{gezhi}` in each diagram that needs it.

**Requirements:** [Install TikZKit](getting-started.md#1-install) version
`1.1.0` or newer for `customLibraries`, embedded libraries and `--library`.
The workbench and example files live in the repository.
Run the commands below from a checkout
after `npm install`, or use `npx tikz2svg` in place of `node bin/tikz2svg.js`
with your own files in an npm project.

## Try it in the workbench

Run `npm run web`, open the URL it prints, choose **New source**, and render
the following block. The workbench keeps the embedded file in memory.
Change `1A5962` or `8mm` and render again to check that the style and placement
are independent of the two labels.

```tikz
\begin{filecontents*}{tikzlibrarycards.code.tex}
\usetikzlibrary{positioning}
\definecolor{cardInk}{HTML}{1A5962}
\tikzset{card/.style={draw=cardInk,thick,rounded corners=3pt,minimum width=18mm}}
\newcommand{\mycard}[3][]{\node[card,#1] (#2) {#3};}
\end{filecontents*}
\usetikzlibrary{cards}
\begin{tikzpicture}
  \mycard{a}{Read}
  \mycard[right=8mm of a]{b}{Draw}
  \draw[->,cardInk] (a) -- (b);
\end{tikzpicture}
```

The file name follows the TikZ convention: `tikzlibrary` + `cards` +
`.code.tex`. The declaration, not the presence of the file, activates the
library. The same block works as a single Markdown `tikz` fence. Separate
fences are separate documents; for shared definitions, use the option below.

## Reuse one file

The complete example consists of [tikzlibrarygezhi.code.tex](../examples/custom-libraries/tikzlibrarygezhi.code.tex)
and [flow.tex](../examples/custom-libraries/flow.tex). The diagram only needs:

```tex
\usetikzlibrary{gezhi}
\begin{tikzpicture}
  \gzstep{input}{TikZ}
  \gzstep[right=8mm of input]{parse}{Parse}
  \gzstep[right=8mm of parse,gz result]{output}{SVG}
  \gzlink{input}{parse}
  \gzlink{parse}{output}
\end{tikzpicture}
```

- `\gzstep[options]{id}{label}` creates a named node. The optional argument
  defaults to empty. It follows the `gz step` style, so local keys win.
- `gz step` sets a 19 mm by 8 mm minimum box with 3 pt corners.
  `gz result` overrides the border, fill and text colors of the last node.
- `\gzlink{from}{to}` draws a thick arrow between node borders. Both commands
  include their own semicolon. The library imports `positioning` for the
  8 mm gaps and `arrows.meta` for consistent arrow tips.

![MacTeX, tikztosvg, the Chrome workbench and a doubled pixel difference against MacTeX](images/custom-libraries.png)

The Chrome workbench and CLI produced the same SVG. The comparison uses
MacTeX 2025 and local `tikztosvg` at 384 dpi, with a 4 pt page border.
The faint differences are along glyphs and curved edges. Without an explicit
`arrows.meta` import the converter's default `tikz-cd` package changes the tips.

### Command line

```sh
node bin/tikz2svg.js examples/custom-libraries/flow.tex \
  --library gezhi=examples/custom-libraries/tikzlibrarygezhi.code.tex \
  --strict -o flow.svg
```

Paths are relative to the working directory. Repeat `--library name=path`
for additional files, including any personal dependencies. Duplicate names
are errors. To compare with a native TeX installation, run `pdflatex flow.tex`
from `examples/custom-libraries/`. TeX will find the same library there.

### Node.js

Run `node examples/custom-libraries/render.mjs > flow.svg` or use the
[runnable module](../examples/custom-libraries/render.mjs) as a starting point:

```js
import { readFile } from "node:fs/promises";
import { tikzToSvgAsync } from "@gezhi-io/tikzkit";

const read = name => readFile("examples/custom-libraries/" + name, "utf8");
const customLibraries = { gezhi: await read("tikzlibrarygezhi.code.tex") };
const result = await tikzToSvgAsync(await read("flow.tex"), { customLibraries });
if (!result.ok) throw new Error(result.diagnostics.map(d => d.message).join("\n"));
console.log(result.svg);
```

### Browser and Markdown

In a Vite app with TikZKit installed, put the two example files next to your
module. `?raw` imports the file contents as strings. With another bundler,
supply the equivalent strings from your application.

```js
import { tikzToSvgAsync } from "@gezhi-io/tikzkit";
import gezhi from "./tikzlibrarygezhi.code.tex?raw";
import source from "./flow.tex?raw";

const options = { customLibraries: { gezhi } };
const result = await tikzToSvgAsync(source, options);
if (!result.ok) throw new Error(result.diagnostics.map(d => d.message).join("\n"));
document.querySelector("#preview").innerHTML = result.svg;
```

For [Markdown rendering](getting-started.md), pass the same `options` to
`tikzToSvgAsync(part.content, options)` for every TikZ block. No definitions
leak from one block to the next.

## Two more diagrams

### Branch one input into two outputs

[![Notes pass through a parser to Web and Print](images/examples/fan-out.png)](images/examples/fan-out.svg)

[fan-out.tex](../examples/custom-libraries/fan-out.tex) uses the same
`gezhi` file as the first diagram. The two output nodes share a horizontal
gap of 15 mm. Opposite `yshift` values put them above and below the parser.
The first segment runs halfway across the gap, then `|-` routes the line
vertically and finally horizontally to the output.

```tex
\gzstep[right=15mm of parse,yshift=8mm,gz result]{web}{Web}
\draw[gz link] (parse.east) -- ++(0.75,0) |- (web.west);
```

Try changing both shifts from `8mm` to `12mm`, keeping their opposite signs.
The branch point stays fixed.

```sh
node bin/tikz2svg.js examples/custom-libraries/fan-out.tex \
  --library gezhi=examples/custom-libraries/tikzlibrarygezhi.code.tex \
  --strict -o fan-out.svg
```

### Add a revision loop in a second library

[![A dashed return arrow from Review to Draft](images/examples/review.png)](images/examples/review.svg)

[review.tex](../examples/custom-libraries/review.tex) requests only
`\usetikzlibrary{gezhi.review}`. The new
[tikzlibrarygezhi.review.code.tex](../examples/custom-libraries/tikzlibrarygezhi.review.code.tex)
loads the base library and adds a command without modifying the base file:

```tex
\usetikzlibrary{gezhi}
\tikzset{gz revision/.style={gz link,dashed,draw=gzAccent}}
\newcommand{\gzrevision}[2]{
  \draw[gz revision] (#1.north) -- ++(0,0.7) -| (#2.north);
}
```

`\gzrevision{review}{draft}` starts at the top of the review box, rises
7 mm and returns to the draft box. Change `0.7` to `1.2` to raise just the
loop. Both libraries must be supplied to TikZKit, even though the diagram
only names the second one:

```sh
node bin/tikz2svg.js examples/custom-libraries/review.tex \
  --library gezhi=examples/custom-libraries/tikzlibrarygezhi.code.tex \
  --library gezhi.review=examples/custom-libraries/tikzlibrarygezhi.review.code.tex \
  --strict -o review.svg
```

In the [Node.js example](#nodejs), replace the library map and render call with:

```js
const customLibraries = {
  gezhi: await read("tikzlibrarygezhi.code.tex"),
  "gezhi.review": await read("tikzlibrarygezhi.review.code.tex"),
};
const result = await tikzToSvgAsync(await read("review.tex"), { customLibraries });
```

## Loading rules

- `parseTikz`, `tikzToSvg`, `tikzToSvgAsync` and their conversion aliases
  accept `customLibraries` as an object or `Map<string, string>`. The keys are
  case-sensitive names, not filenames. Use letters, digits, dots, underscores
  and hyphens, starting with a letter or digit. Prefix your styles and macros
  too: those identifiers share the document's namespace.
- Loading follows literal `\usetikzlibrary{a,b}` or `\usetikzlibrary[a,b]`
  declarations in source order. A name is marked loaded before its body
  expands, so repeated imports and cycles do not duplicate definitions.
  A library can import other registered names or built-ins. The maximum
  dependency depth is 64. Use top-level declarations before the picture.
- TikZKit resolves only the supplied strings. It does not use the TeX search
  path, fetch a URL or execute a `.sty` file. Inline `filecontents` and
  `filecontents*` names must match `tikzlibraryNAME.code.tex` exactly. They
  cannot replace a registered or built-in library.
- Inspect `result.ast.libraries` for the loaded names and `status: "custom"`.
  With custom loading enabled, an unknown name produces `custom-library-missing`.
  Also check `custom-library-conflict`, `custom-library-invalid` and
  `custom-library-depth`. Without a custom catalog, unknown names keep the
  existing `unsupported` metadata.
- This reuses the supported TeX subset. Start with `\definecolor`, `\tikzset`,
  `\newcommand`, paths and nodes. It does not implement arbitrary TeX expansion,
  generated library names, or new low-level PGF primitives.

## When to use JavaScript

The older `extensions` option is for trusted, synchronous source rewrites.
It runs **after** color and command expansion. An extension is called on
every conversion that supplies it; check `libraries` if activation should
depend on a declaration. For example, add an application-specific drawing
command to the existing `gezhi` library:

```js
const highlight = {
  name: "highlight",
  preprocess(text, { libraries }) {
    if (!libraries.some(lib => lib.name === "gezhi")) return text;
    return text.replaceAll(String.raw`\highlightOrigin;`,
      String.raw`\fill[orange] (0,0) circle (2pt);`);
  }
};
const result = await tikzToSvgAsync(source, {
  customLibraries: { gezhi },
  extensions: [highlight]
});
```

This simple replacement is for one exact token sequence. Prefer a TeX
command for arguments or nested braces. For a new drawing primitive, see
the [architecture guide](architecture.md); keep SVG generation in the renderer.
