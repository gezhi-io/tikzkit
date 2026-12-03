"""Same-Chrome, tick-relative ink acceptance for all seven right-axis numerals."""
import argparse
import json
import runpy
from pathlib import Path

import numpy as np

from replay import HERE, ID, sha

# The existing physical reader imports another suite's module named 'measure'.
density=runpy.run_path(str(HERE/"measure.py"),run_name="dual_axis_density")
qa=density["qa"]; PX=qa.PX_MM
NUMBERS=list(range(0,301,50))
PORTABLE_4DC2="7b27f2bf76b45a21bebdd6098d3e71bfcc6928e6db078f0ad9fbdd1733e87249"


def check(stage):
    read=qa.read_json; cap=read(stage/"capture.json"); runtime=read(stage/"runtime.json")
    row=next(e for e in cap["rows"] if e["id"]==ID)
    assert cap["dpi"]==384 and cap["deviceScaleFactor"]==4 and not(cap["errors"] or cap["badRequests"])
    assert sha(stage/"summary.json")==cap["summarySha256"] and runtime["rendererSha256"]==cap["environment"]["rendererSha256"]
    assert row["editorRenderClicked"] and row["previousSvgDetached"] and row["originalPdfInputMatchesSource"]
    assert row["suggestedDownload"]==ID+".svg" and not(row["diagnostics"] or row["exportDiagnostics"])
    cat=Path(cap["fixtureRoot"]); data=density["tables"](cat)
    assert sha(cat/row["source"])==row["sourceSha256"]
    res=next(e for e in read(stage/"summary.json")["cases"] if e["id"]==ID)["fingerprints"]["resources"]
    assert len(res)==2 and all(sha(Path(r["path"]))==r["sha256"] for r in res)
    probe={"right":{"prepared":NUMBERS}}; ink={}; positions={}; hashes={}
    for key in ("pdf","tikztosvg","live","download"):
        p=row["panels"][key]; ext="pdf" if key=="pdf" else "svg"; f=stage/p[ext+"File"]; img=stage/p["file"]
        assert sha(f)==p[ext+"Sha256"] and sha(img)==p["sha256"]
        v=density["physical"](f,data)
        assert len(v["ticks"]["right"])==len(NUMBERS)
        for tick,n in zip(v["ticks"]["right"],NUMBERS):
            assert abs(tick["rawFromCSV"]-n)*abs(v["curves"]["orange"]["mmPerDataUnit"][1])<density["LIMIT"]
        if key!="tikztosvg": assert [d["text"] for d in v["labels"]["right"]]==list(map(str,NUMBERS))
        ink[key]=density["right_ink"](img,v,probe); positions[key]=v["rightZeroMinusPrimaryMm"]
        hashes[key]={ext:sha(f),"png":sha(img)}
    assert all(set(p)==set(map(str,NUMBERS)) for p in ink.values())
    result={}; bad=[]
    for panel in ("live","download"):
        each={}
        for n in map(str,NUMBERS):
            actual,ref=ink[panel][n],ink["tikztosvg"][n]
            boxes=actual["tickRelativeBoxMm"]-ref["tickRelativeBoxMm"]
            center=actual["tickRelativeInkCenterYMm"]-ref["tickRelativeInkCenterYMm"]
            area=actual["areaMm2"]/ref["areaMm2"]
            shape=density["distance"](actual["mask"],ref["mask"])
            # Two device pixels for centering/side bearings, plus vector rounding;
            # the shared symmetric ink-distance limit also covers individual AA edges.
            checks=dict(center=abs(center)<=2*PX+.002,bearings=max(abs(boxes[[0,2]]))<=2*PX+.002,
                        inkArea=abs(area-1)<=.05,shape=shape<=qa.PAINT)
            failures=[k for k,v in checks.items() if not v]
            if failures: bad.append(panel+":"+n)
            each[n]=dict(centerYOffsetMm=round(float(center),6),leftRightEdgeDeltaMm=boxes[[0,2]].round(6).tolist(),
                tickRelativeBoxMm=actual["tickRelativeBoxMm"].round(6).tolist(),inkAreaRatio=round(float(area),6),
                inkDistanceMm=shape,failures=failures)
        result[panel]=dict(each=each,**density["label_comparison"](ink[panel],ink["tikztosvg"]))
    report=dict(revision=cap["revision"],rendererSha256=runtime["rendererSha256"],portable=runtime["portable"],
        browser=cap["browser"],dpi=cap["dpi"],sourceSha256=row["sourceSha256"],resources=[r["sha256"] for r in res],
        artifacts=hashes,zeroSeparationMm=positions,results=result,failures=bad,accepted=not bad)
    (stage/"right-glyphs.json").write_text(json.dumps(report,indent=2)+"\n")
    print(f"{stage.name}: {14-len(bad)}/14 right numerals pass; {runtime['rendererSha256']}")
    return report


def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument("stage",type=Path)
    p.add_argument("--baseline",type=Path,help="Also verify that 4dc2d99f fails every numeral in Render and Download")
    a=p.parse_args(); current=check(a.stage)
    if a.baseline:
        old=check(a.baseline)
        assert old["portable"]["sha256"]==PORTABLE_4DC2 and len(old["failures"])==14
        assert all("inkArea" in r["failures"] and "center" in r["failures"]
                   for panel in old["results"].values() for r in panel["each"].values())
        assert all(old[k]==current[k] for k in ("browser","dpi","resources","sourceSha256"))
        assert old["artifacts"]["tikztosvg"]["svg"]==current["artifacts"]["tikztosvg"]["svg"]
        assert old["artifacts"]["pdf"]["png"]==current["artifacts"]["pdf"]["png"]
    return 0 if current["accepted"] else 1


if __name__=="__main__":raise SystemExit(main())
