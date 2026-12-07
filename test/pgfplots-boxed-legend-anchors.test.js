import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";

const fixture = fileURLToPath(new URL("./fixtures/examples/pgfplots/log-axes/algorithm.tex", import.meta.url));
const ptPerCm = 72.27 / 2.54;
// Painted positions, in TeX points right and down from the plot's NW corner.
const native = {
  nw: [7.38576, 3.97132], se: [76.85297, 20.41589],
  start: [10.98604, 12.19561], end: [28.05808, 12.19561],
  mark: [19.52205, 12.19561], baseline: [30.65754, 14.91778]
};
function check(points) {
  for (const [name, expected] of Object.entries(native)) {
    const error = Math.hypot(...points[name].map((v, i) => v - expected[i]));
    assert.ok(error < .015, `${name}: ${points[name]} vs native ${expected} TeX pt`);
  }
}

test("standard boxed legend positions its border, marked sample and first glyph relative to the plot", () => {
  const { svg, ir, diagnostics } = tikzToSvg(readFileSync(fixture, "utf8"), { margin: 0, mathRenderer: "svg-text" });
  assert.deepEqual(diagnostics, []);
  const { minX, maxY } = ir.items.find(i => i.subtype === "axis-plot").clipRect;
  const point = ({ x, y }) => [(x - minX) * ptPerCm, (maxY - y) * ptPerCm];
  const box = ir.items.find(i => i.type === "path" && i.style.fill === "white" && i.style.stroke === "black");
  const [sample, mark] = ir.items.slice(ir.items.indexOf(box) + 1);
  const label = svg.match(/<g\b[^>]*aria-label="measured"[^>]*transform="translate\(([-.\d]+) ([-.\d]+)\)[^>]*><text x="0" y="0"[^>]*>m<\/text>/);
  assert.ok(label, "the first glyph is painted at the translated text origin");
  check({ nw: point(box.commands[0]), se: point(box.commands[2]),
    start: point(sample.commands[0]), end: point(sample.commands.at(-1)), mark: point({ x: mark.cx, y: mark.cy }),
    baseline: point({ x: Number(label[1]) / 100, y: -Number(label[2]) / 100 }) });
});

test("pdfLaTeX reproduces the boxed legend anchors from the unchanged semilog fixture", {
  skip: process.env.TIKZKIT_TEST_PDFLATEX !== "1" && "set TIKZKIT_TEST_PDFLATEX=1; requires pdflatex and PyMuPDF"
}, () => {
  const dir = mkdtempSync(join(tmpdir(), "pgfplots-legend-anchors-"));
  try {
    execFileSync(process.env.QA_LATEX_ENGINE || "pdflatex", ["-no-shell-escape", "-halt-on-error",
      "-interaction=nonstopmode", "-jobname=probe", fixture], { cwd: dir });
    const probe = `
import fitz, json, sys
with fitz.open(sys.argv[1]) as doc:
    page = doc[0]
    shapes = page.get_drawings(extended=True)
    frame, = [s["scissor"] for s in shapes if s["type"] == "clip"]
    i, = [i for i, s in enumerate(shapes) if s.get("fill") == (1,1,1) and s.get("color") == (0,0,0)]
    box, line, dot = [s["rect"] for s in shapes[i:i+3]]
    origin, = [s["origin"] for b in page.get_text("dict")["blocks"] for l in b.get("lines", [])
               for s in l["spans"] if s["text"] == "measured"]
    pts = dict(nw=box.tl, se=box.br, start=line.tl, end=line.br, mark=(dot.tl+dot.br)/2, baseline=origin)
    print(json.dumps({k: [(p[0]-frame.x0)*72.27/72, (p[1]-frame.y0)*72.27/72] for k,p in pts.items()}))
`;
    check(JSON.parse(execFileSync(process.env.QA_PYTHON || "python3", ["-c", probe, join(dir, "probe.pdf")],
      { encoding: "utf8" })));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
