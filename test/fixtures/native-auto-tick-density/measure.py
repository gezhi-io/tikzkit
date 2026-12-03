"""Recover ticks from painted strokes, calibrating data units from the actual CSV marker centers."""
import csv
import json
import subprocess
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

import fitz
import numpy as np

from replay import BASE, HERE, ID, REPO, sha
sys.path.insert(0,str(HERE.parent/"native-antennas"))
from antennas import distance, qa, signed
from sheets_auto import sheets

MM=25.4/72
COLORS={"blue":(0,0,255),"red":(255,0,0),"orange":(255,128,0),"black":(0,0,0)}
AXES=("x","left","right")
LIMIT=.020


def native_probe(root):
    result=[]
    for line in (root/"native-probe/probe.log").read_text().splitlines():
        if line.startswith("AT-AXIS "):
            _,axis,size=line.split(); result.append(dict(axis=axis,lengthTeXpt=float(size.removesuffix("pt"))))
        if line.startswith("AT-VALUE "):
            _,field,axis,value=line.split(); assert axis==result[-1]["axis"]
            result[-1].setdefault(field,[]).append(float(value))
    assert [d["axis"] for d in result]==["x","y","y"]
    return dict(zip(AXES,result))


def tables(cat):
    data={}
    for name,cols,n in [("linearProbing",("blue","orange"),147),("quadraticProbing",("red","black"),630)]:
        with (cat/(name+".csv")).open(newline="") as f: rows=list(csv.DictReader(f))
        assert len(rows)==n
        for col,y in zip(cols,("situations","mirrored")):
            data[col]=np.array([[float(r["seconds"]),float(r[y])] for r in rows])
    return data


def physical(file,data):
    with (fitz.open(file) if file.suffix==".pdf" else fitz.open(stream=subprocess.check_output(
            ["rsvg-convert","-f","pdf",file]),filetype="pdf")) as doc:
        assert len(doc)==1; page=doc[0]; ops=page.get_drawings(); words=page.get_text("words"); size=np.array(page.rect)[2:]*MM
        fonts=[f[3].split("+")[-1] for f in page.get_fonts()]
    ticks=[]; grid=[]; frameLines=[]; legend=[]; curves={}; centers={k:[] for k in COLORS}
    for o in ops:
        if o["color"] is None: continue
        color=np.array(o["color"])*255; col=next((k for k,v in COLORS.items() if max(abs(color-v))<=2),None)
        items=o["items"]; types=[t[0] for t in items]; box=np.array(o["rect"])*MM
        xy=(box[:2]+box[2:])/2; span=box[2:]-box[:2]
        if col and types==["l"]*len(items) and span[0]>60 and len(items)>20:
            assert col not in curves
            curves[col]=dict(pathSegments=len(items),endsMm=np.array([items[0][1],items[-1][2]])*MM,widthMm=o["width"]*MM)
        if col=="black" and min(span)>5 and types==["re"] and o["fill"]==(1.,1.,1.): legend.append(box)
        if col=="black" and types==["l"] and max(span)>30: frameLines.append(box)
        if col and max(span)<3.2 and ((col=="blue" and types==["c"]*4) or (col=="red" and types==["re"])
                or (col=="orange" and types==["l"]+["c"]*4) or (col=="black" and types==["l","l"] and min(span)>.4)):
            centers[col].append(xy)
        if np.max(abs(color-128))<2 or np.max(abs(color-217))<2:
            for item in items:
                if item[0]=="l": (ticks if np.max(abs(color-128))<2 else grid).append(np.array(item[1:])*MM)
    vgrid=[p for p in grid if np.ptp(p[:,1])>30]; hgrid=[p for p in grid if np.ptp(p[:,0])>60]
    frame=np.r_[np.min(np.concatenate(hgrid)[:,0]),np.min(np.concatenate(vgrid)[:,1]),
                np.max(np.concatenate(hgrid)[:,0]),np.max(np.concatenate(vgrid)[:,1])]
    l,t,r,b=frame
    primary=next(v for v in frameLines if v[2]-v[0]>60)
    secondary=next(v for v in frameLines if abs(v[0]-r)<.02 and v[3]-v[1]>30)
    assert len(legend)==1 and set(curves)==set(COLORS)
    for col,allpts in centers.items():
        pts=np.array([pt for pt in allpts if pt[1]<b+.02]); vals=data[col]
        assert len(pts)==len(vals),(col,len(pts),len(vals))
        coeff=np.array([np.polyfit(vals[:,j],pts[:,j],1) for j in (0,1)])
        errors=(vals*coeff[:,0]+coeff[:,1])-pts
        assert np.linalg.norm(errors,axis=1).max()<LIMIT,(col,"marker count/order does not fit CSV")
        curves[col].update(count=len(pts),maxFitErrorMm=np.linalg.norm(errors,axis=1).max(),
                           mmPerDataUnit=coeff[:,0],originMm=coeff[:,1],markerCentersMm=pts)
    ticksByAxis={k:[] for k in AXES}
    for pt in ticks:
        span=np.ptp(pt,axis=0); center=pt.mean(0); assert min(span)<.002 and 1.45<max(span)<1.55
        k="x" if span[1]>1 else ("left" if center[0]<(l+r)/2 else "right"); j=0 if k=="x" else 1
        cal=curves["orange" if k=="right" else "blue"]
        val=(center[j]-cal["originMm"][j])/cal["mmPerDataUnit"][j]
        ticksByAxis[k].append(dict(rawFromCSV=val,atMm=center[j],segmentMm=pt,lengthMm=max(span)))
    for ticks in ticksByAxis.values(): ticks.sort(key=lambda v:v["rawFromCSV"])
    labels={k:[] for k in AXES}; text=[]
    for x,y,u,v,word,*_ in words:
        box=np.array([x,y,u,v])*MM; cx,cy=(box[:2]+box[2:])/2
        if word.replace(",","").replace(".","",1).isdigit():
            k="right" if cx>r else ("left" if cx<l else "x"); labels[k].append(dict(text=word,boxMm=box))
        else: text.append(dict(text=word,boxMm=box))
    for k,entries in labels.items(): entries.sort(key=lambda d:float(d["text"].replace(",","")))
    return dict(pageMm=size,frameMm=frame,frameWidthHeightMm=frame[2:]-frame[:2],rightLineMm=secondary,
                rightHeightMm=secondary[3]-secondary[1],primaryZeroMm=primary[1],
                rightZeroMinusPrimaryMm=ticksByAxis["right"][0]["atMm"]-primary[1],gridCounts=[len(vgrid),len(hgrid)],
                legendBoxMm=legend[0],curves=curves,ticks=ticksByAxis,labels=labels,otherText=text,fonts=fonts)


def compare(v,ref,probe):
    ans={}; match=True
    for k in AXES:
        raw=np.array([p["rawFromCSV"] for p in v["ticks"][k]]); want=np.array(probe[k]["prepared"])
        slope=abs(v["curves"]["orange" if k=="right" else "blue"]["mmPerDataUnit"][0 if k=="x" else 1])
        target=np.argmin(abs(raw[:,None]-want),axis=1); missed=np.delete(want,np.unique(target))
        error=np.max(abs(raw-want[target]))*slope
        labels=[x["text"] for x in v["labels"][k]]; expected=[x["text"] for x in ref["labels"][k]]
        good=len(raw)==len(want) and len(missed)==0 and error<=LIMIT and (not labels or labels==expected)
        match &= good; ans[k]=dict(rawMatches=bool(good),nearestPrepared=want[target],missing=missed,
            maxCalibrationDistanceMm=error,printed=labels or None,expectedPrint=expected)
    def max_norm(d):return np.linalg.norm(d,axis=1).max()
    a,b=v["frameMm"],ref["frameMm"]; asize,bsz=a[2:]-a[:2],b[2:]-b[:2]; residuals={}
    for k,c in v["curves"].items():
        xy=c["markerCentersMm"]; native=ref["curves"][k]["markerCentersMm"]
        residuals[k]=dict(count=c["count"],absoluteMaxMm=max_norm(xy-native),
            fromPrimaryOriginMaxMm=max_norm((xy-a[:2])-(native-b[:2])),
            fractionOfPrimaryFrameMaxMm=max_norm((xy-a[:2])/asize*bsz-(native-b[:2])))
    return dict(tickDensityAndAvailableLabelsMatch=bool(match),axes=ans,pageDeltaMm=v["pageMm"]-ref["pageMm"],
        frameWidthHeightDeltaMm=asize-bsz,legendBoxDeltaMm=v["legendBoxMm"]-ref["legendBoxMm"],
        rightHeightDeltaMm=v["rightHeightMm"]-ref["rightHeightMm"],curveResiduals=residuals)


def right_ink(file,v,probe):
    rgb=np.asarray(qa.white_rgb(file)); out={}; x=v["rightLineMm"][0]; px=qa.PX_MM
    want=np.array(probe["right"]["prepared"])
    for tick in v["ticks"]["right"]:
        y=tick["atMm"]; a,b=tick["segmentMm"]
        # At the zero tick some of this grey stroke is overpainted by the black primary axis.
        hits=0
        for t in (.2,.5,.8):
            u,w=np.floor((a+t*(b-a))/px).astype(int); patch=rgb[w-1:w+2,u-1:u+2]
            hits+=int(((patch.max(2)<220)&(np.ptp(patch,axis=2)<15)).any())
        l,t,r,b=np.rint(np.array([x+.6,y-2.5,x+8.1,y+2.5])/px).astype(int)
        alpha=(255.-rgb[t:b,l:r].max(axis=2))/255
        yy,xx=np.where(alpha>=.5); assert len(xx) and hits==3
        pts=(np.stack([xx+l,yy+t],axis=1)+.5)*px-[x,y]
        box=np.r_[pts.min(0),pts.max(0)]
        out[str(int(want[np.argmin(abs(want-tick["rawFromCSV"]))]))]=dict(mask=pts,areaMm2=alpha.sum()*px**2,
            tickRelativeBoxMm=box,tickRelativeInkCenterYMm=(box[1]+box[3])/2,strokeHits=hits)
    return out


def label_comparison(p,r):
    names=list(p.keys()&r.keys()); total=lambda x:sum(x[n]["areaMm2"] for n in names)
    return dict(matchedLabels=len(names),inkAreaRatio=total(p)/total(r),
        meanInkCenterYOffsetMm=np.mean([p[n]["tickRelativeInkCenterYMm"]-r[n]["tickRelativeInkCenterYMm"] for n in names]),
        maxTickRelativeInkDistanceMm=max(distance(p[n]["mask"],r[n]["mask"]) for n in names))


def main(stage):
    read=qa.read_json; root=stage.parent; base=root/"frozen"; frozen=stage==base
    cap=read(stage/"capture.json"); prev=read(base/"capture.json"); summ=read(stage/"summary.json"); row,=cap["rows"]; e,=summ["cases"]
    assert prev["revision"]==BASE and prev["environment"]["rendererSha256"]=="3f60a0bcfd18a5ac0859038f2c6e88a6fedfad7c2e7a358d061cdbde94d40577"
    assert cap["revision"]==(BASE if frozen else "after") and cap["dpi"]==prev["dpi"]==384 and cap["browser"]==prev["browser"]
    assert cap["summarySha256"]==sha(stage/"summary.json") and not(cap["errors"] or cap["badRequests"])
    assert all(cap["environment"][key]==prev["environment"][key] for key in ("fontsSha256","externalFontInventorySha256"))
    assert row["id"]==ID and row["editorRenderClicked"] and row["previousSvgDetached"] and row["originalPdfInputMatchesSource"]
    assert not(row["diagnostics"] or row["exportDiagnostics"]) and row["suggestedDownload"]==ID+".svg"
    cat=Path(cap["fixtureRoot"]); src=cat/row["source"]; locks=read(root/"inputs/hashes.json")
    assert summ["gate"]["accepted"] and summ["nativeLatexEngine"]==summ["tikztosvgEngine"]=="pdflatex"
    assert e["referenceProvenance"]["independentNumerics"] and e["referenceProvenance"]["tools"]["kind"]=="local-tools"
    assert e["fingerprints"]["environment"]==cap["environment"] and sha(cat/"manifest.json")==e["fingerprints"]["manifestSha256"]
    assert sha(src)==row["sourceSha256"]==sha(stage/".mactex-work"/ID/"reference.tex")
    assert all(sha(REPO/k)==h for k,h in locks.items()) and row["sourceSha256"] in locks.values()
    assert len(e["fingerprints"]["resources"])==2 and all(sha(Path(r["path"]))==r["sha256"] in locks.values() for r in e["fingerprints"]["resources"])
    assert not (set(locks.values())-{row["sourceSha256"],*(r["sha256"] for r in e["fingerprints"]["resources"])})
    body=src.read_bytes().split(b"\\begin{tikzpicture}",1)[1].split(b"\\end{tikzpicture}",1)[0]
    assert b"\\begin{tikzpicture}"+body+b"\\tikzset{execute at end picture=" in (stage/"tikztosvg-input"/(ID+".tex")).read_bytes()
    probe=native_probe(root); data=tables(cat); vec={}; files={}; comparable={}; pans=row["panels"]
    for k in ("pdf","rsvg","live","download"):
        key="tikztosvg" if k=="rsvg" else k; pan=pans[key]; ext="pdf" if k=="pdf" else "svg"
        f=stage/pan[ext+"File"]; img=stage/pan["file"]
        assert sha(f)==pan[ext+"Sha256"] and sha(img)==pan["sha256"]
        if k=="rsvg":
            assert sha(f)==prev["rows"][0]["panels"][key]["svgSha256"]
            img=stage/"capture/rsvg"/(ID+".png"); img.parent.mkdir(exist_ok=True)
            subprocess.run(["rsvg-convert","-b","white","-d","384","-p","384","-o",img,f],check=True)
        if k=="pdf": assert sha(img)==sha(root/"native-originals"/(ID+".png"))==sha(root/"native-probe/probe.png")
        vec[k]=physical(f,data); files[k]=img
        if k!="pdf": assert max(abs(vec[k]["pageMm"]-np.array(pan["intrinsicCssPx"])*25.4/96))<.002
        comparable[k]=compare(vec[k],vec["pdf"],probe)
    # The strict SVG contains glyph outlines, not text. Measure actual ink in every
    # native/right-tick window, including the strict original opened in the same Chrome.
    ink={k:right_ink(f,vec[k],probe) for k,f in files.items()}
    ink["strictChrome"]=right_ink(stage/pans["tikztosvg"]["file"],vec["rsvg"],probe)
    ink_diffs={k:{ref:label_comparison(p,ink[ref]) for ref in ("pdf","rsvg","strictChrome")} for k,p in ink.items()}
    for p in ink.values():
        for label in p.values(): del label["mask"]
    fonts={k:pans[k]["fonts"] for k in ("live","download")}
    for v in fonts.values():
        assert {s.split(",")[0] for s in v["textFamilies"]}<=set(v["loaded"])
    def xml(k):return [(n.tag,sorted(n.attrib.items()),(n.text or "").strip()) for n in ET.parse(stage/pans[k]["svgFile"]).iter()]
    assert xml("live")==xml("download")
    assert all(comparable[k]["tickDensityAndAvailableLabelsMatch"] for k in ("pdf","rsvg"))
    prior=REPO/"outputs/qa/2026-12-03-split-marks/csv-control"
    fingerprints={d:sha(stage/d/(ID+ext)) for d,ext in [("tikztosvg-svg",".svg"),("mactex-png",".png")]}
    historical={d:sha(prior/d/(ID+ext))==fingerprints[d] for d,ext in [("tikztosvg-svg",".svg"),("mactex-png",".png")] if (prior/d/(ID+ext)).exists()}
    assert all(historical.values())
    signedout=stage/"signed"; signedout.mkdir(exist_ok=True); diffs={}
    for name,a,b in [("pdf-live",files["pdf"],files["live"]),("pdf-download",files["pdf"],files["download"]),
            ("strict-live",files["rsvg"],files["live"]),("strict-download",files["rsvg"],files["download"]),
            ("pdf-strict",files["pdf"],files["rsvg"]),("live-download",files["live"],files["download"])]+(
            [] if frozen else [("frozen-"+k,base/prev["rows"][0]["panels"][k]["file"],files[k]) for k in ("live","download")]):
        diffs[name]=signed(a,b,signedout/(name+".png"))
    sheets(stage,files,comparable)
    ok=all(c["axes"]["left"]["rawMatches"] and c["axes"]["x"]["rawMatches"] for c in comparable.values())
    geometry={}
    for k in ("live","download"):
        a=comparable[k]; ok &= (a["axes"]["right"]["printed"]==["0","100","200","300"] and
            a["axes"]["right"]["missing"].tolist()==[50,150,250]) if frozen else a["tickDensityAndAvailableLabelsMatch"]
        geometry[k]=bool(max(abs(a["frameWidthHeightDeltaMm"]))<LIMIT and abs(a["rightHeightDeltaMm"])<LIMIT
            and abs(vec[k]["rightZeroMinusPrimaryMm"])<LIMIT and vec[k]["gridCounts"]==vec["pdf"]["gridCounts"]
            and max(c["fromPrimaryOriginMaxMm"] for c in a["curveResiduals"].values())<LIMIT)
    out=dict(revision=cap["revision"],environment=cap["environment"],browser=cap["browser"],errors=cap["errors"],badRequests=cap["badRequests"],
        sourceAndCsvHashes=locks,referenceHashes=fingerprints,matchesPriorCsvControl=historical,rawNativeProbe=probe,
        physical=vec,vsOriginalPDF=comparable,vsStrictGeometry={k:compare(v,vec["rsvg"],probe)["curveResiduals"] for k,v in vec.items()},
        rightLabelInk=ink,rightLabelComparison=ink_diffs,browserFonts=fonts,signed=diffs,
        frameDimensionsZeroAndRelativeCurvesMatch=geometry,expectedDensityOutcomeVerified=bool(ok))
    (stage/"measurements.json").write_text(json.dumps(out,indent=2,default=lambda v:np.asarray(v).round(7).tolist())+"\n")
    print("Right ticks:",comparable["live"]["axes"]["right"],"; PDF / live right line height, mm:",vec["pdf"]["rightHeightMm"],vec["live"]["rightHeightMm"])
    return 0 if ok and all(v!=frozen for v in geometry.values()) else 1


if __name__=="__main__": sys.exit(main(Path(sys.argv[1]).resolve()))
