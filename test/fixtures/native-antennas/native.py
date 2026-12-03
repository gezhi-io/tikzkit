"""Compile the actual installed manual examples and ask PGF to resolve the seven node keys."""
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

OUT = Path(sys.argv[1]).resolve()
OUT.mkdir()
NAMES = ("bareantenna", "dinantenna", "bareTXantenna", "bareRXantenna", "antenna", "txantenna", "rxantenna")


def kpse(name, *options):
    return Path(subprocess.check_output(["kpsewhich", *options, name], text=True).strip()).resolve(strict=True)


def compile_page(stem, body):
    tex = OUT / (stem + ".tex")
    tex.write_text("\\documentclass[border=2pt]{standalone}\n\\usepackage{circuitikz}\n"
                   "\\usepackage{siunitx}\n\\begin{document}\n" + body + "\n\\end{document}\n")
    subprocess.run(["pdflatex", "-no-shell-escape", "-halt-on-error", "-interaction=batchmode", tex.name],
                   cwd=OUT, check=True)
    subprocess.run(["pdftocairo", "-png", "-r", "384", "-singlefile", stem + ".pdf", stem], cwd=OUT, check=True)
    return (OUT / (stem + ".log")).read_text(errors="replace")


manual = kpse("circuitikzmanual.tex", "--format=TeX system documentation")
shapes, package = kpse("pgfcircmonopoles.tex"), kpse("circuitikz.sty")
lines = manual.read_text().splitlines()
examples = {}
for stem, witness, env in [("manual-transceiver", r"\draw(swr.east) -- ++(1,0) node[antenna]{};", "tikzpicture"),
                           ("manual-rf", r"\draw[thick] (ant2) |- (tv);", "circuitikz")]:
    found = [i for i, line in enumerate(lines) if line.strip() == witness]
    assert len(found) == 1, (manual, witness)
    i = found[0]
    start = max(j for j in range(i) if lines[j].startswith(r"\begin{" + env + "}"))
    end = next(j for j in range(i, len(lines)) if lines[j].startswith(r"\end{" + env + "}"))
    body = "\n".join(lines[start:end+1])
    compile_page(stem, body)
    examples[stem] = {"lines": [start+1, end+1], "bodySha256": hashlib.sha256(body.encode()).hexdigest()}

body = r"""\begin{circuitikz}
\typeout{ANTVERSION \pgfcircversion}
\foreach \k in {""" + ",".join(NAMES) + r"""}{
  \node[\k] (sample) {};
  \typeout{ANTKEY \k: declared=\ifcsname pgf@sh@s@\k\endcsname yes\else no\fi; resolves=\csname pgf@sh@ns@sample\endcsname}}
\end{circuitikz}"""
log = compile_page("shape-lookup", body)
source = shapes.read_text()
for name in NAMES:
    assert "\\pgfdeclareshape{" + name + "}" in source
    assert "ANTKEY " + name + ": declared=yes; resolves=" + name in log
record = {"sources": {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in (manual, shapes, package)},
          "examples": examples, "shapeLookup": [line for line in log.splitlines() if line.startswith("ANT")],
          "commands": {k: shutil.which(k) for k in ("pdflatex", "tikztosvg", "pdftocairo", "rsvg-convert")}}
(OUT / "provenance.json").write_text(json.dumps(record, indent=2) + "\n")
