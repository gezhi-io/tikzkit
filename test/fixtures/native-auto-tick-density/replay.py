"""Replay the single public dual-axis plot without changing its source or table names."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

HERE=Path(__file__).resolve().parent
REPO=HERE.parents[2]
BASE="62d09314c92f1f04e472532678cf8fd764c289cb"
ID="latex-examples-csv-line-plot-two-axes"
DRIVER="test/fixtures/native-positioning-targets/capture.mjs"
PARTS=("bin","src","web","scripts","package.json","package-lock.json",DRIVER)
PUBLIC=REPO/"test/fixtures/examples"
SHA="a1d1e4b24fdbcba4721fb2ad6c9e91e85843cc437fc932ff6825c2d60953cf27"
ENV=dict(os.environ,PATH="/Library/TeX/texbin:"+os.environ["PATH"],SOURCE_DATE_EPOCH="1795730400",
         TIKZKIT_QA_RERENDER="1",PYTHONDONTWRITEBYTECODE="1",COPYFILE_DISABLE="1")


def run(*args,cwd=REPO):
    subprocess.run(args,cwd=cwd,env=ENV,check=True)


def sha(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def probe(q):
    out=q/"native-probe"; out.mkdir(exist_ok=True)
    src=PUBLIC/"latex-examples/csv-line-plot-two-axes.tex"
    driver=r"\AtBeginDocument{\input{"+str(HERE/"probe.tex")+r"}}\input{"+str(src)+"}"
    run("pdflatex","-no-shell-escape","-halt-on-error","-interaction=batchmode","-jobname=probe",
        "-output-directory="+str(out),driver,cwd=q/"inputs/catalog")
    run("pdftocairo","-png","-r","384","-singlefile",out/"probe.pdf",out/"probe")
    assert sha(out/"probe.png")==sha(q/"native-originals"/(ID+".png")),"logging changed the native picture"


def inputs(q):
    cat=q/"inputs/catalog"; cat.mkdir(parents=True)
    e=next(x for x in json.loads((PUBLIC/"manifest.json").read_text())["cases"] if x["id"]==ID)
    staged={}; src=PUBLIC/e["source"]; files=[(src,cat.parent/src.name)]
    for r in e["resources"]:
        files.append((PUBLIC/r["source"],cat/r["name"]))
        r["source"]=r["name"]
    for original,target in files:
        name=original.relative_to(REPO).as_posix()
        assert original.read_bytes()==subprocess.check_output(["git","show",BASE+":"+name],cwd=REPO)
        shutil.copyfile(original,target); staged[name]=sha(target)
    e["source"]="../"+src.name
    for name,data in [("manifest.json",dict(version=1,cases=[e])),
                      ("milestone-1.json",dict(sourceManifest="manifest.json",caseIds=[ID]))]:
        (cat/name).write_text(json.dumps(data,indent=2)+"\n")
    (q/"inputs/hashes.json").write_text(json.dumps(staged,indent=2)+"\n")
    out=q/"native-originals"; out.mkdir()
    for _ in range(2):
        run("pdflatex","-no-shell-escape","-recorder","-halt-on-error","-interaction=batchmode",
            "-jobname="+ID,"-output-directory="+str(out),str(src),cwd=cat)
    run("pdftocairo","-png","-r","384","-singlefile",out/(ID+".pdf"),out/ID)
    probe(q)


def main():
    p=argparse.ArgumentParser()
    p.add_argument("name",help="frozen or after[-name]")
    p.add_argument("output",nargs="?",type=Path,default=REPO/"outputs/qa/2026-12-03-auto-ticks")
    p.add_argument("phase",nargs="?",choices=("all","prepare","browser","measure"),default="all")
    a=p.parse_args(); q=a.output.resolve(); q.mkdir(parents=True,exist_ok=True)
    assert a.name=="frozen" or a.name=="after" or a.name.startswith("after-") and a.name.replace("-","").isalnum()
    frozen=a.name=="frozen"; rev=BASE if frozen else "after"
    t=q/("runtime-"+a.name); s=q/a.name
    for c in ("pdflatex","tikztosvg"):
        assert shutil.which(c,path=ENV["PATH"])=="/Library/TeX/texbin/"+c
    if a.phase in ("all","prepare"):
        t.mkdir(); s.mkdir()
        if frozen:
            archive=q/"frozen-runtime.tar"
            if not archive.exists(): run("git","archive","--format=tar","--output="+str(archive),BASE,"--",*PARTS)
            assert sha(archive)==SHA
            run("tar","-xf",archive,"-C",t); inputs(q)
        else:
            assert (q/"frozen/summary.json").is_file()
            for name in PARTS:
                dest=t/name; dest.parent.mkdir(parents=True,exist_ok=True)
                if (REPO/name).is_dir(): shutil.copytree(REPO/name,dest)
                else: shutil.copyfile(REPO/name,dest)
        assert sha(REPO/"package-lock.json")==sha(t/"package-lock.json")
        shutil.copytree(REPO/"node_modules",t/"node_modules",symlinks=True)
        run("node",t/"scripts/render-example-fixtures.js","--fixtures",q/"inputs/catalog","--output",s,
            "--native-reference","--native-latex-engine","pdflatex","--strict-tikztosvg","--tikztosvg-engine",
            "pdflatex","--no-comparison-grid","--math-renderer","svg-text")
    if a.phase in ("all","browser"):
        pw=next((v for v in [Path(ENV.get("PW","")),REPO/"node_modules/playwright/index.mjs",
                *Path.home().glob(".npm/_npx/*/node_modules/playwright/index.mjs")] if v.is_file()),None)
        assert pw,"Set PW to an installed playwright/index.mjs"
        run("node",t/DRIVER,t,s,pw,rev)
    if a.phase in ("all","measure"):
        if not frozen: run("node",HERE.parent/"native-antennas/runtime.mjs",REPO,t,s,"after")
        run(sys.executable,"-B",HERE/"measure.py",s)


if __name__=="__main__": main()
