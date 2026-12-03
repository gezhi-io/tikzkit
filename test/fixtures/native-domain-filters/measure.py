"""Check connected runs, filled marks and forbidden/required ink in unregistered page mm."""
import json
import subprocess
import sys
from pathlib import Path

import fitz
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.spatial import cKDTree

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent/"native-supply-rails"))
from rails import colored_pixels, frozen_to_after, qa
from sheets import overlay

CO, TAN, LOG = "coordinates-scope", "tangent-jumps", "semilogy-table"
BASE = "adecd92c790111720a496e0ea98b05d03ef54859"
FRAME = np.array([4, 4, 76, 44])+qa.BORDER
PAGE = np.array([80, 48])+2*qa.BORDER
LIMITS = {CO:(0,90,0,1300), TAN:(-4.65,4.65,-12,12), LOG:(-.5,6.5,4,18)}
TOL, INK = .020, .20

def mm(case, points):
    x0,x1,y0,y1 = LIMITS[case]
    return (np.asarray(points)-[x0,y0])*[72/(x1-x0),-40/(y1-y0)]+FRAME[[0,3]]

def source_runs(case):
    if case == CO:
        data = {"red":[[(10,50),(20,100),(30,200)],[(50,600),(60,800),(80,1000)]],
                "blue":[[(20,1000),(20,800),(40,600),(60,200),(60,50)]]}
    elif case == TAN:
        x = np.arange(-45,46)/10
        a = np.column_stack((x,np.tan(x)))
        data = {"blue":[r for r in np.split(a,np.flatnonzero(np.diff(abs(a[:,1]) <= 10))+1) if abs(r[0,1]) <= 10]}
    else:
        y = [7,7,7,10,np.log2(32068),15,15]
        data = {"red":[list(enumerate(y))]}
    return {p:[mm(case,r) for r in rs] for p,rs in data.items()}

def vectors(file, pens):
    with (fitz.open(file) if file.suffix == ".pdf" else fitz.open(
            stream=subprocess.check_output(["rsvg-convert","-f","pdf",file]), filetype="pdf")) as doc:
        assert len(doc)==1 and doc[0].cropbox==doc[0].mediabox and not doc[0].rotation
        page, ops = np.asarray(doc[0].rect)[2:]*qa.BP_MM, doc[0].get_drawings()
    frames = [np.array(p["rect"])*qa.BP_MM for p in ops if p["color"]==(0,0,0) and p["rect"].width>100]
    assert len(frames)==1, (file, "axis rectangle", frames)
    out = {"pageMm":page.round(5).tolist(), "frameMm":frames[0].round(5).tolist()}
    for pen in pens:
        runs, marks, pensizes = [], [], set()
        for p in ops:
            color = p["color"] if p["color"] is not None else p["fill"]
            if color != tuple(v/255 for v in qa.RGB[pen]): continue
            items = p["items"]
            if p["fill"] is not None and all(i[0]=="c" for i in items):
                b = np.array(p["rect"]).reshape(2,2)*qa.BP_MM
                marks.append([*b.mean(axis=0), *np.ptp(b,axis=0)])
            else:
                run = None
                for kind,a,b in items:
                    assert kind=="l" and p["fill"] is None, (file, pen, kind)
                    a,b = np.array([a,b])*qa.BP_MM
                    if run is None or np.max(abs(run[-1]-a))>1e-5:
                        run=[a]; runs.append(run)
                    if not np.array_equal(a,b): run.append(b)
            pensizes.add(round((p["width"] or 0)*qa.BP_MM,5))
        out[pen] = {"runsMm":[np.round(r,5).tolist() for r in runs], "markersXYwhMm":np.round(marks,5).tolist(),
                    "verticesPerRun":[len(r) for r in runs], "pensMm":sorted(pensizes)}
    return out

def curve_delta(runs, other):
    if len(runs)!=len(other): return None
    worst = 0.
    for a,b in zip(runs,other):
        a,b = np.array(a),np.array(b)
        if min(len(a),len(b))<2: return None
        # Cairo may coalesce collinear samples. Compare ordered polylines at every arc-length knot.
        knots = [np.r_[0,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))] for p in (a,b)]
        u,v = (x/x[-1] for x in knots)
        q = np.union1d(u,v)
        diff = np.array([np.interp(q,u,a[:,i])-np.interp(q,v,b[:,i]) for i in (0,1)])
        worst = max(worst,np.linalg.norm(diff,axis=0).max())
    return round(float(worst),5)

def witnesses(case, pixels):
    if case != LOG:
        pen, gaps, inset = ("red",[(30,50)],.8) if case==CO else ("blue",[(-1.7,-1.4),(1.4,1.7)],.2)
        x = pixels[pen][:,0]
        counts = [int(((x>mm(case,(a,0))[0]+inset)&(x<mm(case,(b,0))[0]-inset)).sum()) for a,b in gaps]
        return {"inkPixelsInRequiredGaps":counts}, not any(counts)
    ratios = []
    for i,h in [(0,7),(5,15)]:
        (left,y),(right,_) = mm(case,[(i+.2,h),(i+.8,h)])
        x = pixels["red"][abs(pixels["red"][:,1]-y)<.2,0]
        centers = (np.arange(np.floor(left/qa.PX_MM),np.ceil(right/qa.PX_MM))+.5)*qa.PX_MM
        ratios.append(round(len(np.unique(x[(x>left)&(x<right)]))/int(((centers>left)&(centers<right)).sum()),3))
    return {"plateauColumnCoverage":ratios}, min(ratios)>.95

def compare(v, pix, ref, refpix, pens):
    d = {key:qa.delta(v[key],ref[key]) for key in ("pageMm","frameMm")}
    paint = {}
    for p in pens:
        d[p+" path"] = curve_delta(v[p]["runsMm"],ref[p]["runsMm"])
        d[p+" markers"] = qa.delta(v[p]["markersXYwhMm"],ref[p]["markersXYwhMm"])
        d[p+" pen"] = qa.delta(v[p]["pensMm"],ref[p]["pensMm"])
        a,b = pix[p],refpix[p]
        paint[p] = round(float(max(cKDTree(a).query(b)[0].max(),cKDTree(b).query(a)[0].max())),4) if len(a) and len(b) else None
    fail = [k for k,x in d.items() if x is None or x>TOL]+[p+" ink" for p,x in paint.items() if x is None or x>INK]
    return {"maxVectorMm":d,"maxNearestInkMm":paint,"failures":fail}

def native_diff_column(stage, pages):
    # Extend the shared five-column sheet with the direct reference comparison at the same scale.
    file = stage/"diff.png"
    with Image.open(file) as sheet:
        step = (sheet.width-8)//5
        board = Image.new("RGB",(sheet.width+step,sheet.height),"#efefef")
        board.paste(sheet); x = sheet.width
    ImageDraw.Draw(board).text((x,32),"Raw PDF / strict SVG",fill="black",font=ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc",17))
    y = 81
    for case,paths in pages.items():
        im = overlay(qa.white_rgb(stage.parent/"native-originals"/(case+".png")),qa.white_rgb(paths["rsvg"]))
        board.paste(im.resize((im.width//2,im.height//2),Image.Resampling.LANCZOS),(x,y))
        y += 33 + max(qa.white_rgb(p).height//2 for p in paths.values())
    board.save(file)

def run(stage):
    read,sha = qa.read_json,qa.sha
    root, frozen = stage.parent,stage.name=="frozen"
    cap,summary = read(stage/"capture.json"),read(stage/"summary.json")
    base = read(root/"frozen/capture.json")
    assert base["revision"]==BASE and cap["revision"]==(BASE if frozen else "after")
    assert cap["dpi"]==base["dpi"]==qa.DPI and cap["browser"]==base["browser"]
    assert all(cap["environment"][k]==base["environment"][k] for k in ("fontsSha256","externalFontInventorySha256"))
    assert sha(stage/"summary.json")==cap["summarySha256"] and summary["gate"]["accepted"] and summary["comparisonGridMode"]=="none"
    assert summary["nativeLatexEngine"]==summary["tikztosvgEngine"]=="pdflatex" and not (cap["errors"] or cap["badRequests"])
    if not frozen: assert read(root/"frozen/measurements.json")["expectedStageOutcomeVerified"]
    catalog = HERE/"catalog"; ids = list(LIMITS)
    assert [r["id"] for r in cap["rows"]]==ids==read(catalog/"milestone-1.json")["caseIds"]
    assert [r["id"] for r in read(catalog/"manifest.json")["cases"]]==ids
    out, pages, good = {}, {}, True
    (stage/"capture/rsvg").mkdir(exist_ok=True)
    for row in cap["rows"]:
        case = row["id"]; expected = source_runs(case)
        old = next(r for r in base["rows"] if r["id"]==case)
        entry = next(r for r in summary["cases"] if r["id"]==case)
        prov = entry["referenceProvenance"]
        assert entry["referenceKind"]=="tikztosvg" and prov["independentNumerics"] and prov["tools"]["kind"]=="local-tools"
        assert not any("sampling" in x for x in prov["transformations"])
        assert row["sourceSha256"]==old["sourceSha256"]==sha(HERE/(case+".tex"))==sha(stage/".mactex-work"/case/"reference.tex")
        assert entry["fingerprints"]["manifestSha256"]==sha(catalog/"manifest.json")
        assert row["editorRenderClicked"] and row["previousSvgDetached"] and row["originalPdfInputMatchesSource"] and row["suggestedDownload"]==case+".svg"
        vec, ink, images = {}, {}, {}
        for k,route in [("pdf","pdf"),("rsvg","tikztosvg"),("live","live"),("download","download")]:
            p = row["panels"][route]; fmt = "pdf" if k=="pdf" else "svg"
            f,img = stage/p[fmt+"File"],stage/p["file"]
            assert sha(f)==p[fmt+"Sha256"] and sha(img)==p["sha256"]
            if k=="rsvg":
                assert sha(f)==old["panels"][route]["svgSha256"]
                img = stage/"capture/rsvg"/(case+".png")
                subprocess.run(["rsvg-convert","-b","white","-d",str(qa.DPI),"-p",str(qa.DPI),"-o",img,f],check=True)
                assert sha(img)==sha(root/"frozen/capture/rsvg"/img.name)
            if k=="pdf": assert sha(img)==old["panels"]["pdf"]["sha256"]==sha(root/"native-originals"/(case+".png"))
            vec[k], ink[k], images[k] = vectors(f,expected), colored_pixels(img,expected), img
        native = vec["pdf"]
        assert vectors(root/"native-originals"/(case+".pdf"),expected)==native
        assert qa.delta(native["pageMm"],PAGE)<TOL and qa.delta(native["frameMm"],FRAME)<TOL
        for p,rs in expected.items():
            assert curve_delta(native[p]["runsMm"],rs)<TOL
            if case==TAN: assert not native[p]["markersXYwhMm"] and native[p]["verticesPerRun"]==[29,29,29]
            else: assert qa.delta(np.array(native[p]["markersXYwhMm"])[:,:2],np.vstack(rs))<TOL
        panels = {}
        for k in images:
            v = vec[k]; vs = {ref:compare(v,ink[k],vec[ref],ink[ref],expected) for ref in ("pdf","rsvg")}
            w,ok = witnesses(case,ink[k]); failures = sorted(set(o for c in vs.values() for o in c["failures"]))
            if not ok: failures.append("physical gap" if case!=LOG else "physical plateaus")
            panels[k] = {"vectors":v,"inkWitness":w,"vs":vs,"failures":failures}
            if frozen and k in ("live","download"):
                good &= bool(failures) and not ok and all(max(c["maxVectorMm"][f] for f in ("pageMm","frameMm"))<TOL for c in vs.values())
                if case==CO: good &= [len(v[p]["markersXYwhMm"]) for p in ("red","blue")]==[8,6]
                if case==LOG: good &= len(v["red"]["markersXYwhMm"])==7 and max(w["plateauColumnCoverage"])<.1
            else: good &= not failures
        good &= not (row["diagnostics"] or row["exportDiagnostics"])
        out[case] = {"sourceSha256":row["sourceSha256"],"editorDiagnostics":row["diagnostics"],"exportDiagnostics":row["exportDiagnostics"],"panels":panels}
        pages[case] = images
        print(case, " | ".join(k+": "+(", ".join(panels[k]["failures"]) or "PASS") for k in panels))
    result = {"revision":cap["revision"],"rendererSha256":cap["environment"]["rendererSha256"],"browser":cap["browser"],"dpi":qa.DPI,
              "limitsMm":{"vector":TOL,"ink":INK},"cases":out,"expectedStageOutcomeVerified":bool(good)}
    (stage/"measurements.json").write_text(json.dumps(result,indent=2)+"\n")
    qa.write_sheets(stage,pages)
    native_diff_column(stage,pages)
    if not frozen: frozen_to_after(stage,pages)
    return good

if __name__=="__main__":
    sys.exit(0 if run(Path(sys.argv[1]).resolve()) else 1)
