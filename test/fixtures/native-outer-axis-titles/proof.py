"""Check independent page, frame, title baseline, and screenshot ink in physical mm."""
import json
from pathlib import Path
import subprocess
import sys
from xml.etree import ElementTree as ET

import fitz
import numpy as np

from replay_titles import BARS, HERE, LEGACY, PRESETS, TOP, sha
sys.path.insert(0,str(HERE.parent/"native-antennas"))
from antennas import distance, qa

MM=25.4/72
NAMES={TOP:{"Hours":"red","Mass":"blue"}, BARS:{"vaule":"red","weight":"blue","items":"black"}}
NAMES[LEGACY]=NAMES[TOP]
NS="{http://www.w3.org/2000/svg}"


def strict_origins(file,case,frame):
    root=ET.parse(file).getroot()
    assert root.get("viewBox").split()[:2]==["0","0"] and root.get("width").endswith("pt")
    colors={"red":"rgb(100%, 0%, 0%)","blue":"rgb(0%, 0%, 100%)","black":"rgb(0%, 0%, 0%)"}
    out={}
    for word,color in NAMES[case].items():
        groups=[g for g in root.iter(NS+"g") if g.get("fill")==colors[color] and g.find(NS+"use") is not None]
        pts=[np.array([float(el.get("x")),float(el.get("y"))])*MM for g in groups for el in g.findall(NS+"use")]
        if color=="black": pts=[pt for pt in pts if pt[1]>frame[3]+5.7]
        assert len(pts)==len(word), (word,pts)
        direction=(pts[-1]-pts[0])/np.linalg.norm(pts[-1]-pts[0])
        out[word]=dict(originMm=pts[0],direction=direction,font="native glyph outlines")
    return out


def physical(file,case,strict=False):
    with (fitz.open(file) if file.suffix==".pdf" else fitz.open(
            stream=subprocess.check_output(["rsvg-convert","-f","pdf",file]),filetype="pdf")) as doc:
        assert len(doc)==1
        page=doc[0]; size=np.array(page.rect)[2:]*MM; lines=[]; ticks=[]; data=[]; titles={}
        for op in page.get_drawings():
            if op["color"] is None: continue
            rgb=np.array(op["color"])*255
            for it in op["items"]:
                if it[0]!="l": continue
                pts=np.array(it[1:])*MM; span=np.ptp(pts,axis=0)
                if max(rgb)<1 and min(span)<.005 and max(span)>20: lines.append(pts)
                if max(abs(rgb-128))<2 and min(span)<.005 and 1.4<max(span)<1.6: ticks.append(pts)
                if case!=BARS and max(abs(rgb-[0,128,0]))<2: data.append(pts)
        horizontal=[x for x in lines if np.ptp(x[:,0])>20]; vertical=[x for x in lines if np.ptp(x[:,1])>20]
        assert len(horizontal)==len(vertical)==(2 if case==BARS else 1), (case,lines)
        arr=np.concatenate(lines); frame=np.r_[arr.min(0),arr.max(0)]
        if strict: titles=strict_origins(file,case,frame)
        else:
            for block in page.get_text("dict")["blocks"]:
                for line in block.get("lines",[]):
                    for span in line["spans"]:
                        if span["text"] in NAMES[case]:
                            word=span["text"]; assert word not in titles
                            titles[word]=dict(originMm=np.array(span["origin"])*MM,direction=line["dir"],font=span["font"])
        assert set(titles)==set(NAMES[case])
    for title in titles.values():
        title["frameOriginMm"]=title["originMm"]-frame[:2]
    if case!=BARS:
        assert len(data)==2 and len(ticks)==6
    return dict(pageMm=size,frameMm=frame,dimensionsMm=frame[2:]-frame[:2],pageMarginsMm=np.r_[frame[:2],size-frame[2:]],
                titles=titles,frameRelativeGreenSegmentsMm=np.array(data)-frame[:2] if data else [],tickCount=len(ticks))


def title_ink(file,case,v):
    rgb=np.asarray(qa.white_rgb(file),dtype=np.int16); rr,gg,bb=rgb.transpose(2,0,1)
    mask={"red":(rr>gg+76)&(rr>bb+76),"blue":(bb>rr+76)&(bb>gg+76),"black":rgb.max(2)<128}
    left,_,right,bottom=v["frameMm"]; out={}
    for word,color in NAMES[case].items():
        yy,xx=np.where(mask[color]); pts=(np.stack([xx,yy],1)+.5)*qa.PX_MM
        if case==BARS:
            if color=="red": pts=pts[pts[:,0]<left-.5]
            elif color=="blue": pts=pts[pts[:,0]>right+.5]
            else: pts=pts[(pts[:,1]>bottom+5.7)&(abs(pts[:,0]-(left+right)/2)<8.5)]
        assert len(pts)>50, (word,len(pts))
        box=np.r_[pts.min(0),pts.max(0)]
        out[word]=dict(boxMm=box,centerMm=(box[:2]+box[2:])/2,pixels=len(pts),mask=pts-v["frameMm"][:2])
    return out


def compare(v,p,r,rp):
    delta=lambda a,b:np.asarray(a)-np.asarray(b)
    titles={}
    for word,w in v["titles"].items():
        ref=r["titles"][word]; a=p[word]; b=rp[word]
        titles[word]=dict(baselineDeltaMm=delta(w["originMm"],ref["originMm"]),
            frameRelativeBaselineDeltaMm=delta(w["frameOriginMm"],ref["frameOriginMm"]),
            directionDelta=delta(w["direction"],ref["direction"]),
            inkCenterPageDeltaMm=delta(a["centerMm"],b["centerMm"]),
            inkCenterFrameDeltaMm=delta(a["centerMm"]-v["frameMm"][:2],b["centerMm"]-r["frameMm"][:2]),
            frameRelativeInkDistanceMm=distance(a["mask"],b["mask"]))
    return dict(pageDeltaMm=delta(v["pageMm"],r["pageMm"]),frameMarginsDeltaMm=delta(v["pageMarginsMm"],r["pageMarginsMm"]),
                frameSizeDeltaMm=delta(v["dimensionsMm"],r["dimensionsMm"]),titles=titles,
                dataDeltaMm=delta(v["frameRelativeGreenSegmentsMm"],r["frameRelativeGreenSegmentsMm"]))


def write(file,obj):
    file.write_text(json.dumps(obj,indent=2,default=lambda a:np.asarray(a).round(7).tolist())+"\n")


def capture(stage,inputs):
    cap=qa.read_json(stage/"capture.json"); summary=qa.read_json(stage/"summary.json"); runtime=qa.read_json(stage/"runtime.json")
    assert cap["summarySha256"]==sha(stage/"summary.json") and runtime["rendererSha256"]==cap["environment"]["rendererSha256"]
    assert cap["dpi"]==384 and cap["deviceScaleFactor"]==4 and not(cap["errors"] or cap["badRequests"])
    assert summary["gate"]["accepted"] and summary["tikztosvgEngine"]==summary["nativeLatexEngine"]=="pdflatex"
    assert {r["id"] for r in cap["rows"]}==set(inputs)
    for r in cap["rows"]:
        case=r["id"]; entry=next(e for e in summary["cases"] if e["id"]==case)
        assert r["sourceSha256"]==inputs[case]==sha(Path(cap["fixtureRoot"])/r["source"])
        assert sha(stage/".mactex-work"/case/"reference.tex")==inputs[case]
        assert r["originalPdfInputMatchesSource"] and r["editorRenderClicked"] and r["previousSvgDetached"]
        assert not(r["diagnostics"] or r["exportDiagnostics"]) and r["suggestedDownload"]==case+".svg"
        prov=entry["referenceProvenance"]
        assert entry["referenceKind"]=="tikztosvg" and entry["tikztosvgStatus"]==entry["mactexPngStatus"]=="rendered"
        assert prov["independentNumerics"] and prov["tools"]["kind"]=="local-tools"
        assert entry["fingerprints"]["environment"]==cap["environment"]
        for p in r["panels"].values():
            typ="pdf" if "pdfFile" in p else "svg"
            assert sha(stage/p[typ+"File"])==p[typ+"Sha256"] and sha(stage/p["file"])==p["sha256"]
    return cap


def main(stage,preset):
    from title_sheets import make
    cap=capture(stage,preset.inputs); base=stage.parent/"frozen"; frozen=stage==base
    old=cap if frozen else capture(base,preset.inputs)
    assert old["revision"]==preset.base and old["browser"]==cap["browser"]
    for k in ("fontsSha256","externalFontInventorySha256"): assert old["environment"][k]==cap["environment"][k]
    out={}; checks={}; passed=True; tol=.020
    for row in cap["rows"]:
        case=row["id"]; panels=row["panels"]; prior=next(r for r in old["rows"] if r["id"]==case)["panels"]
        assert panels["pdf"]["sha256"]==prior["pdf"]["sha256"]==sha(stage.parent/"native-originals"/(case+".png"))
        assert panels["tikztosvg"]["svgSha256"]==prior["tikztosvg"]["svgSha256"]
        roles={"pdf":(stage,panels["pdf"]),"strict":(stage,panels["tikztosvg"])}
        for tag,path,c in [("frozen",base,prior)]+([] if frozen else [(stage.name,stage,panels)]):
            for k in ("live","download"): roles[tag+"/"+k]=path,c[k]
        files={k:path/p["file"] for k,(path,p) in roles.items()}
        vec={k:physical(path/p["pdfFile" if k=="pdf" else "svgFile"],case,k=="strict") for k,(path,p) in roles.items()}
        files["rsvg"]=stage/"capture/rsvg"/(case+".png"); files["rsvg"].parent.mkdir(exist_ok=True)
        subprocess.run(["rsvg-convert","-p","384","-d","384","-b","white","-o",files["rsvg"],stage/panels["tikztosvg"]["svgFile"]],check=True)
        vec["rsvg"]=vec["strict"]; ink={k:title_ink(f,case,vec[k]) for k,f in files.items()}
        comp={k:{r:compare(v,ink[k],vec[r],ink[r]) for r in dict.fromkeys(
            ["pdf","strict"]+(["frozen/"+k.split("/")[1]] if "/" in k else []))} for k,v in vec.items()}
        maxabs=lambda a:float(np.max(np.abs(a)))
        ref=comp["strict"]["pdf"]
        assert maxabs(ref["frameSizeDeltaMm"])<tol and maxabs(ref["pageDeltaMm"])<tol
        assert all(maxabs(t["frameRelativeBaselineDeltaMm"])<tol for t in ref["titles"].values())
        cc={}
        for panel in ("live","download"):
            k=stage.name+"/"+panel; c=comp[k]["strict"]; native=comp[k]["pdf"]; p=comp[k]["frozen/"+panel]
            stable=all(maxabs(v["frameRelativeBaselineDeltaMm"])<tol and maxabs(v["directionDelta"])<.001
                       for v in native["titles"].values())
            paint=all(t["frameRelativeInkDistanceMm"]<=qa.PAINT for t in c["titles"].values())
            frameOK=maxabs(native["frameSizeDeltaMm"])<tol
            controlStable=(maxabs(p["pageDeltaMm"])<tol and maxabs(p["frameMarginsDeltaMm"])<tol and
                all(t["frameRelativeInkDistanceMm"]<=qa.PAINT for t in p["titles"].values()))
            control=case==BARS or (case==TOP and LEGACY in preset.inputs)
            cc[panel]=dict(frameDimensionsMatch=frameOK,titleBaselinesMatch=stable,
                           titleInkMatchesStrictChrome=paint,unchangedFromFrozenControl=controlStable if control else None)
            if case!=BARS:
                x,y=native["titles"]["Hours"],native["titles"]["Mass"]
                crop=maxabs(native["frameMarginsDeltaMm"])<tol and maxabs(native["pageDeltaMm"])<tol
                data=maxabs(native["dataDeltaMm"])<tol
                cc[panel].update(naturalPageAndFrameMatch=crop,greenCurveMatches=data)
                if frozen and not control:
                    dx=y["frameRelativeBaselineDeltaMm"][0]; dy=x["frameRelativeBaselineDeltaMm"][1]
                    expected=(dx < -3 and dy < -.1) if case==LEGACY else (dx < -40 and dy > 30)
                else:
                    expected=stable and paint and crop
                passed &= frameOK and data and expected
                if control:
                    passed &= controlStable and all(panels[panel][a]==prior[panel][a] for a in ("svgSha256","sha256"))
            else: passed &= stable and frameOK and paint and controlStable
        make(stage,case,files,vec,not frozen,preset.base[:8])
        for group in ink.values():
            for val in group.values(): del val["mask"]
        out[case]=dict(physical=vec,ink=ink,comparisons=comp,
            pairedControlHashes={k:{a:panels[k][a]==prior[k][a] for a in ("svgSha256","sha256")} for k in ("live","download")})
        checks[case]=cc
    report=dict(revision=cap["revision"],browser=cap["browser"],environment=cap["environment"],errors=cap["errors"],
        badRequests=cap["badRequests"],expectedStageOutcomeVerified=bool(passed),checks=checks,cases=out,
        tolerancesMm=dict(vector=tol,symmetricFrameRelativeTitleInk=qa.PAINT,devicePixel=qa.PX_MM))
    write(stage/"titles.json",report)
    print(stage.name, "expected outcome verified:",bool(passed),"; renderer:",cap["environment"]["rendererSha256"])
    return 0 if passed else 1


if __name__=="__main__":sys.exit(main(Path(sys.argv[1]).resolve(),PRESETS[sys.argv[2] if len(sys.argv)>2 else "modern"]))
