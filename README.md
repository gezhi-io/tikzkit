# TikZKit

[![npm](https://img.shields.io/npm/v/@gezhi-io/tikzkit.svg)](https://www.npmjs.com/package/@gezhi-io/tikzkit)

Render TikZ, PGF and PGFPlots as SVG in Node.js or a browser. No TeX installation required.

[Getting started](docs/getting-started.md) · [Example gallery](docs/examples.md) · [Personal libraries](docs/custom-libraries.md) · [Documentation](docs/README.md)

> **Under active testing.** TikZKit implements a subset of TeX. Check diagnostics and compare important diagrams with native TeX.

## Examples

All previews are TikZKit output. Select a diagram to open its complete TeX source.

| Geometry | 3D plotting | Flowcharts |
| :---: | :---: | :---: |
| [<img src="https://raw.githubusercontent.com/gezhi-io/tikzkit/main/docs/images/readme/arbelos.png" width="280" alt="Arbelos construction">](test/fixtures/examples/latex-examples/arbelos.tex) | [<img src="https://raw.githubusercontent.com/gezhi-io/tikzkit/main/docs/images/readme/3d-function-4.png" width="280" alt="Three-dimensional surface">](test/fixtures/examples/latex-examples/3d-function-4.tex) | [<img src="https://raw.githubusercontent.com/gezhi-io/tikzkit/main/docs/images/readme/chains-multiple-joins-flowchart.png" width="280" alt="Flowchart with chained joins">](test/fixtures/examples/chains/multiple-joins-flowchart.tex) |
| **Unit circle** | **Damped wave** | **State machine** |
| [<img src="https://raw.githubusercontent.com/gezhi-io/tikzkit/main/docs/images/examples/unit-circle.png" width="210" alt="Sine and cosine on a unit circle">](examples/gallery/unit-circle.tex) | [<img src="https://raw.githubusercontent.com/gezhi-io/tikzkit/main/docs/images/examples/damped-wave.png" width="280" alt="Damped cosine between exponential envelopes">](examples/gallery/damped-wave.tex) | [<img src="https://raw.githubusercontent.com/gezhi-io/tikzkit/main/docs/images/examples/state-machine.png" width="280" alt="Idle, Run and Wait transitions">](examples/gallery/state-machine.tex) |
| **Rosette** | **Data bars** | **RC filter** |
| [<img src="https://raw.githubusercontent.com/gezhi-io/tikzkit/main/docs/images/examples/rosette.png" width="210" alt="Rosette of 24 Bezier curves">](examples/gallery/rosette.tex) | [<img src="https://raw.githubusercontent.com/gezhi-io/tikzkit/main/docs/images/examples/data-bars.png" width="280" alt="Four horizontal bars generated from a list">](examples/gallery/data-bars.tex) | [<img src="https://raw.githubusercontent.com/gezhi-io/tikzkit/main/docs/images/examples/rc-filter.png" width="280" alt="CircuitikZ low-pass filter">](examples/gallery/rc-filter.tex) |

[Try six short examples](docs/examples.md#starter-gallery) · [Polar plots](docs/examples.md#polar-functions) · [Timelines](docs/examples.md#chronology) · [Compare eight diagrams with TeX](https://raw.githubusercontent.com/gezhi-io/tikzkit/main/docs/images/examples/starter-comparison.png)

## Install

```bash
npm install @gezhi-io/tikzkit@1
```

Use Node.js 20+ or a modern browser with a bundler.

## Quick Start

Run `node render.mjs` with this file to draw the rosette above:

```js
import { writeFile } from "node:fs/promises";
import { tikzToSvgAsync } from "@gezhi-io/tikzkit";

const source = String.raw`\begin{tikzpicture}
  \foreach \angle in {0,15,...,345}{
    \draw[teal,thick] (0,0) .. controls (\angle-35:3) and (\angle+35:3) .. (0,0);
    \fill[orange] (\angle:2.05) circle (1.4pt);
  }
  \fill[orange] (0,0) circle (4pt);
\end{tikzpicture}`;

const { ok, svg, diagnostics } = await tikzToSvgAsync(source);
if (diagnostics.length) console.warn(diagnostics);
if (!ok) throw new Error("Rendering failed");
await writeFile("rosette.svg", svg);
```

Change `{0,15,...,345}` to `{0,30,...,330}` for 12 petals instead of 24.
Use `tikzToSvg(source)` for synchronous rendering. SVGs are transparent by
default and [embed their fonts](docs/fonts.md).

## Browser and Markdown

In a bundled browser app, render a trusted source string into an existing `#preview` element:

```js
import { tikzToSvgAsync } from "@gezhi-io/tikzkit";

const result = await tikzToSvgAsync(source);
if (result.ok) document.querySelector("#preview").innerHTML = result.svg;
else console.error(result.diagnostics);
```

See the [browser demo](examples/npm-browser-demo) or [render fenced TikZ blocks in Markdown](docs/getting-started.md#5-render-tikz-blocks-in-markdown).

## CLI

With the package installed and [damped-wave.tex](examples/gallery/damped-wave.tex) in the current directory:

```bash
npx tikz2svg damped-wave.tex --strict -o wave.svg
```

## Personal Libraries

Share styles and commands with `\usetikzlibrary{gezhi}`.
[Build a library, branch a flow and add a review loop](docs/custom-libraries.md).
Available since `1.1.0` through `customLibraries`, embedded TeX files and the
CLI's `--library` option.

[![A review process with a dashed return arrow](https://raw.githubusercontent.com/gezhi-io/tikzkit/main/docs/images/examples/review.png)](examples/custom-libraries/review.tex)

## Visual Comparison

Left to right: `tikztosvg`, TikZKit and the pixel difference.
[Check supported features and known gaps](docs/extension-registry.md).

![Stacked areas compared with the TeX reference](https://raw.githubusercontent.com/gezhi-io/tikzkit/main/docs/images/readme/stacked-area-comparison.png)

## Develop

```bash
npm install
npm test
npm run docs:links
npm run web
```

Open <http://127.0.0.1:5173/> or use `PORT=5174 npm run web`.
[Architecture](docs/architecture.md) · [Visual QA](docs/case-driven-acceptance.md) · [1.0 release notes](docs/releases/1.0.0.md)

## Credits

TikZKit has been built and continuously improved through the tireless efforts
of Codex, with source-level study and visual validation against local TeX.
