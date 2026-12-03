"""Measure the painted paths and physical pixels, not the renderer's mark metadata."""
import json
import subprocess
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

import fitz
import numpy as np
from PIL import Image
from scipy.optimize import linear_sum_assignment

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent/"native-antennas"))
from antennas import colored_pixels, distance, frozen_to_after, native_diff_column, overlay, qa, signed

CORPUS, TIKZ, PLOTS, NATURAL, SHIFT = (
    "plotmarks-halfcircle-variants", "split-marks-tikz-affine", "split-marks-pgfplots-legend",
    "split-marks-natural", "split-marks-shift-order")
RGB = dict(blue=(0,0,255), teal=(0,128,128), red=(255,0,0), violet=(128,0,128), purple=(191,0,64),
           cyan=(0,173,239), green=(0,255,0), orange=(255,128,0), white=(255,255,255))
qa.RGB.update(RGB)
# Source order: outline, upper and lower paints ('-' is transparent), outline width in TeX pt.
A = ("blue","-","orange",.8)
B = ("teal","red","-",1.05)
SPEC = {CORPUS:[("blue","-","white",.4),("red","-","orange",.4),("purple","purple","green",.4),("cyan","-","-",.4)],
        TIKZ:[A,("teal","red","blue",1.2),("violet","-","-",1.15),("teal","orange","-",.6)],
        PLOTS:[A,A,B,B,A,B], NATURAL:[("blue","orange","-",1.3)], SHIFT:[A,("teal","red","-",1.)]}
BASE = "912867b99ae74e563c65107c6cee275b6031dbb6"
FROZEN_SHA = "458e06e90d611607514d80639265489a69ce0df903a17f9565ed89251efd1571"
MM, PX = qa.BP_MM, qa.PX_MM
RED = {TIKZ:{"1:local half orange","2:local half red","4:local half orange"},
       PLOTS:{"1:local rim","5:center","6:center"}, NATURAL:{"1:local half orange"},
       SHIFT:{"1:local half orange","2:local half red","1:pen/cap/join","2:pen/cap/join"}}


def hue(c):
    if c is None: return None
    err, name = min((max(abs(np.array(c)*255-v)), k) for k,v in RGB.items())
    return name if err <= 2 else None


def picture(file):
    doc = fitz.open(file) if file.suffix==".pdf" else fitz.open(stream=subprocess.check_output(
        ["rsvg-convert","-f","pdf",file]), filetype="pdf")
    with doc:
        assert len(doc)==1
        p=doc[0]; marks=[]; fills=[]; frames=[]
        for op in p.get_drawings():
            curves=np.array([i[1:] for i in op["items"] if i[0]=="c"])*MM
            if len(curves)==4 and hue(op["color"]):
                marks.append(dict(center=curves[:,0].mean(0),rim=curves,pen=hue(op["color"]),
                    width=op["width"]*MM,cap=op["lineCap"][0],join=int(op["lineJoin"]),fills={},
                    diameter=np.array([i[1:] for i in op["items"] if i[0]=="l"])*MM))
            if len(curves)==2 and hue(op["fill"]): fills.append((hue(op["fill"]),curves))
            if op["color"]==(0.,0.,0.) and min(op["rect"].width,op["rect"].height)*MM>5:
                frames.append(np.array(op["rect"])*MM)
        for ink,c in fills:
            midpoint=(c[0,0]+c[-1,-1])/2
            m=min(marks,key=lambda m: np.linalg.norm(midpoint-m["center"]))
            assert ink not in m["fills"]
            m["fills"][ink]=c
        return dict(page=np.array(p.rect)[2:]*MM,marks=marks,frames=frames,
                    words=p.get_text("words"),fonts=[v[3].split("+")[-1] for v in p.get_fonts()])


def control_error(a,b):
    """Physical error bound for paired cubics/segments. Direction and start corner do not matter."""
    if len(a)!=len(b): return None
    if not len(a): return 0.
    cost=np.array([[min(np.linalg.norm(x-y[::s],axis=1).max() for s in (1,-1)) for y in b] for x in a])
    return float(cost[linear_sum_assignment(cost)].max())


def region(rgb, bounds):
    x,y,r,b=np.maximum(0,np.rint(bounds/PX).astype(int))
    return rgb[y:b,x:r], np.array([x,y])


def points(mask,offset):
    return (np.argwhere(mask)[:,::-1]+offset+.5)*PX


def rgb_planes(a,b,dest):
    # Equal-saturation primary/secondary swaps can disappear in a black-ink overlay.
    planes=[overlay(qa.white_rgb(a).getchannel(c).convert("RGB"),qa.white_rgb(b).getchannel(c).convert("RGB")) for c in "RGB"]
    w,h=planes[0].size; sheet=Image.new("RGB",(w,3*h))
    for i,im in enumerate(planes): sheet.paste(im,(0,i*h))
    sheet.save(dest)


def witnesses(file,native):
    rgb=np.asarray(qa.white_rgb(file),dtype=np.int16)
    inks=set().union(*({m["pen"]}|set(m["fills"]) for m in native["marks"]))-{"white"}
    pixels=colored_pixels(file,inks)
    marks=[]; glyphs={}
    for m in native["marks"]:
        c=m["center"]; q=m["rim"][:,0]-c
        # Fix regions and off-diameter probes to native absolute page coordinates for every panel.
        allpts=m["rim"].reshape(-1,2); bounds=np.r_[allpts.min(0)-.75,allpts.max(0)+.75]
        masks={}
        for ink in ({m["pen"]}|set(m["fills"]))-{"white"}:
            pts=pixels[ink]; masks[ink]=pts[((pts>=bounds[:2])&(pts<=bounds[2:])).all(axis=1)]
        swatches=[]
        for s in (1,-1):
            x,y=np.floor((c+.21*q[0]+s*.53*q[1])/PX).astype(int)
            swatches.append(np.median(rgb[y-1:y+2,x-1:x+2],axis=(0,1)).astype(int))
        marks.append((masks,swatches))
    for x,y,r,b,word,*_ in native["words"]:
        crop,off=region(rgb,np.array([x,y,r,b])*MM+[-qa.TEXT,-qa.TEXT,qa.TEXT,qa.TEXT])
        glyphs[word]=points((crop.max(2)<128)&(np.ptp(crop,axis=2)<18),off)
    return marks,glyphs


def compare(panel,native,samples,ref_samples,case):
    errors={}; failures=[]
    def value(key,d,limit=qa.VECTOR):
        errors[key]=None if d is None else round(float(d),6)
        if d is None or d>limit: failures.append(key)
    value("page",max(abs(panel["page"]-native["page"])))
    if case==PLOTS: value("axis and legend boxes",qa.delta(panel["frames"],native["frames"]))
    if case==NATURAL: value("painted page margins",qa.delta(panel["paintMargins"],native["paintMargins"]),qa.PAINT)
    if len(panel["marks"])!=len(native["marks"]): return errors,failures+["mark count"]
    for i,(p,n) in enumerate(zip(panel["marks"],native["marks"])):
        prefix=f"{i+1}:"
        center=p["center"]-n["center"]; value(prefix+"center",np.linalg.norm(center))
        value(prefix+"width",abs(p["width"]-n["width"]))
        if any(p[k]!=n[k] for k in ("pen","cap","join")): failures.append(prefix+"pen/cap/join")
        for name,a,b in [("rim",p["rim"],n["rim"]),("diameter",p["diameter"],n["diameter"])]+[
                ("half "+ink,p["fills"].get(ink,[]),n["fills"].get(ink,[])) for ink in p["fills"].keys()|n["fills"].keys()]:
            value(prefix+name,control_error(a,b))
            if len(a) and len(b): value(prefix+"local "+name,control_error(a-center,b))
        obs,ref=samples[0][i],ref_samples[0][i]
        for ink in ref[0]: value(prefix+"ink "+ink,distance(obs[0][ink],ref[0][ink]),qa.PAINT)
        if np.max(abs(np.array(obs[1])-ref[1]))>2: failures.append(prefix+"half interior colors")
    for word,pts in ref_samples[1].items(): value("glyph "+word,distance(samples[1][word],pts),qa.TEXT)
    return errors,failures


def main(stage):
    read,sha=qa.read_json,qa.sha; base=stage.parent/"frozen"; frozen=stage==base
    cap,old,summary=read(stage/"capture.json"),read(base/"capture.json"),read(stage/"summary.json")
    assert old["revision"]==BASE and old["environment"]["rendererSha256"]==FROZEN_SHA
    assert cap["revision"]==(BASE if frozen else "after") and cap["browser"]==old["browser"]
    assert cap["dpi"]==old["dpi"]==qa.DPI and not (cap["errors"] or cap["badRequests"])
    assert all(cap["environment"][k]==old["environment"][k] for k in ("fontsSha256","externalFontInventorySha256"))
    assert sha(stage/"summary.json")==cap["summarySha256"] and summary["gate"]["accepted"]
    assert summary["nativeLatexEngine"]==summary["tikztosvgEngine"]=="pdflatex"
    assert [r["id"] for r in cap["rows"]]==list(SPEC)==read(HERE/"catalog/milestone-1.json")["caseIds"]
    if not frozen: assert read(base/"measurements.json")["expectedStageOutcomeVerified"]
    (stage/"capture/rsvg").mkdir(exist_ok=True); (stage/"signed").mkdir(exist_ok=True)
    pages={}; cases={}; ok=True
    for row,oldrow in zip(cap["rows"],old["rows"]):
        case=row["id"]; src=HERE/"catalog"/row["source"]; e=next(e for e in summary["cases"] if e["id"]==case)
        assert row["editorRenderClicked"] and row["previousSvgDetached"] and row["originalPdfInputMatchesSource"]
        assert row["suggestedDownload"]==case+".svg" and not (row["diagnostics"] or row["exportDiagnostics"])
        assert case==oldrow["id"] and row["sourceSha256"]==oldrow["sourceSha256"]==sha(src)==sha(stage/".mactex-work"/case/"reference.tex")
        assert e["fingerprints"]["environment"]==cap["environment"] and e["fingerprints"]["manifestSha256"]==sha(HERE/"catalog/manifest.json")
        prov=e["referenceProvenance"]; assert prov["independentNumerics"] and prov["tools"]["kind"]=="local-tools"
        assert prov["transformations"]==["restore-source-classical-To-default-after-tikztosvg-extra-tikz-cd"]
        picture_body=src.read_bytes().split(b"\\begin{tikzpicture}",1)[1].split(b"\\end{tikzpicture}",1)[0]
        assert b"\\begin{tikzpicture}"+picture_body+b"\\tikzset{execute at end picture=" in (stage/"tikztosvg-input"/(case+".tex")).read_bytes()
        vec={}; features={}; files={}; result={}; rgbinfo={}; problems=[]
        for k in ("pdf","rsvg","live","download","strictChrome"):
            key="tikztosvg" if k in ("rsvg","strictChrome") else k
            p=row["panels"][key]; ext="pdf" if k=="pdf" else "svg"; f=stage/p[ext+"File"]; img=stage/p["file"]
            assert sha(f)==p[ext+"Sha256"] and sha(img)==p["sha256"]
            if k=="rsvg":
                assert p["svgSha256"]==oldrow["panels"][key]["svgSha256"]
                img=stage/"capture/rsvg"/(case+".png")
                subprocess.run(["rsvg-convert","-b","white","-d",str(qa.DPI),"-p",str(qa.DPI),"-o",img,f],check=True)
                assert sha(img)==sha(base/"capture/rsvg"/img.name)
            if k=="pdf": assert sha(img)==oldrow["panels"][key]["sha256"]==sha(stage.parent/"native-originals"/(case+".png"))
            vec[k]=v=picture(f) if k!="strictChrome" else vec["rsvg"]
            if case==NATURAL:
                # The native natural page encloses the cubic control hull plus 2 TeX pt, not the ellipse's tight ink bounds.
                v=dict(v); vec[k]=v
                cs=v["marks"][0]["rim"].reshape(-1,2)
                v["controlMargins"]=np.r_[cs.min(0),v["page"]-cs.max(0)]
                yy,xx=np.where(np.ptp(np.asarray(qa.white_rgb(img),dtype=int),axis=2)>60)
                v["paintMargins"]=np.r_[xx.min()*PX,yy.min()*PX,v["page"]-PX*np.array([xx.max()+1,yy.max()+1])]
                assert min(v["paintMargins"])>0 and max(abs(v["controlMargins"]-qa.BORDER))<qa.VECTOR
            if k!="pdf": assert max(abs(np.array(p["intrinsicCssPx"])*25.4/96-v["page"]))<.002
            if k in ("live","download"):
                expected={"TikZKit"+x for x in vec["pdf"]["fonts"]}
                if set(p["fonts"]["textFamilies"])!=expected or not expected<=set(p["fonts"]["loaded"]): problems.append(k+": fonts")
                if [w[4] for w in v["words"]]!=[w[4] for w in vec["pdf"]["words"]]: problems.append(k+": text content")
                def xml(key):
                    return [(n.tag,sorted(n.attrib.items()),(n.text or "").strip()) for n in ET.parse(stage/row["panels"][key]["svgFile"]).iter()]
                if k=="download": assert xml("live")==xml("download")
            feat=features[k]=witnesses(img,vec["pdf"])
            rgbinfo[k]=[dict(pixels={ink:len(pts) for ink,pts in masks.items()},upperLowerRGB=probes) for masks,probes in feat[0]]
            files[k]=img
        assert len(vec["pdf"]["marks"])==len(SPEC[case])
        for i,(m,(pen,up,lo,width)) in enumerate(zip(vec["pdf"]["marks"],SPEC[case])):
            assert m["pen"]==pen and set(m["fills"])=={up,lo}-{"-"} and len(m["diameter"])==int(up=="-")
            assert abs(m["width"]-width*25.4/72.27)<.001
            backing=(230,230,230) if case in (TIKZ,SHIFT) else (255,255,255)
            assert np.max(abs(np.array(features["pdf"][0][i][1])-[RGB.get(x,backing) for x in (up,lo)]))<=2
        for k in ("rsvg","strictChrome","live","download"):
            refs={"live":("pdf","rsvg"),"download":("pdf","rsvg","strictChrome")}.get(k,("pdf",))
            result[k]={}
            for ref in refs:
                d,bad=compare(vec[k],vec[ref],features[k],features[ref],case)
                result[k][ref]=dict(deltaMm=d,failures=bad)
            bad=sorted({x for r in result[k].values() for x in r["failures"]})
            red=RED.get(case) if frozen and k in ("live","download") else None
            ok &= red.issubset(bad) if red else not bad
            print(case,k,",".join(bad) or "PASS",flush=True)
        ok &= not problems
        diffs={}
        for label,a,b in [("pdf-strict",files["pdf"],files["rsvg"]),("render-download",files["live"],files["download"]),
                ("pdf-download",files["pdf"],files["download"])]+([] if frozen else [
                ("frozen-"+k,base/oldrow["panels"][k]["file"],files[k]) for k in ("live","download")]):
            dst=stage/"signed"/(case+"-"+label)
            diffs[label]=signed(a,b,dst.with_suffix(".png"))
            if label in ("pdf-download","frozen-download"): rgb_planes(a,b,dst.with_name(dst.name+"-RGB.png"))
        pages[case]={k:files[k] for k in ("pdf","rsvg","live","download")}
        cases[case]=dict(sourceSha256=row["sourceSha256"],strictSvgSha256=row["panels"]["tikztosvg"]["svgSha256"],
            vectors={k:v for k,v in vec.items() if k!="strictChrome"},ink=rgbinfo,comparisons=result,signed=diffs,errors=problems)
    qa.write_sheets(stage,pages); native_diff_column(stage,pages)
    if not frozen: frozen_to_after(stage,pages)
    out=dict(revision=cap["revision"],environment=cap["environment"],browser=cap["browser"],dpi=qa.DPI,
        limitsMm=dict(vector=qa.VECTOR,markInk=qa.PAINT,glyphInk=qa.TEXT),errors=cap["errors"],badRequests=cap["badRequests"],
        cases=cases,expectedStageOutcomeVerified=bool(ok))
    (stage/"measurements.json").write_text(json.dumps(out,indent=2,default=lambda a:np.asarray(a).round(6).tolist())+"\n")
    return 0 if ok else 1


if __name__=="__main__": sys.exit(main(Path(sys.argv[1]).resolve()))
