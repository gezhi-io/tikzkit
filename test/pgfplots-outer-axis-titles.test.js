import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";

const fixture = readFileSync(new URL("./fixtures/examples/pgfplots/outer-axis-titles-top-right.tex", import.meta.url), "utf8");
const legacyFixture = readFileSync(new URL("./fixtures/examples/pgfplots/legacy-outer-axis-titles.tex", import.meta.url), "utf8");
const sides = "axis x line*=top,axis y line*=right";
const unstarred = "axis x line=top,axis y line=right";
const compatKey = /\\pgfplotsset\{compat=([^}]+)\}/;
const top = [37.041, 86.844, 0], right = [122.232, 23.973, 90];
const bottom = [37.041, -23.676, 0], left = [-15.399, 23.973, 90];
const fixedTop = [37.041, 88.535, 0], fixedRight = [136.417, 23.974, 90];
const cases = [
  { name: "1.7 unstarred upper axes use the fixed title offsets", legacy: true, titles: [fixedTop, fixedRight] },
  { name: "1.3 unstarred upper axes use the same fixed offsets", legacy: true, compat: "1.3", titles: [fixedTop, fixedRight] },
  { name: "1.7 starred axes keep the near-tick title styles", legacy: true, sides, titles: [top, right] },
  { name: "1.8 unstarred axes switch to the near-tick title styles", compat: "1.8", sides: unstarred,
    titles: [[37.041, 88.978, 0], [124.366, 23.973, 90]] },
  { name: "legacy unstarred setters replace earlier shared and axis-specific shifts", legacy: true,
    sides: "label style={xshift=12pt},xlabel style={yshift=9pt}," + unstarred, titles: [fixedTop, fixedRight] },
  { name: "interleaved aliases append each shift after the legacy reset", legacy: true,
    extra: "xlabel style={xshift=2pt},label style={xshift=3pt},x label style={xshift=4pt},xlabel style={xshift=1pt}",
    titles: [[47.041,88.535,0],[136.417,26.974,90]] },
  { name: "actual Hours/Mass fixture", titles: [top, right] },
  { name: "opposite ticklabelpos on both one-sided axes", extra: "ticklabelpos=lower", titles: [top, right] },
  { name: "reversed x data", extra: "x dir=reverse", reverseX: true, titles: [top, right] },
  { name: "reversed y data", extra: "y dir=reverse", reverseY: true, titles: [top, right] },
  { name: "starred bottom and left", sides: "axis x line*=bottom,axis y line*=left", titles: [bottom, left] },
  { name: "starred top and left", sides: "axis x line*=top,axis y line*=left", titles: [top, left] },
  { name: "starred bottom and right", sides: "axis x line*=bottom,axis y line*=right", titles: [bottom, right] },
  { name: "unstarred top and right", sides: "axis x line=top,axis y line=right",
    titles: [[37.041, 88.978, 0], [124.366, 23.973, 90]] },
  { name: "shifted 140pt by 90pt frame", extra: "at={(1cm,-0.5cm)}", resized: true,
    titles: [[57.039, 106.840, 0], [162.228, 33.971, 90]] },
  { name: "explicit description coordinates, anchors and rotations", explicit: true,
    titles: [[28.060, 54.267, 30], [67.928, -8.837, 70]] }
];

function source(c) {
  const original = c.legacy ? legacyFixture : fixture, originalSides = c.legacy ? unstarred : sides;
  let s = original.replace(originalSides, [c.sides ?? originalSides, c.extra].filter(Boolean).join(","));
  if (c.compat) s = s.replace(compatKey, String.raw`\pgfplotsset{compat=${c.compat}}`);
  if (c.resized) s = s.replace("width=100pt,height=70pt", "width=140pt,height=90pt");
  if (c.explicit) s = s.replace("color=red", "color=red,at={(axis description cs:0.25,0.75)},anchor=base west,rotate=30")
    .replace("color=blue", "color=blue,at={(axis description cs:0.8,0.2)},anchor=south east,rotate=-20");
  return s;
}

// The first glyph origin (TeX pt, +y up) is relative to the southwest of
// the plot clip. Distinct origins along the word check rotation and advances,
// not just the computed position of a title node.
const advances = { Hours: [0, 7.5, 12.5, 18.060, 21.980], Mass: [0, 9.170, 14.170, 18.110] };
function checkTitles(c, ink) {
  const errors = [];
  for (const [i, word] of ["Hours", "Mass"].entries()) {
    const [x, y, degrees] = c.titles[i], angle = degrees * Math.PI / 180;
    assert.deepEqual(ink[word].map(g => g[0]), [...word], `${c.name}: visible ${word} glyphs`);
    for (const [j, [letter, gx, gy]] of ink[word].entries()) {
      const d = advances[word][j], ex = x + d * Math.cos(angle), ey = y + d * Math.sin(angle);
      if (!(Math.hypot(gx - ex, gy - ey) < 0.045)) {
        errors.push(`${word}[${j}] ${letter} at (${gx.toFixed(3)}, ${gy.toFixed(3)})pt; native (${ex.toFixed(3)}, ${ey.toFixed(3)})pt`);
        break;
      }
    }
  }
  assert.ok(!errors.length, `${c.name}: ${errors.join("; ")}`);
}

const attrs = tag => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
const nums = s => s.trim().split(/[\s,]+/).map(Number);

function transformPoint(x, y, transforms) {
  for (const [, op, raw] of transforms.toReversed()) {
    const [a, b, c, d, e, f] = nums(raw);
    if (op === "translate") { x += a; y += b ?? 0; }
    else if (op === "scale") { x *= a; y *= b ?? a; }
    else if (op === "matrix") [x, y] = [a*x + c*y + e, b*x + d*y + f];
    else if (op === "rotate") {
      const co = Math.cos(a * Math.PI / 180), si = Math.sin(a * Math.PI / 180);
      const cx = b ?? 0, cy = c ?? 0;
      [x, y] = [cx + (x-cx)*co - (y-cy)*si, cy + (x-cx)*si + (y-cy)*co];
    } else assert.fail("unexpected SVG title transform: " + op);
  }
  return [x, y];
}

function svgInk(svg) {
  const rects = [...svg.matchAll(/<clipPath\b[^>]*>\s*(<rect\b[^>]*>)/g)];
  assert.equal(rects.length, 1, "one 2D plot clip");
  const rect = attrs(rects[0][1]), west = Number(rect.x), south = Number(rect.y) + Number(rect.height);
  const scale = 72.27 / 2.54 / 100, ink = { Hours: [], Mass: [] };
  const stack = [{ transforms: [] }];
  const body = svg.replace(/<defs\b[\s\S]*?<\/defs>/g, "");
  for (const [, kind, raw, content] of body.matchAll(/<(\/?g|text)\b([^>]*)>([^<]*)/g)) {
    if (kind === "/g") { stack.pop(); continue; }
    const a = attrs(raw), parent = stack.at(-1);
    const state = { ...parent, ...a, transforms: parent.transforms.concat(
      [...(a.transform ?? "").matchAll(/(\w+)\(([^)]*)\)/g)]) };
    if (kind === "g") { if (!raw.endsWith("/")) stack.push(state); continue; }
    const title = { red: "Hours", blue: "Mass" }[state.fill];
    if (!title) continue;
    assert.equal(state["text-anchor"] ?? "start", "start");
    assert.ok(["auto", "alphabetic"].includes(state["dominant-baseline"] ?? "auto"));
    const [x, y] = transformPoint(Number(a.x ?? 0), Number(a.y ?? 0), state.transforms);
    ink[title].push([content, (x - west) * scale, (south - y) * scale]);
  }
  return ink;
}

for (const c of cases) {
  test(`outer-axis title glyphs: ${c.name}`, () => {
    const result = tikzToSvg(source(c), { margin: 0, mathRenderer: "svg-text" });
    assert.deepEqual(result.diagnostics, []);
    // Confirm a reversal really changed the plotted data before checking that
    // it did not reverse either frame-relative title.
    const plot = result.ir.items.find(i => i.subtype === "axis-plot");
    const [start, next] = plot.commands;
    assert.equal(next.x < start.x, Boolean(c.reverseX));
    assert.equal(next.y < start.y, Boolean(c.reverseY));
    if (c.resized) assert.deepEqual([plot.clipRect.minX, plot.clipRect.minY], [1, -0.5], "shifted frame in cm");
    checkTitles(c, svgInk(result.svg));
  });
}

const pdfProbe = String.raw`
import json, sys, fitz
factor = 72.27 / 72
def inspect(page):
    # Older compat levels also clip the tick marks. Register to the green
    # data stroke's enclosing clip, not the largest clip on the page.
    draws = page.get_drawings(extended=True)
    i = next(i for i, d in enumerate(draws) if d.get("color") == (0, .5, 0))
    frame = next(d["scissor"] for d in reversed(draws[:i])
                 if d["type"] == "clip" and d["level"] == draws[i]["level"] - 1)
    ink = {"Hours": [], "Mass": []}
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            for span in line["spans"]:
                word = {0xff0000: "Hours", 0x0000ff: "Mass"}.get(span["color"])
                if word:
                    for char in span["chars"]:
                        x, y = char["origin"]
                        ink[word].append([char["c"], (x-frame.x0)*factor, (frame.y1-y)*factor])
    return ink
with fitz.open(sys.argv[1]) as doc:
    print(json.dumps([inspect(page) for page in doc]))
`;

test("MacTeX replays the actual source and title variants against the painted plot frame", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1; requires pdflatex and Python with PyMuPDF"
}, () => {
  const dir = mkdtempSync(join(tmpdir(), "tikzkit-axis-titles-"));
  try {
    const pages = cases.map(c => {
      const tex = source(c);
      const [, preamble, body] = tex.match(/^([\s\S]*?)\\begin\{document\}([\s\S]*?)\\end\{document\}/);
      const [setup] = preamble.match(compatKey);
      return String.raw`\begingroup
        ${setup}
        \typeout{TITLE-COMPAT: \pgfkeysvalueof{/pgfplots/compat/current}}
        ${body}\endgroup`;
    });
    const doc = String.raw`\documentclass[multi=tikzpicture,border=2pt]{standalone}
      \usepackage{pgfplots}\begin{document}${pages.join("\n")}\end{document}`;
    writeFileSync(join(dir, "titles.tex"), doc);
    execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex", ["-halt-on-error", "-no-shell-escape",
      "-interaction=nonstopmode", "titles.tex"], { cwd: dir });
    const log = readFileSync(join(dir, "titles.log"), "utf8");
    assert.deepEqual([...log.matchAll(/^TITLE-COMPAT: (.+)$/gm)].map(m => m[1].trim()),
      cases.map(c => source(c).match(compatKey)[1]));
    const ink = JSON.parse(execFileSync(process.env.QA_PYTHON || "python3", ["-c", pdfProbe, join(dir, "titles.pdf")],
      { encoding: "utf8" }));
    assert.equal(ink.length, cases.length);
    cases.forEach((c, i) => checkTitles(c, ink[i]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
