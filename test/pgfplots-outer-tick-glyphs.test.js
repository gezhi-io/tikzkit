import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { nativeMathGroups, nativeTextGroups } from "./helpers/native-math-svg.js";

const texPtPerCm = 72.27 / 2.54;
const cmPerSvgUnit = 1 / 100;
const csv = readFileSync(new URL("./fixtures/examples/latex-examples/csv-line-plot-two-axes.tex", import.meta.url), "utf8");
const resources = fileURLToPath(new URL("./fixtures/examples/resources/csv-line-plot-two-axes/", import.meta.url));
const negative = "\u22121.5";
const signed = [negative, "0", "1.5"];
const cases = [
  { name: "CSV right axis", side: "right", labels: ["0", "50", "100", "150", "200", "250", "300"], source: csv },
  { name: "boxed left", side: "left", labels: signed, keys: "axis lines=box,yticklabel pos=left" },
  { name: "boxed right", side: "right", labels: signed, keys: "axis lines=box,yticklabel pos=right" },
  { name: "starred right", side: "right", labels: signed, keys: "hide x axis,axis y line*=right" },
  { name: "middle", side: "left", labels: [negative, "1.5"], keys: "axis lines=middle" },
  { name: "starred top with hidden y", side: "top", labels: signed, source: String.raw`\begin{tikzpicture}
    \begin{axis}[scale only axis,width=5cm,height=3cm,xmin=-2,xmax=2,ymin=10,ymax=24,
      xtick={-1.5,0,1.5},ytick={11,17,23},hide y axis,axis x line*=top]
      \addplot[mark=none] coordinates {(-2,10)(2,24)};
    \end{axis}\end{tikzpicture}` }
];
const picture = keys => String.raw`\begin{tikzpicture}
  \begin{axis}[scale only axis,width=5cm,height=3cm,xmin=-1,xmax=3,ymin=-2,ymax=2,
    xtick=\empty,ytick={-1.5,0,1.5},${keys}]
    \addplot[mark=none] coordinates {(-1,-2)(3,2)};
  \end{axis}\end{tikzpicture}`;

function close(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 0.025, `${label}: got ${actual} TeX pt, expected ${expected}`);
}

function svgRuns(svg) {
  const attr = (tag, key, fallback) => tag.match(new RegExp(`\\b${key}="([^"]+)"`))?.[1] ?? fallback;
  const groups = svg.matchAll(/(<g\b[^>]*data-(?:text|math)-layout="cm-tex-box"[^>]*>)[\s\S]*?<\/g>/g);
  return Array.from(groups, ([element, tag]) => {
    const [run] = [...nativeMathGroups(element), ...nativeTextGroups(element)];
    const anchors = [...element.matchAll(/<text\b[^>]*>/g)].map(([glyph]) => ({
      anchor: attr(glyph, "text-anchor", attr(tag, "text-anchor", "start")),
      baseline: attr(glyph, "dominant-baseline", attr(tag, "dominant-baseline", "auto"))
    }));
    return { ...run, anchors };
  });
}

// MacTeX PDF glyph origins relative to the OUTSIDE end of each
// tick. Positive dy is down the page. The minus has depth: -1.5 does not
// have the same baseline offset as 1.5, even though both nodes are centered.
function checkGlyphs(c, rows) {
  assert.deepEqual(rows.map(r => r.text), c.labels, `${c.name}: positioned PDF-equivalent numeral runs`);
  for (const { text, glyphs } of rows) {
    const chars = [...text];
    const advance = ch => ch === "\u2212" ? 7.778 : ch === "." ? 2.778 : 5;
    const width = chars.reduce((w, ch) => w + advance(ch), 0);
    const top = c.side === "top";
    let dx = top ? -width / 2 : c.side === "right" ? 3.533 : -3.533 - width;
    const dy = top ? (text === negative ? -4.365 : -3.532) : (text === negative ? 2.805 : 3.222);
    assert.deepEqual(glyphs.map(g => g.char), chars);
    for (const g of glyphs) {
      const role = g.char === "\u2212" ? "CMSY10" : g.char === "." ? "CMMI10" : "CMR10";
      assert.equal(g.font, role, `${c.name} ${text}: ${g.char} font`);
      close(g.size, 10, `${text} size`);
      close(g.dx, dx, `${c.name} ${text} ${g.char} x`);
      close(g.dy, dy, `${c.name} ${text} baseline`);
      dx += advance(g.char);
    }
  }
}

for (const c of cases) {
  const top = c.side === "top";
  test(`${c.name}: ${top ? "x" : "y"} tick glyphs use their native font and baseline`, () => {
    const result = tikzToSvg(c.source ?? picture(c.keys), { margin: 0, mathRenderer: "svg-text",
      pgfplotsTableResolver: name => readFileSync(join(resources, name), "utf8") });
    assert.deepEqual(result.diagnostics, []);
    const along = top ? "x" : "y", normal = top ? "y" : "x";
    const outside = c.side === "left" ? Math.min : Math.max;
    const strokes = result.ir.items.filter(i => i.subtype === "axis-tick").map(i => i.commands);
    if (top) {
      assert.deepEqual(result.ir.items.filter(i => i.type === "textNode").map(i => i.text), c.labels,
        "the hidden y axis must not emit 11, 17 or 23");
      assert.ok(strokes.every(([a, b]) => a.x === b.x), "no horizontal ticks from the hidden y axis");
    }
    const tips = strokes.filter(([a, b]) => a[along] === b[along]).map(([a, b]) =>
      ({ [along]: a[along], [normal]: outside(a[normal], b[normal]) }));
    const edge = outside(...tips.map(t => t[normal]));
    const ticks = tips.filter(t => t[normal] === edge).sort((a, b) => a[along] - b[along]);
    assert.equal(ticks.length, c.labels.length, "painted ticks on the labelled side");

    const allRuns = svgRuns(result.svg);
    const runs = top ? allRuns.sort((a, b) => a.x - b.x) : allRuns
      .filter(g => c.labels.includes(g.text) && (c.side === "right" ? g.x * cmPerSvgUnit > edge : g.x * cmPerSvgUnit < edge))
      .sort((a, b) => b.y - a.y);
    assert.deepEqual(runs.map(g => g.text), c.labels, `${c.name}: visible SVG numerals`);
    const rows = runs.map((g, i) => {
      for (const { anchor, baseline } of g.anchors) {
        assert.equal(anchor, "start", `${c.name} ${g.text}: SVG glyph x is a starting origin`);
        assert.ok(["alphabetic", "auto"].includes(baseline), `${c.name} ${g.text}: SVG baseline is ${baseline}`);
      }
      const glyphs = g.glyphs.map(k => ({
        char: k.text, font: k.family.replace(/^TikZKit/, ""),
        size: k.size * g.scale * cmPerSvgUnit * texPtPerCm,
        dx: ((g.x + k.x * g.scale) * cmPerSvgUnit - ticks[i].x) * texPtPerCm,
        dy: ((g.y + k.y * g.scale) * cmPerSvgUnit + ticks[i].y) * texPtPerCm
      }));
      return { text: g.text, glyphs };
    });
    checkGlyphs(c, rows);
  });
}

// Read the finished PDF, not a redefined tick-label macro. PDF glyph origins
// and tick strokes share page coordinates, independent of crop and placement.
const pdfProbe = String.raw`
import json, sys, fitz
factor = 72.27 / 72
def measure(page, case):
    right = case["side"] == "right"
    top = case["side"] == "top"
    along, normal = (0, 1) if top else (1, 0)
    outside = max if right else min
    tips = []
    for path in page.get_drawings():
        if path["type"] != "s" or not 0 < path["width"] < .25:
            continue
        for cmd in path["items"]:
            if cmd[0] == "l":
                a, b = cmd[1:3]
                if abs(a[along]-b[along]) < .001 and abs(abs(a[normal]-b[normal]) - 0.15 * 72 / 2.54) < .02:
                    tip = list(a)
                    tip[normal] = outside(a[normal], b[normal])
                    tips.append(tip)
    edge = outside(t[normal] for t in tips)
    ticks = [t for t in tips if abs(t[normal] - edge) < .01]
    rows = []
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            chars = [(c, s) for s in line["spans"] for c in s["chars"]]
            text = "".join(c["c"] for c, s in chars)
            if not top and text not in case["labels"]:
                continue
            origin = chars[0][0]["origin"]
            if not top and (origin[0] > edge) != right:
                continue
            tick = min(ticks, key=lambda t: abs(t[along] - origin[along]))
            glyphs = [dict(char=c["c"], font=s["font"].split("+")[-1], size=s["size"] * factor,
                           dx=(c["origin"][0]-tick[0])*factor, dy=(c["origin"][1]-tick[1])*factor)
                      for c, s in chars]
            rows.append((tick[along], dict(text=text, glyphs=glyphs)))
    return [row for _, row in sorted(rows, key=lambda r: r[0], reverse=not top)]
cases = json.loads(sys.argv[3])
with fitz.open(sys.argv[1]) as csv, fitz.open(sys.argv[2]) as controls:
    pages = [csv[0], *controls]
    assert len(pages) == len(cases)
    print(json.dumps([measure(p, c) for p, c in zip(pages, cases)]))
`;

test("MacTeX PDF replay of outer and middle numeral origins and fonts", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1; requires pdflatex and Python with PyMuPDF"
}, () => {
  const dir = mkdtempSync(join(tmpdir(), "tikzkit-outer-glyphs-"));
  try {
    const controls = String.raw`\documentclass[multi=tikzpicture,border=2pt]{standalone}
      \usepackage{pgfplots}\begin{document}${cases.slice(1).map(c => c.source ?? picture(c.keys)).join("\n")}\end{document}`;
    for (const [name, source] of [["csv", csv], ["controls", controls]]) {
      writeFileSync(join(dir, name + ".tex"), source);
      execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex", ["-halt-on-error", "-no-shell-escape",
        "-interaction=nonstopmode", name + ".tex"], { cwd: dir, env: { ...process.env, TEXINPUTS: resources + ":" } });
    }
    const measured = JSON.parse(execFileSync(process.env.QA_PYTHON || "python3", ["-c", pdfProbe,
      join(dir, "csv.pdf"), join(dir, "controls.pdf"), JSON.stringify(cases.map(({ side, labels }) => ({ side, labels })))],
    { encoding: "utf8" }));
    cases.forEach((c, i) => checkGlyphs(c, measured[i]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
