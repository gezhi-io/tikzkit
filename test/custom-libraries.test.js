import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { extractTikzCodeBlocks, parseTikz, tikzToSvg, tikzToSvgAsync } from "@gezhi-io/tikzkit";
import { runCli } from "../src/cli/index.js";
import { renderWorkbenchSource } from "../web/workbench.js";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const example = name => read("../examples/custom-libraries/" + name);
const source = example("flow.tex");
const gezhi = example("tikzlibrarygezhi.code.tex");
const options = { customLibraries: { gezhi } };
const raw = String.raw;

test("the Markdown quick start renders its embedded library and reacts to edits", async () => {
  const [{ code }] = extractTikzCodeBlocks(read("../docs/custom-libraries.md"));
  const result = await renderWorkbenchSource(code);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.svg.match(/tikz-node-box/g)?.length, 2);
  assert.match(result.svg, /stroke="#1A5962"/);
  const edited = tikzToSvg(code.replace("1A5962", "CC4466").replace("8mm of", "18mm of"));
  assert.deepEqual(edited.diagnostics, []);
  assert.match(edited.svg, /stroke="#CC4466"/);
  const original = tikzToSvg(code).ir.coordinates.b;
  assert.ok(Math.abs(edited.ir.coordinates.b.x - original.x - 1) < 1e-6);
});

test("a personal library expands before colors, commands and styles in every public renderer", async () => {
  const inline = tikzToSvg(source.replace(raw`\usetikzlibrary{gezhi}`, gezhi));
  const result = tikzToSvg(source, options);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.ast.libraries.map(lib => [lib.name, lib.status]),
    [["gezhi", "custom"], ["positioning", "builtin"], ["arrows.meta", "builtin"]]);
  assert.equal(result.ast.originalSource, source);
  assert.deepEqual(result.ir.items.filter(i => i.type === "nodeBox").map(i => [i.id, i.style.fill]),
    [["input", "#E3F6F1"], ["parse", "#E3F6F1"], ["output", "#FFEBDE"]]);
  assert.equal(result.svg.match(/tikz-arrow-to/g)?.length, 2);
  assert.equal(result.svg, inline.svg);
  assert.equal((await tikzToSvgAsync(source, options)).svg, result.svg);
  assert.equal((await renderWorkbenchSource(source, options)).svg, result.svg);
});

test("a named filecontents library works in a single pasted document without reading files", () => {
  const embedded = raw`\begin{filecontents*}{tikzlibrarygezhi.code.tex}
` + gezhi + raw`
\end{filecontents*}
`;
  const result = tikzToSvg(embedded + source);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.svg, tikzToSvg(source, options).svg);
  assert.equal(result.ast.libraries[0].status, "custom");
  assert.equal(result.ast.dataFiles, undefined);
});

test("nested and repeated declarations load once, in place, even with cyclic imports", () => {
  const customLibraries = new Map([
    ["theme", raw`\usetikzlibrary{theme.colors,calc}
      \tikzset{badge/.style={draw,fill=tint}}`],
    ["theme.colors", raw`\usetikzlibrary{theme}
      \definecolor{tint}{HTML}{445566}`]
  ]);
  let hooks = 0;
  const result = tikzToSvg(raw`\usetikzlibrary {theme, positioning}
    \definecolor{tint}{HTML}{ABCDEF}
    \usetikzlibrary[theme.colors,theme]
    \begin{tikzpicture}\node[badge] (n) {A};\end{tikzpicture}`,
  { customLibraries, extensions: [{ preprocess(text, { libraries }) {
    hooks++;
    assert.deepEqual(libraries.map(l => l.name), ["theme", "theme.colors", "calc", "positioning"]);
    return text;
  } }] });
  assert.equal(hooks, 1);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.ir.items.find(i => i.id === "n").style.fill, "#ABCDEF");
  assert.equal(result.ast.source.match(/badge\/\.style/g)?.length, 1);
});

test("only active declarations load libraries, and registrations stay local to a conversion", () => {
  const examples = raw`% \usetikzlibrary{gezhi}
    \verb|\usetikzlibrary{gezhi}|
    \begin{verbatim}\usetikzlibrary{gezhi}\end{verbatim}
    \newcommand{\unused}{\usetikzlibrary{gezhi}}
    \begin{filecontents}{sample.txt}
\usetikzlibrary{gezhi}
    \end{filecontents}
    \begin{tikzpicture}\node[draw] {A};\end{tikzpicture}`;
  assert.deepEqual(parseTikz(examples, options).ast.libraries, []);
  assert.doesNotMatch(parseTikz(examples, options).ast.source, /gz step/);
  assert.equal(parseTikz(source, options).ast.libraries[0].status, "custom");
  assert.equal(parseTikz(source).ast.libraries[0].status, "unsupported");
  assert.deepEqual(parseTikz(raw`\usetikzlibrary{unknown}`).diagnostics, []);
});

test("bracket imports, comments and endinput delimit the active library source", () => {
  const customLibraries = { palette: raw`\definecolor{ink}{HTML}{335577}
    \endinput
    \usetikzlibrary{nonexistent}` };
  const result = tikzToSvg(raw`\usetikzlibrary[palette,% another
    calc]
    \begin{tikzpicture}\draw[ink] (0,0) -- (1,0);\end{tikzpicture}`, { customLibraries });
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.ast.libraries.map(lib => lib.name), ["palette", "calc"]);
  assert.match(result.svg, /stroke="#335577"/);
  // Keep the existing optional-prefix spelling alongside TikZ's bracket list.
  const legacy = parseTikz(raw`\usetikzlibrary[options]{calc,positioning}`);
  assert.deepEqual(legacy.ast.libraries.map(lib => lib.name), ["calc", "positioning"]);
});

test("deep libraries and conflicting embedded files produce bounded, actionable errors", () => {
  const chain = new Map();
  for (let i = 0; i < 100; i++) chain.set("l" + i, "\\usetikzlibrary{l" + (i + 1) + "}");
  const deep = parseTikz(raw`\usetikzlibrary{l0}`, { customLibraries: chain });
  assert.deepEqual(deep.diagnostics.map(d => d.code), ["custom-library-depth"]);
  const duplicate = parseTikz(raw`\begin{filecontents}{tikzlibrarygezhi.code.tex}
    \definecolor{gzInk}{HTML}{EEEEEE}
    \end{filecontents}` + source, options);
  assert.deepEqual(duplicate.diagnostics.map(d => d.code), ["custom-library-conflict"]);
  assert.match(duplicate.diagnostics[0].message, /gezhi/);
});

test("report invalid libraries, unresolved names and collisions without loading arbitrary paths", () => {
  const cases = [
    [{ calc: gezhi }, "custom-library-conflict"],
    [{ gezhi: 42 }, "custom-library-invalid"],
    [{ gezhi: raw`\usetikzlibrary{missing}` }, "custom-library-missing"],
    [{}, "custom-library-missing"],
    [{ "../lib": gezhi }, "custom-library-invalid"]
  ];
  for (const [customLibraries, code] of cases) {
    const r = tikzToSvg(source, { customLibraries });
    assert.equal(r.ok, false);
    assert.ok(r.diagnostics.some(d => d.code === code && d.severity === "error"), code);
  }
  const inherited = Object.create({ gezhi });
  Object.defineProperty(inherited, "danger", { enumerable: true, get() { assert.fail("getter executed"); } });
  const result = parseTikz(source, { customLibraries: inherited });
  assert.notEqual(result.ast.libraries[0].status, "custom");
  assert.ok(result.diagnostics.some(d => d.code === "custom-library-missing" && d.message.includes("gezhi")));
  assert.equal(parseTikz(raw`\usetikzlibrary{constructor}`).ast.libraries[0].status, "unsupported");
});

test("the CLI only reads explicitly registered library paths and accepts repeated flags", async () => {
  const files = new Map([["a.tex", source], ["theme.code.tex", raw`\usetikzlibrary{base}`], ["base.tex", gezhi]]);
  const errors = [];
  const io = {
    filesystem: {
      async readTextFile(file) { assert.ok(files.has(file)); return files.get(file); },
      async writeTextFile(file, text) { files.set(file, text); }
    },
    stderr: { write: text => errors.push(text) }
  };
  const args = ["a.tex", "--strict", "--library", "gezhi=theme.code.tex", "--library=base=base.tex"];
  assert.equal(await runCli(args, io), 0, errors.join(""));
  assert.equal(files.get("a.svg"), tikzToSvg(source, options).svg);
  for (const bad of ["no-path", "=file", "name=", "gezhi=other.tex"]) {
    assert.equal(await runCli([...args, "--library", bad], io), 2);
  }
});
