# Getting Started with TikZKit

This tutorial covers the npm package, Node.js, browser rendering, Markdown
integration, the CLI, and the diagnostics you should check before accepting an
SVG.

TikZKit is experimental. Supported TikZ is interpreted directly in JavaScript;
MacTeX and `tikztosvg` are development references, not runtime dependencies.

## 1. Install

Create a project with Node.js 20 or newer:

```bash
mkdir tikzkit-demo
cd tikzkit-demo
npm init -y
npm install @gezhi-io/tikzkit@1
```

The `.mjs` extension lets Node.js use ES modules without changing `package.json`.

## 2. Render SVG in Node.js

Create `render.mjs`. This example draws four bars from a single list.
Each item contains a stage name, a value, a row number and a color.

```js
import { writeFile } from "node:fs/promises";
import { tikzToSvgAsync } from "@gezhi-io/tikzkit";

const source = String.raw`\begin{tikzpicture}
  \foreach \stage/\amount/\row/\hue in {
    Build/32/3/teal,Test/48/2/blue,Review/18/1/orange,Ship/8/0/violet}{
    \node[left] at (0,\row) {\stage};
    \fill[\hue!10] (0,\row-0.28) rectangle (5,\row+0.28);
    \fill[\hue!80!black] (0,\row-0.28) rectangle (\amount/10,\row+0.28);
    \node[right] at (5,\row) {\amount};
  }
\end{tikzpicture}`;

const result = await tikzToSvgAsync(source);

if (result.diagnostics.length > 0) {
  console.warn(result.diagnostics);
}

if (!result.ok) throw new Error("Rendering failed");
await writeFile("diagram.svg", result.svg);
await writeFile("diagram.tex", source);
```

Run it:

```bash
node render.mjs
```

[![Four data bars rendered in Chrome](images/examples/data-bars.png)](images/examples/data-bars.svg)

Open `diagram.svg` and change `Review/18/1/orange` to `Review/40/1/teal`
in the script. Run it again to see the bar grow. The script also writes
`diagram.tex` for the CLI step below. The [standalone source](../examples/gallery/data-bars.tex)
includes a LaTeX document wrapper for native TeX.

Check diagnostics even when an SVG is produced. A command or option may be
only partially handled. Use `{ background: "white" }` as the second argument
to `tikzToSvgAsync` for an opaque background.

## 3. Render in a Browser

The easiest browser setup uses Vite:

```bash
npm create vite@latest browser-demo -- --template vanilla
cd browser-demo
npm install
npm install @gezhi-io/tikzkit@1
```

Replace `src/main.js` with:

```js
import { tikzToSvgAsync } from "@gezhi-io/tikzkit";

document.querySelector("#app").innerHTML = `
  <textarea id="source" rows="12" cols="60"></textarea>
  <button id="render">Render</button>
  <pre id="diagnostics"></pre>
  <div id="preview"></div>
`;

const source = document.querySelector("#source");
const preview = document.querySelector("#preview");
const diagnostics = document.querySelector("#diagnostics");

source.value = String.raw`\begin{tikzpicture}
  \draw[->] (-1,0) -- (3,0) node[right] {$x$};
  \draw[->] (0,-1) -- (0,2) node[above] {$y$};
  \draw[blue, thick] plot coordinates {(-1,1) (0,0) (1,1) (2,0)};
\end{tikzpicture}`;

async function render() {
  const result = await tikzToSvgAsync(source.value);
  preview.innerHTML = result.ok ? result.svg : "";
  diagnostics.textContent = JSON.stringify(result.diagnostics, null, 2);
}

document.querySelector("#render").addEventListener("click", render);
render();
```

Then run `npm run dev` and open the URL printed by Vite. The repository also
contains a [ready-to-run browser demo](../examples/npm-browser-demo).
For this local demo, use your own trusted input.

For reusable commands, colors and styles, see
[Personal TikZ libraries](custom-libraries.md) (TikZKit `1.1.0` or newer).

## 4. Render a PGFPlots Chart

Try the [damped wave](../examples/gallery/damped-wave.tex) in the browser
editor above. Edit the frequency in `cos(deg(3*x))`, keeping the dashed
envelopes unchanged.

[![Damped wave with two exponential envelopes](images/examples/damped-wave.png)](images/examples/damped-wave.svg)

For a chart from discrete samples, this stacked-area example uses
`stack plots=y`, `area style` and `\closedcycle`:

```tex
\begin{tikzpicture}
  \begin{axis}[
    stack plots=y,
    area style,
    width=10cm,
    height=6cm,
    xmin=0,
    xmax=5,
    ymin=0,
    ymax=12,
    enlargelimits=false,
    grid=major,
    legend style={at={(0.5,-0.2)},anchor=north,legend columns=-1}
  ]
    \addplot coordinates {(0,2) (1,3) (2,2) (3,4) (4,3) (5,2)} \closedcycle;
    \addplot coordinates {(0,1) (1,2) (2,3) (3,2) (4,2) (5,1)} \closedcycle;
    \addplot coordinates {(0,1) (1,1) (2,2) (3,1) (4,3) (5,2)} \closedcycle;
    \legend{compute,I/O,validation}
  \end{axis}
\end{tikzpicture}
```

Current boundary: this supports equal-grid 2D y-stacked coordinate or table
plots with sharp, smooth, or constant handlers. Function stacking,
x-stacked closed areas, mismatched grids, logarithmic axes, and 3D area
stacking remain outside this slice.

## 5. Render TikZ Blocks in Markdown

Start with Markdown like this. The `tikz` fence is the part TikZKit renders.

~~~~markdown
The input passes through a filter.

```tikz
\begin{tikzpicture}
  \node[draw,rounded corners,fill=teal!10] (f) at (0,0) {Filter};
  \draw[->] (-2,0) -- (f);
  \draw[->] (f) -- (2,0);
\end{tikzpicture}
```
~~~~

Split the document, pass ordinary Markdown to your Markdown renderer and
replace the TikZ blocks with the returned SVGs:

```js
import { splitTikzCodeBlocks, tikzToSvgAsync } from "@gezhi-io/tikzkit";

export async function renderTikzBlocks(markdown) {
  const rendered = [];

  for (const part of splitTikzCodeBlocks(markdown)) {
    if (part.type === "tikz") {
      const result = await tikzToSvgAsync(part.content);
      if (!result.ok) throw new Error(result.diagnostics.map(d => d.message).join("\n"));
      rendered.push({ type: "svg", content: result.svg, diagnostics: result.diagnostics });
    } else {
      rendered.push(part);
    }
  }

  return rendered;
}
```

## 6. Use the CLI

From `tikzkit-demo`, render the `diagram.tex` created in step 2:

```bash
npx tikz2svg diagram.tex -o cli.svg --strict
```

To try a different picture, use any `.tex` source from the
[starter gallery](examples.md#starter-gallery) instead. For PGFPlots, keep
tables such as `students.csv` beside the input file or in a subdirectory.
The CLI resolves paths relative to the input file and does not read tables
outside that directory. Supported extensions: `.csv`, `.tsv`, `.dat`,
`.data`, `.table` and `.txt`.

Useful options:

```text
--strict
--math-renderer svg-text
--unit <pixels-per-centimetre>
--margin <pixels>
```

`--strict` exits unsuccessfully when diagnostics contain unsupported input.

## 7. Check Compatibility

Before relying on a command, package, or library:

1. Check the [extension registry](extension-registry.md).
2. Inspect `result.diagnostics` after every render.
3. Compare important output with native TeX when exact geometry or typography
   matters.
4. Keep the source fixture small enough to isolate unsupported behavior.

Project contributors can reproduce the full TikZKit, `tikztosvg`, and MacTeX
comparison workflow described in [case-driven acceptance](case-driven-acceptance.md).
