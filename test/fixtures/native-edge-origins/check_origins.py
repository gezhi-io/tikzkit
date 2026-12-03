"""Check real page contacts in source mm, using the loop suite's vector, ink and sheet helpers."""
import json
import shutil
import subprocess
import sys
from pathlib import Path

import fitz
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent/"native-loop-routes"))
import measure as qa

BASE = "4a07fad6579d9597b55de942f8a2fdd25f959f2f"
PROTOCOL, PEN, LOOP = "protocol-result", "displaced-pen", "offset-loop"
# Fixed frames and black rectangle outlines, in source mm (Y up).
FRAMES = {PROTOCOL: (0, 0, 45, 25), PEN: (0, -3, 48, 27), LOOP: (0, -1, 48, 24)}
RECTS = {PROTOCOL: [(3, 4.5, 19, 9.5), (26, 4.5, 42, 9.5)], PEN: [(10, 10, 22, 16)], LOOP: []}


def geometry(file, pens):
    v = qa.vectors(file, pens)
    with (fitz.open(file) if file.suffix == ".pdf" else
          fitz.open(stream=subprocess.check_output(["rsvg-convert", "-f", "pdf", file]), filetype="pdf")) as doc:
        v["rectangular rims"] = sorted(np.round(np.array(s["rect"])*qa.BP_MM, 5).tolist()
            for s in doc[0].get_drawings() if s["color"] == (0, 0, 0) and [i[0] for i in s["items"]] == ["re"])
    return v


def contacts(case, v):
    x0, _, _, top = FRAMES[case]
    def source(key):
        return np.round((np.asarray(v[key]).reshape(-1, 2)-[qa.BORDER-x0, top+qa.BORDER])*[1, -1], 4)
    result = {}
    for pen in ("red", "blue"):
        path, head = source(pen+" ordered shaft"), source(pen+" wing-tip-wing")
        result[pen] = {"shaft": path.tolist(), "arrowNose": head[1].tolist() if len(head) == 3 else []}
    return result


def native_controls(case, v):
    x0, y0, x1, y1 = FRAMES[case]
    near = lambda a, b, t=qa.VECTOR: qa.delta(a, b) is not None and qa.delta(a, b) <= t
    assert near(v["page"], [x1-x0+2*qa.BORDER, y1-y0+2*qa.BORDER])
    assert near(v["rectangular rims"], [[l-x0+qa.BORDER, y1-t+qa.BORDER, r-x0+qa.BORDER, y1-b+qa.BORDER]
                                        for l, b, r, t in RECTS[case]])
    red, blue = contacts(case, v).values()
    wings = np.array(v["red wing-tip-wing"])
    axis = wings[1]-(wings[0]+wings[2])/2
    direction = {PROTOCOL: [0, 1], PEN: np.array([3, -1])/np.sqrt(10), LOOP: [0, 1]}[case]
    assert np.dot(axis/np.linalg.norm(axis), direction) > .95
    if case in (PROTOCOL, LOOP):
        shift = [23 if case == PROTOCOL else 24, 0]
        for feature in ("shaft", "arrowNose"):
            assert near(np.array(red[feature])+shift, blue[feature]), (case, feature, "named twin")
    if case == PROTOCOL:
        assert near(red["shaft"][-1], [11, 12]) and near(red["arrowNose"], [11, 9.5], .1)
    elif case == PEN:
        assert near(red["shaft"][0], [22, 15]) and near(red["arrowNose"], [33.21, 18.74], .15)
        assert near(blue["shaft"], [[6, 2], [41, 2]]) and not blue["arrowNose"]
    else:
        assert len(red["shaft"]) == 4 and near(red["shaft"][0], [10.965, 9.864])
        assert near(red["arrowNose"], [13.14, 10.26]) and red["shaft"][1][1] > 16


def run(stage):
    cap, summary = qa.read_json(stage/"capture.json"), qa.read_json(stage/"summary.json")
    frozen = stage.name == "frozen"
    base = cap if frozen else qa.read_json(stage.parent/"frozen/capture.json")
    assert base["revision"] == BASE and cap["revision"] == (BASE if frozen else "after")
    if not frozen:
        assert qa.read_json(stage.parent/"frozen/measurements.json")["expectedStageOutcomeVerified"]
    assert cap["browser"] == base["browser"] and cap["dpi"] == base["dpi"] == qa.DPI
    assert all(cap["environment"][k] == base["environment"][k] for k in ("fontsSha256", "externalFontInventorySha256"))
    assert not cap["errors"] and not cap["badRequests"] and qa.sha(stage/"summary.json") == cap["summarySha256"]
    assert summary["gate"]["accepted"] and summary["comparisonGridMode"] == "none"
    assert summary["nativeLatexEngine"] == summary["tikztosvgEngine"] == "pdflatex"
    assert [r["id"] for r in cap["rows"]] == list(FRAMES) == qa.read_json(HERE/"milestone-1.json")["caseIds"]
    native = stage.parent/"native"
    native.mkdir(exist_ok=True)
    (stage/"capture/rsvg").mkdir(exist_ok=True)
    report, images, accepted = {}, {}, True
    for row, old in zip(cap["rows"], base["rows"]):
        case, p = row["id"], row["panels"]
        entry = next(s for s in summary["cases"] if s["id"] == case)
        prov = entry["referenceProvenance"]
        assert entry["referenceKind"] == "tikztosvg" and prov["independentNumerics"] and prov["tools"]["kind"] == "local-tools"
        assert entry["tikztosvgPngStatus"] == entry["mactexPngStatus"] == "rendered"
        assert qa.sha(HERE/"manifest.json") == entry["fingerprints"]["manifestSha256"]
        assert old["id"] == case and old["sourceSha256"] == row["sourceSha256"] == qa.sha(HERE/row["source"])
        assert row["editorRenderClicked"] and row["previousSvgDetached"] and row["originalPdfInputMatchesSource"]
        assert qa.sha(stage/".mactex-work"/case/"reference.tex") == row["sourceSha256"]
        files, imgs = {}, {}
        for k in ("pdf", "rsvg", "live", "download"):
            panel = p["tikztosvg" if k == "rsvg" else k]
            fmt = "pdf" if k == "pdf" else "svg"
            files[k], imgs[k] = stage/panel[fmt+"File"], stage/panel["file"]
            assert qa.sha(files[k]) == panel[fmt+"Sha256"] and qa.sha(imgs[k]) == panel["sha256"]
        imgs["rsvg"] = stage/"capture/rsvg"/(case+".png")
        subprocess.run(["rsvg-convert", "-b", "white", "-d", str(qa.DPI), "-p", str(qa.DPI),
                        "-o", imgs["rsvg"], files["rsvg"]], check=True)
        for f, ext in [(files["pdf"], ".pdf"), (imgs["pdf"], "-pdf.png"),
                       (files["rsvg"], ".svg"), (imgs["rsvg"], "-strict.png")]:
            dest = native/(case+ext)
            if frozen and not dest.exists():
                shutil.copyfile(f, dest)
            if frozen or ext != ".pdf":  # PDF trailer IDs may differ; original page pixels must not.
                assert qa.sha(f) == qa.sha(dest)
        assert qa.sha(native/(case+".pdf")) == old["panels"]["pdf"]["pdfSha256"]
        assert qa.sha(imgs["pdf"]) == old["panels"]["pdf"]["sha256"]
        assert qa.sha(files["rsvg"]) == old["panels"]["tikztosvg"]["svgSha256"]
        pens = [("red", "magenta"), ("blue", "teal")] if case == LOOP else [("red", None), ("blue", None)]
        vec = {k: geometry(f, pens) for k, f in files.items()}
        paint = {k: qa.ink(f, pens) for k, f in imgs.items()}
        native_controls(case, vec["pdf"])
        modes = {k: {"contactsSourceMm": contacts(case, v), "pageVectorsMm": v,
                     "inkBoxesMm": {color: qa.box(a) for color, a in paint[k].items()},
                     "vs": {ref: qa.compare(v, paint[k], vec[ref], paint[ref]) for ref in ("pdf", "rsvg")}}
                 for k, v in vec.items()}
        fails = {k: sorted(set(f for r in m["vs"].values() for f in r["failures"])) for k, m in modes.items()}
        assert not fails["pdf"] and not fails["rsvg"], (case, "native disagreement", fails)
        for k in ("live", "download"):
            expected = {"red ordered shaft", "red wing-tip-wing", "red ink"} | ({"magenta ink"} if case == LOOP else set())
            # A misplaced red diagonal may overpaint the blue pen's first pixels, not its vector.
            allowed = expected | ({"blue ink"} if case == PEN else set())
            accepted &= (expected <= set(fails[k]) <= allowed if frozen else not fails[k]) and not row["diagnostics"]
        images[case], report[case] = imgs, {"panels": modes, "failures": fails, "diagnostics": row["diagnostics"]}
        print(case, " | ".join(k+": "+(", ".join(fails[k]) or "PASS") for k in ("rsvg", "live", "download")))
    (stage/"measurements.json").write_text(json.dumps({"revision": cap["revision"], "browser": cap["browser"],
        "rendererSha256": cap["environment"]["rendererSha256"], "dpi": qa.DPI, "cases": report,
        "limitsMm": {"vectors": qa.VECTOR, "routeInk": qa.PAINT, "labelInk": qa.TEXT},
        "expectedStageOutcomeVerified": accepted}, indent=2)+"\n")
    qa.write_sheets(stage, images)
    return accepted


if __name__ == "__main__":
    sys.exit(0 if run(Path(sys.argv[1]).resolve()) else 1)
