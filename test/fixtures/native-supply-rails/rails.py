"""Physical rail checks. Reuses the loop suite's two-reference ink comparison and proof sheets."""
import json
import shutil
import subprocess
import sys
from pathlib import Path

import fitz
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent/"native-loop-routes"))
import measure as qa

BASE = "5a40a5ff439f85b25ccc6e35817aa454f6f96020"
DIV, ALIAS, TRI = "bipolar-divider", "rotated-aliases", "triangle-returns"
FRAMES = {DIV: (0, -28, 50, 28), ALIAS: (0, -1.5, 46, 23), TRI: (-1, -12, 51, 20)}
# Contact (source mm, Y up), outward unit vector, class scale, label ink.
RAILS = {DIV: {"red": ((22, 15), (0, 1), 1, "magenta"), "blue": ((22, -15), (0, -1), 1, "teal")},
         ALIAS: {"red": ((10, 15.5), (-1, 0), 1.5, None), "blue": ((35, 15.5), (1, 0), 1.5, None),
                 "orange": ((10, 5.5), (-1, 0), 1.5, None), "violet": ((35, 5.5), (1, 0), 1.5, None)},
         TRI: {"red": ((12.5, 6.5), (0, -1), 1, "magenta"), "blue": ((37.5, 6.5), (0, -1), 1.5, "teal")}}


def source(case, pts):
    left, _, _, top = FRAMES[case]
    return (np.asarray(pts)-[qa.BORDER-left, qa.BORDER+top])*[1, -1]


def colored_pixels(file, colors):
    darkness = 255-np.asarray(qa.white_rgb(file), dtype=float)
    out = {}
    for pen in colors:
        # Measure >=50% coverage of this color over white, including thin AA strokes.
        rgb = 255-np.array(qa.RGB[pen])
        alpha = (darkness @ rgb)/(rgb @ rgb)
        keep = (alpha >= .5) & (np.max(abs(darkness-alpha[:, :, None]*rgb), axis=2) <= 18)
        out[pen] = (np.argwhere(keep)[:, ::-1]+.5)*qa.PX_MM
    return out


def vectors(file, case):
    with (fitz.open(file) if file.suffix == ".pdf" else
          fitz.open(stream=subprocess.check_output(["rsvg-convert", "-f", "pdf", file]), filetype="pdf")) as doc:
        assert len(doc) == 1 and doc[0].rotation == 0 and doc[0].cropbox == doc[0].mediabox
        v = {"page": (np.array(doc[0].rect)[2:]*qa.BP_MM).tolist()}
        paths = doc[0].get_drawings()
    def segments(color):
        for p in paths:
            rgb = p["color"] if p["color"] is not None else p["fill"]
            if rgb is None or max(abs(np.array(rgb)*255-color)) > 2:
                continue
            for op in p["items"]:
                if op[0] == "l":
                    yield p, source(case, np.array(op[1:])*qa.BP_MM)
    wire = qa.RGB["teal"] if case == ALIAS else (0, 0, 0)
    ends = np.array([pt for p, seg in segments(wire) if p["color"] is not None for pt in seg])
    nearest = lambda xy: ends[np.linalg.norm(ends-xy, axis=1).argmin()].tolist() if len(ends) else []
    if case == DIV:
        v["divider output wire"] = [nearest([22, 0]), nearest([42, 0])]
    if case == ALIAS:
        v["teal ordered shaft"] = [nearest(s[0]) for s in RAILS[case].values()]
    for pen, (xy, axis, _, _) in RAILS[case].items():
        n = np.array([-axis[1], axis[0]])
        shaft, head, filled, widths = [], [], False, [0, 0]
        for p, seg in segments(qa.RGB[pen]):
            stem = p["fill"] is None and abs((seg[1]-seg[0]) @ n) < .005
            (shaft if stem else head).extend(seg)
            filled |= p["fill"] is not None
            widths[int(not stem)] = max(widths[int(not stem)], (p["width"] or 0)*qa.BP_MM)
        a, b = np.asarray(shaft), np.asarray(head)
        v[pen+" wire contact"] = nearest(xy)
        v[pen+" ordered shaft"] = [a[(a@axis).argmin()], a[(a@axis).argmax()]] if len(a) else []
        v[pen+" wings and nose"] = [b[(b@n).argmin()], b[(b@axis).argmax()], b[(b@n).argmax()]] if len(b) else []
        v[pen+" head width and length"] = [np.ptp(b@n), np.ptp(b@axis)] if len(b) else []
        if case == TRI:
            # Intersect the head with its own midline; equivalent split or unsplit flat backs give zero.
            v[pen+" head back notch"] = []
            if len(b):
                mid = ((b@n).min()+(b@n).max())/2
                crossings = []
                for seg in b.reshape(-1, 2, 2):
                    l, r = seg@n-mid
                    if l*r <= 0 and abs(l-r) > 1e-7:
                        crossings.append((seg[0]+l/(l-r)*(seg[1]-seg[0]))@axis)
                if crossings: v[pen+" head back notch"] = min(crossings)-(b@axis).min()
        v[pen+" stem and head pen"] = widths
        v[pen+" filled"] = int(filled)
    return {k: np.round(value, 5).tolist() for k, value in v.items()}


def native_controls(case, v, pixels):
    x0, y0, x1, y1 = FRAMES[case]
    assert qa.delta(v["page"], [x1-x0+2*qa.BORDER, y1-y0+2*qa.BORDER]) < qa.VECTOR
    for pen, (xy, axis, scale, label) in RAILS[case].items():
        xy, axis = np.array(xy), np.array(axis)
        stem = v[pen+" ordered shaft"]
        wing, tip, _ = np.array(v[pen+" wings and nose"])
        assert qa.delta(stem[0], xy) < .01 and qa.delta(v[pen+" wire contact"], xy) < .01
        assert v[pen+" filled"] == int(case == TRI)
        assert qa.delta(tip, xy+axis*(4.2*scale-(.2 if case == TRI else 0))) < .01
        if case == TRI:
            assert qa.delta(v[pen+" head width and length"], [1.942, 2.541]) < .01
            assert abs(v[pen+" head back notch"]) < .001
        else:
            assert qa.delta(stem[1], tip) < .01 and abs((tip-wing)@axis-1.96*scale) < .01
            assert abs(v[pen+" head width and length"][0]-2.8*scale) < .01
        if label:
            assert ((source(case, pixels[label])-tip)@axis).min() > 1


def frozen_to_after(stage, pages):
    columns = [("MacTeX PDF", "pdf"), ("Strict SVG / librsvg", "rsvg"), ("Frozen Render", "live"),
               ("Final Render", "live"), ("Frozen reopened Download", "download"), ("Final reopened Download", "download")]
    rows = [[qa.white_rgb(stage.parent/"frozen/capture"/key/(case+".png") if title.startswith("Frozen") else files[key])
             .reduce(2) for title, key in columns] for case, files in pages.items()]
    step = max(im.width for row in rows for im in row)+12
    heights = [max(im.height for im in row)+33 for row in rows]
    sheet = Image.new("RGB", (8+len(columns)*step, 45+sum(heights)), "#efefef")
    draw, font = ImageDraw.Draw(sheet), ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 17)
    for i, (title, _) in enumerate(columns):
        draw.text((8+i*step, 8), title, fill="black", font=font)
    y = 39
    for case, row, height in zip(pages, rows, heights):
        draw.text((8, y), case, fill="black", font=font)
        for i, im in enumerate(row): sheet.paste(im, (8+i*step, y+22))
        y += height
    sheet.save(stage/"frozen-to-after.png")


def run(stage):
    read, sha = qa.read_json, qa.sha
    cap, summary = read(stage/"capture.json"), read(stage/"summary.json")
    frozen = stage.name == "frozen"
    base = cap if frozen else read(stage.parent/"frozen/capture.json")
    assert base["revision"] == BASE and cap["revision"] == (BASE if frozen else "after")
    if not frozen: assert read(stage.parent/"frozen/measurements.json")["expectedStageOutcomeVerified"]
    lookup = (stage.parent/"frozen/shape-lookup.log").read_text()
    for key, declared, shape in [("vcc","yes","vcc"),("vee","yes","vee"),("vdd","no","vcc"),("vss","no","vee")]:
        assert f"SUPPLYKEY {key}: declared={declared}; resolves={shape}" in lookup
    assert cap["dpi"] == base["dpi"] == qa.DPI and cap["browser"] == base["browser"]
    assert all(cap["environment"][k] == base["environment"][k] for k in ("fontsSha256", "externalFontInventorySha256"))
    assert not cap["errors"] and not cap["badRequests"] and sha(stage/"summary.json") == cap["summarySha256"]
    assert summary["gate"]["accepted"] and summary["comparisonGridMode"] == "none"
    assert summary["nativeLatexEngine"] == summary["tikztosvgEngine"] == "pdflatex"
    ids = {"after-legacy": [DIV, ALIAS], "after-triangle-first": [TRI]}.get(stage.name, list(RAILS))
    catalog = Path(cap["fixtureRoot"])
    assert [r["id"] for r in cap["rows"]] == ids == read(catalog/"milestone-1.json")["caseIds"]
    assert read(catalog/"manifest.json")["cases"] == [c for c in read(HERE/"catalog/manifest.json")["cases"] if c["id"] in ids]
    native = stage.parent/"native"
    native.mkdir(exist_ok=True)
    (stage/"capture/rsvg").mkdir(exist_ok=True)
    report, pages, accepted = {}, {}, True
    for row in cap["rows"]:
        case = row["id"]
        old = next(e for e in base["rows"] if e["id"] == case)
        for route in ("live", "download"):
            p = old["panels"][route]
            assert sha(stage.parent/"frozen"/p["file"]) == p["sha256"]
        entry = next(e for e in summary["cases"] if e["id"] == case)
        prov = entry["referenceProvenance"]
        assert entry["referenceKind"] == "tikztosvg" and prov["independentNumerics"] and prov["tools"]["kind"] == "local-tools"
        assert entry["tikztosvgPngStatus"] == entry["mactexPngStatus"] == "rendered"
        assert entry["fingerprints"]["manifestSha256"] == sha(catalog/"manifest.json")
        assert row["sourceSha256"] == old["sourceSha256"] == sha(HERE/(case+".tex")) == sha(stage/".mactex-work"/case/"reference.tex")
        assert row["editorRenderClicked"] and row["previousSvgDetached"] and row["originalPdfInputMatchesSource"]
        files, images = {}, {}
        for k in ("pdf", "rsvg", "live", "download"):
            p = row["panels"]["tikztosvg" if k == "rsvg" else k]
            fmt = "pdf" if k == "pdf" else "svg"
            files[k], images[k] = stage/p[fmt+"File"], stage/p["file"]
            assert sha(files[k]) == p[fmt+"Sha256"] and sha(images[k]) == p["sha256"]
        images["rsvg"] = stage/"capture/rsvg"/(case+".png")
        subprocess.run(["rsvg-convert", "-b", "white", "-d", str(qa.DPI), "-p", str(qa.DPI), "-o", images["rsvg"], files["rsvg"]], check=True)
        for f, ext in [(files["pdf"], ".pdf"), (files["rsvg"], ".svg"), (images["pdf"], "-pdf.png"), (images["rsvg"], "-strict.png")]:
            dest = native/(case+ext)
            if frozen and not dest.exists(): shutil.copyfile(f, dest)
            if frozen or ext != ".pdf": assert sha(dest) == sha(f)
        assert sha(native/(case+".pdf")) == old["panels"]["pdf"]["pdfSha256"] and sha(files["rsvg"]) == old["panels"]["tikztosvg"]["svgSha256"]
        colors = set(RAILS[case]) | ({"teal"} if case == ALIAS else {"magenta", "teal"})
        v = {k: vectors(f, case) for k, f in files.items()}
        ink = {k: colored_pixels(f, colors) for k, f in images.items()}
        native_controls(case, v["pdf"], ink["pdf"])
        panels = {}
        for k in files:
            vs = {ref: qa.compare(v[k], ink[k], v[ref], ink[ref]) for ref in ("pdf", "rsvg")}
            fails = sorted(set(e for checks in vs.values() for e in checks["failures"]))
            gaps = {label: round(float(((source(case, ink[k][label])-v[k][pen+" wings and nose"][1])@axis).min()), 4)
                    for pen, (_, axis, _, label) in RAILS[case].items() if label and len(ink[k][label]) and v[k][pen+" wings and nose"]}
            panels[k] = {"sourceVectorsMm": v[k], "pageInkBoxesMm": {p: qa.box(a) for p, a in ink[k].items()},
                         "outwardLabelGapMm": gaps, "vs": vs, "failures": fails}
            if frozen and k in ("live", "download"):
                accepted &= all(not v[k][p+" ordered shaft"] and not len(ink[k][p]) for p in RAILS[case])
                accepted &= all(vv is not None and vv <= qa.VECTOR for s in vs.values() for key, vv in s["maxVectorMm"].items()
                                if key == "page" or "wire" in key or key.startswith("teal ordered"))
            else:
                accepted &= not fails
        accepted &= not (row["diagnostics"] or row["exportDiagnostics"])
        report[case], pages[case] = {"panels": panels, "editorDiagnostics": row["diagnostics"]}, images
        print(case, " | ".join(k+": "+("FAIL" if panels[k]["failures"] else "PASS") for k in files))
    result = {"rendererSha256": cap["environment"]["rendererSha256"], "revision": cap["revision"], "browser": cap["browser"],
              "dpi": qa.DPI, "limitsMm": {"vectors": qa.VECTOR, "routeInk": qa.PAINT, "labelInk": qa.TEXT},
              "cases": report, "expectedStageOutcomeVerified": bool(accepted)}
    (stage/"measurements.json").write_text(json.dumps(result, indent=2)+"\n")
    qa.write_sheets(stage, pages)
    if not frozen and ids == list(RAILS): frozen_to_after(stage, pages)
    return accepted


if __name__ == "__main__":
    sys.exit(0 if run(Path(sys.argv[1]).resolve()) else 1)
