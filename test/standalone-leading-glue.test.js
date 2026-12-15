import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";

const picture = String.raw`\begin{tikzpicture}\coordinate (A) at (0,0);\draw (A) -- (1,1);\end{tikzpicture}`;
const document = (prefix, flags = "", figure = picture) =>
  `\\documentclass${flags}{standalone}\n\\usepackage{tikz}\n\\begin{document}\n${prefix}${figure}\n\\end{document}`;
const view = svg => svg.match(/viewBox="([^"]+)"/)[1].split(" ").map(Number);
const bpWidth = svg => Number(svg.match(/width="([\d.]+)pt"/)[1]);
const near = (a, b, eps = .001) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const oneSpaceBp = 218453 / 65536 * 72 / 72.27; // MacTeX cmr10 fontdimen2

test("standalone document glue widens the convolution page, not the picture", () => {
  const src = readFileSync(new URL("./fixtures/examples/latex-examples/convolution-linear.tex", import.meta.url), "utf8");
  const full = tikzToSvg(src), fragment = tikzToSvg(src.split("\\begin{document}")[1].split("\\end{document}")[0]);
  assert.deepEqual(full.diagnostics, []);
  assert.deepEqual(fragment.diagnostics, []);
  near(bpWidth(full.svg), 698.859);
  near(bpWidth(fragment.svg), 652.367);
  near(bpWidth(full.svg) - bpWidth(fragment.svg), 14 * oneSpaceBp);
  const noGlue = tikzToSvg(src.replace(/^\\newcommand[^\n]+$/gm, "$&%"));
  near(bpWidth(noGlue.svg), bpWidth(fragment.svg));
  assert.deepEqual(full.ir.items, noGlue.ir.items); // identical amssymb preamble
  assert.deepEqual(full.ir.coordinates, fragment.ir.coordinates);
});

test("definition separators are TeX space tokens, not the number of source lines", () => {
  const d = String.raw`\newcommand*{\foo}[1]{#1}`;
  const baseline = bpWidth(tikzToSvg(document("")).svg);
  for (const [prefix, spaces] of [
    ["  \n\n% nothing\n", 0], [d, 0], [d + "   ", 1], [d + "\r\n  \r\n ", 1],
    [d + "% discard endline\n   ", 0], [d + " % retain a space\n   ", 1],
    [d + "\n" + String.raw`\renewcommand*{\foo}[1]{\%{#1}}` + "\n", 2],
    [String.raw`\def\pair#1#2{{#2}{#1}}` + "\n", 1],
    [String.raw`\providecommand{\aaa}[1][{]}]{#1}` + "\n", 1],
    [String.raw`\tikzset{a/.style={draw=red}}` + "\n", 1],
    [d + String.raw`\relax `, 0], [d + " " + String.raw`\relax `, 1],
    [String.raw`\ \ `, 2]
  ]) near(bpWidth(tikzToSvg(document(prefix)).svg) - baseline, spaces * oneSpaceBp);
});

test("a PGF arrow declaration contributes document glue outside the bond graph", () => {
  const src = readFileSync(new URL("./fixtures/examples/arrows/declared-combine-bondgraph.tex", import.meta.url), "utf8");
  const full = tikzToSvg(src);
  const tight = tikzToSvg(src.replace("{|}{|}", "{|}{|}%"));
  const pictureOnly = tikzToSvg(src.replace("[border", "[crop,tikz,multi=false,border"));
  assert.deepEqual(full.diagnostics, []);
  near(bpWidth(full.svg), 218.265);
  near(bpWidth(full.svg) - bpWidth(tight.svg), oneSpaceBp);
  near(bpWidth(pictureOnly.svg), bpWidth(tight.svg));
  assert.deepEqual(full.ir.items, tight.ir.items);
});

test("legacy arrow helpers retain their own space tokens only in the document body", () => {
  const baseline = bpWidth(tikzToSvg(document("")).svg);
  // Measured with the standalone.cls box hook: alias and triple also
  // expand a literal space inside pgfcorearrows, independent of the newline.
  for (const [declaration, internal] of [
    [String.raw`\pgfarrowsdeclare{a}{a}{}{\pgfpathmoveto{\pgfpoint{0pt}{0pt}}\pgfusepathqstroke}`, 0],
    [String.raw`\pgfarrowsdeclarealias{a}{a}{to}{to}`, 1],
    [String.raw`\pgfarrowsdeclarereversed{a}{a}{to}{to}`, 0],
    [String.raw`\pgfarrowsdeclaredouble[1pt]{a}{a}{to}{to}`, 0],
    [String.raw`\pgfarrowsdeclaretriple[2pt]{a}{a}{to}{to}`, 1],
    [String.raw`\pgfarrowsdeclarecombine*[.5pt]{a}{a}{to}{to}{|}{|}`, 0]
  ]) {
    near(bpWidth(tikzToSvg(document(declaration + "\n")).svg) - baseline, (internal + 1) * oneSpaceBp);
    near(bpWidth(tikzToSvg(document(declaration + "%\n")).svg) - baseline, internal * oneSpaceBp);
    const preamble = document("").replace("\\begin{document}", declaration + "\n\\begin{document}");
    near(bpWidth(tikzToSvg(preamble).svg), baseline);
  }
});

test("class fontdimen2 sets the physical space and unknown document fonts are not guessed", () => {
  const prefix = "\\newcommand{\\aaa}{7}\n";
  for (const [size, sp] of [[10, 218453], [11, 239206], [12, 256680]]) {
    const flags = `[${size}pt]`;
    const r = tikzToSvg(document(prefix, flags));
    near(r.ir.standaloneLeadingGlueCm, sp / 65536 * 2.54 / 72.27, 1e-10);
  }
  for (const extra of ["\\usepackage{times}", "\\usepackage[T2A]{fontenc}", "\\AtBeginDocument{\\sffamily}"]) {
    assert.equal(tikzToSvg(document(prefix).replace("\\begin{document}", extra + "\n\\begin{document}")).ir.standaloneLeadingGlueCm, undefined);
  }
});

test("a T1 flowchart keeps the three style terminators outside its diagram", () => {
  const src = readFileSync(new URL("./fixtures/examples/latex-examples/flowchart.tex", import.meta.url), "utf8");
  const control = src.replace(/(\\begin\{document\})([\s\S]*?)(\\begin\{tikzpicture\})/,
    (_, start, styles, fig) => start + styles.replace(/\]$/gm, "]%") + fig);
  const full = tikzToSvg(src), tight = tikzToSvg(control);
  assert.deepEqual(full.diagnostics, []);
  assert.deepEqual(tight.diagnostics, []);
  // MediaBox widths of the two independently compiled, unregistered pages.
  near(bpWidth(full.svg), 462.113, .1);
  near(bpWidth(tight.svg), 452.152, .1);
  near(bpWidth(full.svg) - bpWidth(tight.svg), 655200 / 65536 * 72 / 72.27, .00001);
  assert.deepEqual(full.ir.items, tight.ir.items);
  assert.deepEqual(full.ir.coordinates, tight.ir.coordinates);
});

test("a legacy style's final bracket owns the space, not the closing braces inside it", () => {
  const decl = String.raw`\tikzstyle{line}[red] = [draw=#1, label={]}]`;
  for (const [ending, spaces] of [["\n", 1], ["% no space\n", 0], [" % one space\n", 1]]) {
    const src = document(decl + ending);
    assert.equal(Math.round((tikzToSvg(src).ir.standaloneLeadingGlueCm || 0) * 65536 * 72.27 / 2.54), spaces * 218453);
  }
  const preambleOnly = document("").replace("\\begin{document}", decl + "\n\\begin{document}");
  assert.equal(tikzToSvg(preambleOnly).ir.standaloneLeadingGlueCm, undefined);
});

test("fontenc uses the last selected encoding and the class's optical face", () => {
  for (const [size, ot1, t1] of [[10, 218453, 218400], [11, 239206, 237931], [12, 256680, 256620]]) {
    for (const [options, expected] of [["T1", t1], ["OT1,T1", t1], ["T1,OT1", ot1]]) {
      const source = document("\\def\\aaa{1}\n", `[${size}pt]`)
        .replace("\\usepackage{tikz}", `\\usepackage[${options}]{fontenc}\n\\usepackage{tikz}`);
      const sp = Math.round(tikzToSvg(source).ir.standaloneLeadingGlueCm * 65536 * 72.27 / 2.54);
      assert.equal(sp, expected, `${size}pt / ${options}`);
    }
  }
});

test("color and plot declarations preserve their native per-document glue deltas", () => {
  for (const [name, spaces] of [["2d-epochs-overfitting", 2], ["2d-light-bulb", 2], ["cylinder", 1]]) {
    const src = readFileSync(new URL(`./fixtures/examples/latex-examples/${name}.tex`, import.meta.url), "utf8");
    const noGlue = src.replace(/(\\begin\{document\})([\s\S]+?)(\\begin\{tikzpicture\})/,
      (_, start, prefix, end) => start + prefix.replace(/^(?:\\definecolor\{[^\n]+|\})$/gm, "$&%") + end);
    near(bpWidth(tikzToSvg(src).svg) - bpWidth(tikzToSvg(noGlue).svg), spaces * oneSpaceBp);
  }
});

test("external glue is not a border or scaled ink; picture and varwidth modes stay tight", () => {
  const prefix = "\\newcommand{\\aaa}{7}\n";
  const tight = tikzToSvg(document(""), { unit: 53, margin: 0 });
  const inset = tikzToSvg(document(prefix, "[border=2pt]"), { unit: 53, margin: 0 });
  near(bpWidth(inset.svg) - bpWidth(tight.svg), oneSpaceBp);
  const [x, y, w, h] = view(tight.svg), [ix, iy, iw, ih] = view(inset.svg);
  near(ix + iw, x + w); near(iy, y); near(ih, h);
  assert.deepEqual(inset.ir.coordinates, tight.ir.coordinates);
  for (const flags of ["[tikz]", "[crop,tikz,multi=false]", "[varwidth=true]", "[multi=tikzpicture]"]) {
    near(bpWidth(tikzToSvg(document(prefix, flags)).svg), bpWidth(tikzToSvg(document("", flags)).svg));
  }
});

test("pdfLaTeX's outer box agrees with the calculated prefix in scaled points", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1 for the native probe"
}, () => {
  const box = String.raw`\begin{tikzpicture}\path[use as bounding box] (0pt,0pt) rectangle (20pt,7pt);\end{tikzpicture}`;
  const probe = String.raw`\makeatletter
\let\originalhandle\sa@handlebox
\def\sa@handlebox{\typeout{STANDALONE-WIDTH: \number\wd\sa@box}\originalhandle}
\makeatother`;
  const dir = mkdtempSync(join(tmpdir(), "standalone-glue-"));
  try {
    for (const [size, encoding] of [10, 11, 12].flatMap(s => [[s, "OT1"], [s, "T1"]])) {
      const src = document("\\newcommand{\\aaa}{7}%\n  \\tikzstyle{b} = [draw] \n\\ ", `[${size}pt]`, box)
        .replace("\\usepackage{tikz}", `\\usepackage[${encoding}]{fontenc}\n\\usepackage{tikz}`);
      const jsSp = Math.round(tikzToSvg(src).ir.standaloneLeadingGlueCm * 65536 * 72.27 / 2.54);
      writeFileSync(join(dir, "probe.tex"), src.replace("\\begin{document}", () => probe + "\n\\begin{document}"));
      const log = execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex",
        ["-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", "probe.tex"], { cwd: dir, encoding: "utf8" });
      assert.equal(jsSp, Number(log.match(/^STANDALONE-WIDTH: (\d+)$/m)?.[1]) - 20 * 65536);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
