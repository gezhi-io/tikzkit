# TikZKit Documentation

Start with a [first render](getting-started.md) or pick a
[working diagram](examples.md#starter-gallery) and change a parameter.
The six standalone examples work with npm `1.0.0` or newer. The two personal
library examples require `1.1.0` or newer.

| I want to... | Start here |
| --- | --- |
| Generate a pattern or a chart from a list | [Rosette and data bars](examples.md#loops-and-data) |
| Plot a function or label a geometric construction | [Damped wave and unit circle](examples.md#coordinates-and-functions) |
| Draw a system with connected components | [State machine and RC filter](examples.md#networks-and-circuits) |
| Use one visual style across diagrams | [Fan-out and review loop](custom-libraries.md#two-more-diagrams) |
| Render TikZ inside an article | [Markdown integration](getting-started.md#5-render-tikz-blocks-in-markdown) |
| Check how close the result is to TeX | [Eight browser comparisons](images/examples/starter-comparison.png) |

## Use TikZKit

- [1.1.0 release notes](releases/1.1.0.md): personal libraries and rendering fixes.
- [Getting started](getting-started.md): Node.js, browser, Markdown, and CLI
  examples.
- [Personal TikZ libraries](custom-libraries.md): share the same TeX file
  across the browser, Node.js, the CLI and native TeX.
- [Public examples](examples.md): committed TikZ source, TikZKit output, and
  selected visual comparisons that are safe to link from GitHub or npm.
- [Usage reference](usage.md): supported syntax and package-specific examples.
- [Architecture](architecture.md): parser, evaluator, scene graph, and SVG
  renderer boundaries.
- [Fonts](fonts.md): portable SVGs, shared font assets, MacTeX provenance,
  and remaining font/layout limitations.

## Compatibility

- [Extension registry](extension-registry.md): package and library status,
  reviewed local TeX sources, and known boundaries.
- [Machine-readable registry](extension-registry.csv): the same registry in CSV
  form.
- [Case-driven acceptance](case-driven-acceptance.md): the required visual QA
  workflow.
- [Generated artifacts](generated-artifacts.md): where local SVG, PNG, diff,
  and comparison files are created.

## QA Records

The [`qa/`](qa/) directory contains dated implementation and visual-review
records. These records may mention local generated paths as code, but public
links point only to files committed to the repository.

The [polar ticks and chronology report](qa/2026-10-25-polar-timeline.md)
shows how to check placement and paint separately from whole-image pixel
differences. Passing tests does not imply complete TeX compatibility.

The [historical milestone ledger](qa/milestone-1-status.md) documents the
original 30-case snapshot. The active milestone manifest now contains more
cases and remains the machine-readable source of truth.

## Link Integrity

Run this before committing documentation changes:

```bash
npm run docs:links
```

The check rejects local links that resolve only to ignored or missing files.
It also validates absolute `github.com/gezhi-io/tikzkit` and
`raw.githubusercontent.com/gezhi-io/tikzkit` URLs against tracked repository
files. Public examples belong in `docs/images/`; paths under
`test/fixtures/examples/output/` exist only after a local gallery build.
