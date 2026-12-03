"""Replay original native PDF, strict SVG and actual editor/download on outer-axis titles."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
from typing import NamedTuple

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "native-auto-tick-density"))
from replay import DRIVER, ENV, PARTS, PUBLIC, REPO, run, sha

BASE = "fee561319cbbf3a8beaf14ce666f8f39d5286074"
ARCHIVE = "d709652ce78192d4dccb36bc9fdd6aa8a79f1ad40b634e865103263dbb16665e"
TOP, BARS = "pgfplots-outer-axis-titles-top-right", "latex-examples-bar-chart-grouping"
INPUTS = {TOP: "744445d4b653a74ea434379da874a23a48b3c6ae0509142db3135c043581f0ce",
          BARS: "6a95e6d518118c0d94551c7886de4efe050613c7b742728ba13278712eac633c"}
LEGACY = "pgfplots-legacy-outer-axis-titles"

class Preset(NamedTuple):
    base: str
    archive: str
    inputs: dict
    output: str

PRESETS = {
    "modern": Preset(BASE, ARCHIVE, INPUTS, "2026-12-03-outer-axis-titles"),
    "legacy": Preset("ff3e95408a4b706a64acb8398a86cb85bd37c784",
                     "c6c37064dc9a728bfb9e3c047c7f251c85963788846f2b9dc4aaa4b01d387a88",
                     {LEGACY:"7b766c2c2cb5974ecc0e4e72ea53ebcb7e83e186a19a1d5b04881b6fe25ea6f0", TOP:INPUTS[TOP]},
                     "2026-12-03-legacy-axis-titles"),
}


def prepare(root, stage, tree, frozen, preset):
    tree.mkdir(); stage.mkdir()
    catalog = root / "inputs/catalog"
    if frozen:
        archive = root / "frozen-runtime.tar"
        if not archive.exists():
            run("git", "archive", "--format=tar", "--output="+str(archive), preset.base, "--", *PARTS)
        with archive.open("rb") as stream:
            assert subprocess.check_output(["git","get-tar-commit-id"],stdin=stream,text=True).strip() == preset.base
        assert sha(archive) == preset.archive
        run("tar","-xf",archive,"-C",tree)
        catalog.mkdir(parents=True); originals = root / "native-originals"; originals.mkdir()
        public = json.loads((PUBLIC / "manifest.json").read_text())["cases"]; cases=[]
        for case, digest in preset.inputs.items():
            entry, = (e for e in public if e["id"]==case)
            source = PUBLIC / entry["source"]; assert sha(source)==digest
            shutil.copyfile(source,catalog.parent/source.name)
            cases.append({**entry, "source":"../"+source.name})
            run("pdflatex","-no-shell-escape","-halt-on-error","-interaction=batchmode","-recorder",
                "-jobname="+case,"-output-directory="+str(originals),str(source),cwd=originals)
            run("pdftocairo","-png","-r","384","-singlefile",originals/(case+".pdf"),originals/case)
        for file, obj in [("manifest.json",dict(version=1,cases=cases)),
                          ("milestone-1.json",dict(sourceManifest="manifest.json",caseIds=list(preset.inputs)))]:
            (catalog/file).write_text(json.dumps(obj,indent=2)+"\n")
    else:
        assert json.loads((root/"frozen/capture.json").read_text())["revision"]==preset.base
        for name in PARTS:
            src, dst = REPO/name, tree/name
            dst.parent.mkdir(exist_ok=True,parents=True)
            (shutil.copytree if src.is_dir() else shutil.copyfile)(src,dst)
    assert sha(tree/"package-lock.json")==sha(REPO/"package-lock.json")
    shutil.copytree(REPO/"node_modules",tree/"node_modules",symlinks=True)
    run("node",tree/"scripts/render-example-fixtures.js","--fixtures",catalog,"--output",stage,
        "--native-reference","--native-latex-engine","pdflatex","--strict-tikztosvg","--tikztosvg-engine","pdflatex",
        "--no-comparison-grid","--math-renderer","svg-text")


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("name",help="frozen or after[-tag]")
    p.add_argument("--preset",choices=PRESETS,default="modern")
    p.add_argument("--output",type=Path)
    p.add_argument("--phase",choices=["all","prepare","browser","measure","fingerprint"],default="all")
    a=p.parse_args(); preset=PRESETS[a.preset]
    root=(a.output or REPO/"outputs/qa"/preset.output).resolve(); root.mkdir(exist_ok=True,parents=True)
    frozen=a.name=="frozen"
    assert frozen or (a.name.split("-")[0]=="after" and a.name.replace("-","").isalnum())
    for c in ("pdflatex","tikztosvg"):
        assert shutil.which(c,path=ENV["PATH"]) == "/Library/TeX/texbin/"+c
    stage,tree=root/a.name,root/("runtime-"+a.name)
    if a.phase in ("all","prepare"): prepare(root,stage,tree,frozen,preset)
    if a.phase in ("all","browser"):
        pw=next((v for v in [Path(ENV.get("PW","")),REPO/"node_modules/playwright/index.mjs",
                *Path.home().glob(".npm/_npx/*/node_modules/playwright/index.mjs")] if v.is_file()),None)
        assert pw, "Set PW to an installed playwright/index.mjs"
        run("node",tree/DRIVER,tree,stage,pw,preset.base if frozen else "after")
    if a.phase in ("all","browser","fingerprint"):
        run("node",HERE.parent/"native-antennas/runtime.mjs",tree if frozen else REPO,tree,stage,"after")
        runtime=stage/"runtime.json"; record=json.loads(runtime.read_text())
        record["revision"]=preset.base if frozen else "after"
        runtime.write_text(json.dumps(record,indent=2)+"\n")
    if a.phase in ("all","measure"): run(sys.executable,"-B",HERE/"proof.py",stage,a.preset)


if __name__=="__main__": main()
