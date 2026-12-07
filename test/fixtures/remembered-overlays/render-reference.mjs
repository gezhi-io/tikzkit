// Reproduce the two remembered-overlay panels without borrowing a native PDF
// or its aux file. The stock tikztosvg entry point expects a single picture.
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTikztosvgCompatibilityEnv } from "../../../scripts/render-example-fixtures.js";

if (!process.argv[2]) throw new Error("Usage: node render-reference.mjs <output-directory>");
const out = path.resolve(process.argv[2]);
const gallery = fileURLToPath(new URL("../examples/", import.meta.url));
await mkdir(out, { recursive: true });
const bin = await mkdtemp(path.join(out, "two-pass-"));
const texBin = execFileSync("kpsewhich", ["-var-value=SELFAUTOLOC"], { encoding: "utf8" }).trim();
const env = await createTikztosvgCompatibilityEnv(out, process.env, gallery);
env.TIKZKIT_REAL_PDFLATEX = path.join(texBin, "pdflatex");
env.PATH = bin + path.delimiter + env.PATH;
await writeFile(path.join(bin, "pdflatex"), '#!/bin/sh\nset -e\n"$TIKZKIT_REAL_PDFLATEX" -no-shell-escape "$@"\nexec "$TIKZKIT_REAL_PDFLATEX" -no-shell-escape "$@"\n', { mode: 0o755 });

for (const [name, table] of [["cache-4-way-associative", true], ["jordan-normal-form-block", false]]) {
  const source = await readFile(path.join(gallery, "latex-examples", name + ".tex"), "utf8");
  const [, libraries, definitions, body] = source.match(
    /\\usetikzlibrary\{([^{}]+)\}([\s\S]*?)\\begin\{document\}\s*\\begin\{preview\}([\s\S]*?)\\end\{preview\}/
  ) || [];
  if (!body) throw new Error("Fixture no longer matches the single-preview wrapper: " + name);
  const content = table ? "\\vbox{\\hsize=\\textwidth\\noindent\n" + body.trim() + "\n\\par}" : body.trim();
  // Use the source's 2mm preview border outside the content. Inside the TeX
  // hbox, restore normal TikZ node padding so nested marks retain their sizes.
  const input = path.join(out, name + ".tex"), svg = path.join(out, name + ".svg");
  await writeFile(input, definitions + "\n\\begin{tikzpicture}\\node[inner sep=2mm,outer sep=0pt] {\\hbox{\\tikzset{inner sep=.3333em,outer sep=.5\\pgflinewidth}" + content + "}};\\end{tikzpicture}\n");
  const args = ["--pdflatex", ...(table ? ["-p", "array"] : []),
    ...libraries.split(",").flatMap(library => ["-l", library.trim()]), "-o", svg, input];
  const log = execFileSync("tikztosvg", args, { env });
  await writeFile(path.join(out, name + ".log"), log);
  execFileSync("rsvg-convert", ["--background-color", "white", "-o", path.join(out, name + ".png"), svg]);
}
