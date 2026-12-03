"""Physical RF-node checks; reuse the existing Chrome capture, raster comparisons and sheets."""
import json
import re
import subprocess
import sys
from pathlib import Path

import fitz
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent/"native-antennas"))
from antennas import colored_pixels, distance, frozen_to_after, native_diff_column, qa, rnd, signed

M, U, W, H, A = "rf-manual-overlay", "rf-unequal-widths", "rf-natural-waves", "rf-natural-harmonics", "rf-audio-placement"
# Paint color, circle count, PGF half-step in mm, horizontal node scale, node rotation.
SPECS = {M: [("gray",31,3.5,2,0), ("black",7,3.5,2,0)], U: [("blue",7,5.6,1,0), ("red",31,5.6,1,0)],
         W: [("blue",7,3.5,1,90)], H: [("teal",31,3.5,1,-30)], A: [("blue",7,2.45,1,0),("red",7,2.45,1,0)]}
BASE = "34925b5d8db3ed2d0438f32a085a0337b4e5e873"
PT=25.4/72.27
MPT,LPT,YPT=-23.90015,72.839,28.45274
qa.RGB["gray"] = (128,128,128)


def expected(case):
    out = {"dots": [], "tickStarts": []}
    for pen,n,s,sx,angle in SPECS[case]:
        rad = np.deg2rad(angle); ex = sx*np.array([np.cos(rad),-np.sin(rad)]); ey = np.array([-np.sin(rad),-np.cos(rad)])
        tri = s*np.array([[0,0], 4.1*ex+(2 if n==7 else 1)*ey, 4.1*ex-(2 if n==7 else 1)*ey])
        if case == M: apex, page = np.array([11.8,11.8])+qa.BORDER, np.array([54,30])+2*qa.BORDER
        elif case == U: apex, page = np.array([4.8 if n==7 else 44.8,21])+qa.BORDER, np.array([73,37])+2*qa.BORDER
        elif case == A:
            x=(MPT-3.5)*PT-4*s if pen=="blue" else LPT*PT
            apex,page=np.array([24+x,19-YPT*PT])+qa.BORDER,np.array([67,18])+2*qa.BORDER
        else: apex, page = qa.BORDER-tri.min(axis=0), np.ptp(tri,axis=0)+2*qa.BORDER
        radii = np.arange(2,n+2)*s*(.5 if n==7 else .125)
        out.update(page=rnd(page))
        out[pen+" triangle"] = rnd(apex+tri)
        out[pen+" centers"] = rnd(np.tile(apex,(n,1)))
        out[pen+" radiiXY"] = rnd(np.outer(radii,[sx,1]))
        out[pen+" pen"] = (.8 if pen=="black" else .4)*25.4/72.27
        out[pen+" circleError"] = 0.
    if case == U: out["dots"] = rnd(np.array([[16,9.8],[27.2,21],[50.4,21],[56,15.4]])+qa.BORDER)
    if case == A:
        xy=lambda xs:rnd([[24+x*PT+qa.BORDER,19-YPT*PT+qa.BORDER] for x in xs])
        out["dots"],out["tickStarts"]=xy([MPT,LPT]),rnd(np.array(xy([MPT-3.5,LPT]))+[0,5.5])
    return out


def survey(file):
    with (fitz.open(file) if file.suffix==".pdf" else fitz.open(
            stream=subprocess.check_output(["rsvg-convert","-f","pdf",file]), filetype="pdf")) as d:
        page=d[0]; assert len(d)==1 and not page.rotation and page.cropbox==page.mediabox
        v={"page":rnd(np.array(page.rect)[2:]*qa.BP_MM),"dots":[],"tickStarts":[]}
        ops=page.get_drawings(extended=True)
    clip, level, fans = [], -1, []
    for op in ops:
        items=op.get("items",[]); kinds=[i[0] for i in items]
        if op["level"]<=level: clip=[]
        if op["type"]=="clip" and kinds==["l"]*3:
            clip,level=rnd(np.array([i[1] for i in items])*qa.BP_MM),op["level"]
        if op["type"]=="f" and kinds==["c"]*4 and max(abs(np.array(op["fill"])*255-qa.RGB["teal"]))<2:
            v["dots"].append(rnd(np.array(op["rect"]).reshape(2,2).mean(axis=0)*qa.BP_MM))
        if op["type"]=="s" and kinds==["l"] and max(abs(np.array(op["color"])*255-qa.RGB["orange"]))<2:
            v["tickStarts"].append(rnd(np.array(items[0][1])*qa.BP_MM))
        if op["type"]!="s" or not kinds or set(kinds)!={"c"}: continue
        pen=next((p for p in ("black","gray","blue","red","teal") if max(abs(np.array(op["color"])*255-qa.RGB[p]))<2), "unknown")
        if len(items)%4: continue
        # Each PGF circle is four continuous cubics. Endpoints, tangent handles,
        # centers and projected radii are measured before the physical triangle clips them.
        a=np.array([i[1:] for i in items]).reshape(-1,4,4,2)*qa.BP_MM
        start,end=a[:,:,0],a[:,:,3]; center=start.mean(axis=1); k=4*(np.sqrt(2)-1)/3
        radii=np.sqrt(((start-center[:,None])**2).sum(axis=1)/2); idx=np.argsort(radii[:,0])
        err=max(np.abs(end-np.roll(start,-1,axis=1)).max(),np.abs(a[:,:,1]-start-k*(end-center[:,None])).max(),
                np.abs(a[:,:,2]-end-k*(start-center[:,None])).max())
        fans.append(pen); v[pen+" triangle"]=clip; v[pen+" centers"]=rnd(center[idx]); v[pen+" radiiXY"]=rnd(radii[idx])
        v[pen+" pen"]=round(op["width"]*qa.BP_MM,5); v[pen+" circleError"]=round(float(err),5)
    v["dots"].sort()
    v["tickStarts"].sort()
    return v, fans


def ink(file,case):
    if case!=M:
        colors=colored_pixels(file,{U:"blue red magenta teal",W:"blue",H:"teal",A:"blue red orange teal"}[case].split())
        if case==U:
            labels=colors.pop("magenta"); first=labels[:,0]<36+qa.BORDER
            colors["W text"],colors["H text"]=labels[first],labels[~first]
        return colors, {}
    a=np.array(qa.white_rgb(file)).min(axis=2)
    pts=(np.argwhere(a<200)[:,::-1]+.5)*qa.PX_MM
    origin=expected(M)["gray centers"][0]; x=(np.arange(a.shape[1])+.5)*qa.PX_MM
    row=int(origin[1]/qa.PX_MM)
    if row>=len(a): return {"visible":pts}, {}
    ids=np.flatnonzero((x>origin[0]+1.1)&(x<origin[0]+28.5)&(a[row]<200))
    runs=[g for g in np.split(ids,np.flatnonzero(np.diff(ids)>1)+1) if len(g)]
    return {"visible":pts}, {"xMm":rnd([x[g].mean() for g in runs]),"minGray":[int(a[row,g].min()) for g in runs]}


def run(stage):
    read,sha=qa.read_json,qa.sha; base=stage.parent/"frozen"; frozen=stage==base
    cap,old,summary=[read(s/f) for s,f in [(stage,"capture.json"),(base,"capture.json"),(stage,"summary.json")]]
    assert old["revision"]==BASE and cap["revision"]==(BASE if frozen else "after")
    assert old["environment"]["rendererSha256"]=="76ca37bba7071b06410197f1730dc603662f5e7fab1574aabc85f8eb3a31bbc7"
    if not frozen: assert read(base/"measurements.json")["expectedStageOutcomeVerified"]
    assert cap["browser"]==old["browser"] and cap["dpi"]==old["dpi"]==qa.DPI and not(cap["errors"] or cap["badRequests"])
    assert all(cap["environment"][k]==old["environment"][k] for k in ("fontsSha256","externalFontInventorySha256"))
    assert summary["gate"]["accepted"] and sha(stage/"summary.json")==cap["summarySha256"] and summary["comparisonGridMode"]=="none"
    assert summary["nativeLatexEngine"]==summary["tikztosvgEngine"]=="pdflatex"
    assert [r["id"] for r in cap["rows"]]==list(SPECS)==read(HERE/"catalog/milestone-1.json")["caseIds"]
    manual=Path(subprocess.check_output(["kpsewhich","--format=TeX system documentation","circuitikzmanual.tex"],text=True).strip())
    code=(HERE/(M+".tex")).read_text(); lines=[s.strip() for s in manual.read_text().splitlines() if "(ant1.right) node[" in s]
    assert len(lines)==2 and all(s in code for s in lines) and code.index(lines[0])<code.index(lines[1])
    # Re-measure the real components, not just the coordinate-only browser slice.
    log=(stage.parent/"native-originals/audio-anchors.log").read_text(errors="replace")
    audio={k:[float(x),float(y)] for k,x,y in re.findall(r"AUDIOREF ([\w.]+): ([-\d.]+)pt,([-\d.]+)pt",log)}
    for k,x in [("M.north",MPT),("L.north",LPT),("P.east",MPT-3.5),("Q.west",LPT)]:
        assert qa.delta(audio[k],[x,YPT])<.001, (k,audio[k])
    (stage/"capture/rsvg").mkdir(exist_ok=True); (stage/"signed").mkdir(exist_ok=True)
    cases,pages,ok={}, {}, True
    for row,prior in zip(cap["rows"],old["rows"]):
        c=row["id"]; e=next(x for x in summary["cases"] if x["id"]==c); want=expected(c)
        assert c==prior["id"] and row["sourceSha256"]==prior["sourceSha256"]==sha(HERE/(c+".tex"))==sha(stage/".mactex-work"/c/"reference.tex")
        assert e["fingerprints"]["manifestSha256"]==sha(HERE/"catalog/manifest.json") and e["fingerprints"]["environment"]==cap["environment"]
        assert e["referenceKind"]=="tikztosvg" and e["referenceProvenance"]["independentNumerics"] and not e["referenceProvenance"]["transformations"]
        assert row["editorRenderClicked"] and row["previousSvgDetached"] and row["originalPdfInputMatchesSource"] and row["suggestedDownload"]==c+".svg"
        images,vec,pix,modes={}, {}, {}, {}; order=[s[0] for s in SPECS[c]]
        for mode,key in [("pdf","pdf"),("rsvg","tikztosvg"),("live","live"),("download","download")]:
            p=row["panels"][key]; ext="pdf" if mode=="pdf" else "svg"; f,img=stage/p[ext+"File"],stage/p["file"]
            assert sha(f)==p[ext+"Sha256"] and sha(img)==p["sha256"]
            if mode=="pdf": assert sha(img)==prior["panels"][key]["sha256"]==sha(stage.parent/"native-originals"/(c+".png"))
            if mode=="rsvg":
                assert sha(f)==prior["panels"][key]["svgSha256"]; img=stage/"capture/rsvg"/(c+".png")
                subprocess.run(["rsvg-convert","-b","white","-d",str(qa.DPI),"-p",str(qa.DPI),"-o",img,f],check=True)
                assert sha(img)==sha(base/"capture/rsvg"/img.name)
            images[mode]=img; vec[mode],actual_order=survey(f); pix[mode],scan=ink(img,c)
            source_delta={k:qa.delta(vec[mode].get(k,[]),v) for k,v in want.items()}
            bad=[k for k,d in source_delta.items() if d is None or d>qa.VECTOR]
            if actual_order!=order: bad.append("circle stroke order/count")
            if c==M:
                peaks=np.arange(2,33); pos=np.array(want["gray centers"][0])[0]+peaks*.875
                err=qa.delta(scan.get("xMm",[]),pos); scan["maxPositionErrorMm"]=err
                if err is None or err>qa.PAINT or qa.delta(scan.get("minGray",[]),np.where((peaks>=8)&(peaks%4==0),0,128)) not in (0,1):
                    bad.append("7 black / 24 gray visible crossings")
            modes[mode]={"vectorsMm":vec[mode],"circleStrokeOrder":actual_order,"maxSourceVectorMm":source_delta,"scan":scan,
                         "inkBoxesMm":{p:qa.box(a) for p,a in pix[mode].items()},"failures":bad}
            if c==A and len(vec[mode]["dots"])==len(vec[mode]["tickStarts"])==2:
                modes[mode]["facingGapPt"]=rnd((np.array(vec[mode]["dots"])[:,0]-np.array(vec[mode]["tickStarts"])[:,0])/PT)
        for mode,p in modes.items():
            p["vs"]={}
            for ref in ("pdf","rsvg"):
                dv={k:qa.delta(vec[mode].get(k,[]),v) for k,v in vec[ref].items()}
                di={k:distance(pts,pix[ref][k]) for k,pts in pix[mode].items()}
                p["vs"][ref]={"maxVectorMm":dv,"maxNearestInkMm":di}
                p["failures"] += [k for k,d in dv.items() if d is None or d>qa.VECTOR]
                p["failures"] += [k+" ink" for k,d in di.items() if d is None or d>(qa.TEXT if k.endswith(" text") else qa.PAINT)]
            p["failures"]=sorted(set(p["failures"]))
            ok &= (not p["circleStrokeOrder"] and bool(p["failures"])) if frozen and mode in ("live","download") else not p["failures"]
        strict=row["panels"]["tikztosvg"]; assert sha(stage/strict["file"])==strict["sha256"]
        native_chrome=ink(stage/strict["file"],c)[0]
        dc={p:distance(a,native_chrome[p]) for p,a in pix["download"].items()}
        if not frozen:
            assert qa.delta(strict["intrinsicCssPx"],row["panels"]["download"]["intrinsicCssPx"])<.03
            ok &= all(d is not None and d<=(qa.TEXT if p.endswith(" text") else qa.PAINT) for p,d in dc.items())
        delta=signed(images["live"],images["download"],stage/"signed"/(c+"-render-download.png"))
        if not frozen:
            for mode in ("live","download"):
                prior_file=base/prior["panels"][mode]["file"]; assert sha(prior_file)==prior["panels"][mode]["sha256"]
                signed(prior_file,images[mode],stage/"signed"/(c+"-frozen-"+mode+".png"))
        ok &= not(row["diagnostics"] or row["exportDiagnostics"])
        cases[c]={"sourceSha256":row["sourceSha256"],"panels":modes,"signedRenderDownload":delta,"downloadVsChromeStrictInkMm":dc,
                  "diagnostics":row["diagnostics"],"exportDiagnostics":row["exportDiagnostics"]}; pages[c]=images
        print(c," | ".join(k+": "+("FAIL" if p["failures"] else "PASS") for k,p in modes.items()),flush=True)
    qa.write_sheets(stage,pages); native_diff_column(stage,pages)
    if not frozen: frozen_to_after(stage,pages)
    (stage/"measurements.json").write_text(json.dumps({"revision":cap["revision"],"environment":cap["environment"],"browser":cap["browser"],
        "dpi":qa.DPI,"manualSourceSha256":sha(manual),"originalAudioAnchorPt":audio,"errors":cap["errors"],"badRequests":cap["badRequests"],"limitsMm":{"vector":qa.VECTOR,
        "ink":qa.PAINT,"labelInk":qa.TEXT},"cases":cases,"expectedStageOutcomeVerified":bool(ok)},indent=2)+"\n")
    return ok


if __name__=="__main__": sys.exit(0 if run(Path(sys.argv[1]).resolve()) else 1)
