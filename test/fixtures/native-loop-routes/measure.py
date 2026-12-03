"""Measure a captured stage at declared physical size; no registration or fit to ink."""
import json
import shutil
import subprocess
import sys
from pathlib import Path

import fitz
import numpy as np
from scipy.spatial import cKDTree

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "native-inline-coordinates"))
from check import BORDER, BP_MM, DPI, PX_MM, read_json, sha, white_rgb
from sheets import write_sheets

BASE = "3094c355d7dec75381f64505da369e05c1dfd5ea"
RGB = dict(red=(255, 0, 0), blue=(0, 0, 255), orange=(255, 128, 0),
           teal=(0, 128, 128), magenta=(236, 0, 140), violet=(128, 0, 128))
# Frame / state centres and diameters in source mm (Y up); expected tip directions in page axes.
# Each edge: shaft ink, label ink, start/end state indices, arrow direction (None = no head).
CASES = {
    "automata-empty": ((-4, -12, 48, 24), [(13, 6, 8), (35, 6, 8)],
                       [("red", "magenta", 0, 0, (0, 1)), ("blue", "teal", 1, 1, (0, -1))]),
    "hmm-transition": ((15, -11.25, 62.5, 21.25), [(25, 0, 10*25.4/72.27), (50, 0, 12)],
                       [("blue", "teal", 0, 1, (1, 0)), ("orange", "violet", 0, 0, (0, 1)),
                        ("red", "magenta", 1, 1, (0, 1))]),
    "target-order": ((0, -12, 50, 21), [(11, 13.5, 8), (35, 13.5, 8), (11, -4.5, 8), (35, -4.5, 8)],
                     [("red", None, 0, 0, (-1, 0)), ("blue", None, 2, 3, None)]),
}
VECTOR, PAINT, TEXT = .02, .20, .45  # maximum mm, not RMS; ~3 px for route ink at 384 dpi
FROZEN_FAILURES = {"automata-empty": {"blue ordered shaft", "red ordered shaft", "blue wing-tip-wing",
                                     "red wing-tip-wing", "magenta ink", "teal ink"},
                   "hmm-transition": {"orange ordered shaft", "orange ink", "violet ink"},
                   "target-order": {"red ordered shaft", "red wing-tip-wing", "blue ordered shaft"}}


def delta(a, b):
    if np.shape(a) != np.shape(b):
        return None
    return round(float(np.max(abs(np.asarray(a) - b), initial=0)), 5)


def vectors(file, edges):
    # PDF keeps the TeX page directly. librsvg applies SVG sizing/transforms before extraction.
    with (fitz.open(file) if file.suffix == ".pdf" else
          fitz.open(stream=subprocess.check_output(["rsvg-convert", "-f", "pdf", file]), filetype="pdf")) as doc:
        assert len(doc) == 1 and not doc[0].rotation and doc[0].cropbox == doc[0].mediabox
        p = doc[0]
        strokes = [s for s in p.get_drawings() if s["color"] is not None]
        mm = lambda points: np.round(np.asarray(points) * BP_MM, 5).tolist()
        v = {"page": mm([p.rect.width, p.rect.height]), "state rims": []}
        for s in strokes:
            if s["color"] == (0, 0, 0) and [i[0] for i in s["items"]] == ["c"] * 4:
                v["state rims"].append(mm(s["rect"]))
        for pen, *_ in edges:
            shaft, wings, extra = [], [], 0
            for s in strokes:
                if max(abs(np.asarray(s["color"])*255-RGB[pen])) > 2:
                    continue
                items = s["items"]
                ops = [i[0] for i in items]
                if ops in (["c"], ["l"]):
                    shaft.extend(mm(items[0][1:]))
                elif ops == ["c", "c"]:
                    wings.extend(mm([items[0][1], items[0][-1], items[1][-1]]))
                else:
                    extra += 1
            v[pen+" ordered shaft"] = shaft
            v[pen+" wing-tip-wing"] = wings
            v[pen+" other strokes"] = extra
        return v


def ink(file, edges):
    a = np.asarray(white_rgb(file), dtype=np.int16)
    colors = {p for edge in edges for p in edge[:2] if p}
    return {p: (np.argwhere(np.max(abs(a-RGB[p]), axis=2) < 45)[:, ::-1]+.5)*PX_MM for p in sorted(colors)}


def box(points):
    return np.round([*points.min(axis=0), *points.max(axis=0)], 4).tolist() if len(points) else []


def compare(v, pixels, ref, ref_pixels):
    errors = {k: delta(v[k], ref[k]) for k in ref}
    failed = [k for k, d in errors.items() if d is None or d > VECTOR]
    distances = {}
    for p, a in pixels.items():
        b = ref_pixels[p]
        d = (round(float(max(cKDTree(a).query(b)[0].max(), cKDTree(b).query(a)[0].max())), 4)
             if len(a) and len(b) else None)
        distances[p] = d
        if d is None or d > (PAINT if p+" ordered shaft" in v else TEXT):
            failed.append(p+" ink")
    return {"maxVectorMm": errors, "maxNearestInkMm": distances, "failures": failed}


def native_controls(case, v, pixels):
    (x0, y0, x1, y1), states, edges = CASES[case]
    centers = np.array([[x-x0+BORDER, y1-y+BORDER] for x, y, _ in states])
    assert delta(v["page"], [x1-x0+2*BORDER, y1-y0+2*BORDER]) < VECTOR
    wanted = [np.r_[c-d/2, c+d/2] for c, (_, _, d) in zip(centers, states)]
    assert delta(v["state rims"], wanted) < VECTOR
    checks = {}
    for pen, label, i, j, direction in edges:
        pts = np.array(v[pen+" ordered shaft"])
        assert len(pts) == (2 if case == "hmm-transition" and pen == "blue" else 4)
        for point, state in [(pts[0], i), (pts[-1], j)]:
            assert abs(np.linalg.norm(point-centers[state]) - states[state][2]/2) < .8
        arrow = np.array(v[pen+" wing-tip-wing"])
        assert len(arrow) == (3 if direction else 0) and not v[pen+" other strokes"]
        if direction:
            axis = arrow[1]-(arrow[0]+arrow[2])/2
            assert np.dot(axis/np.linalg.norm(axis), direction) > .90
            checks[pen+" arrow unit direction"] = np.round(axis/np.linalg.norm(axis), 4).tolist()
        if case == "automata-empty":
            # Native path labels are timed on the unshortened cubic, not half its painted length.
            cx = centers[i][0]
            pts[3] = [2*cx-pts[0, 0], pts[0, 1]]
            t = .25 if pen == "red" else .75
            anchor = np.array([(1-t)**3, 3*t*(1-t)**2, 3*t*t*(1-t), t**3]) @ pts
            l, top, r, bottom = box(pixels[label])
            gap = anchor[1]-bottom if pen == "red" else top-anchor[1]
            assert cx-anchor[0] > 1 and abs((l+r)/2-anchor[0]) < .2 and 1 < gap < 1.6
            checks[label+" unshortened cubic anchor mm"] = np.round(anchor, 4).tolist()
            checks[label+" outward ink gap mm"] = round(gap, 4)
    return checks


def run(stage):
    cap, summary = read_json(stage/"capture.json"), read_json(stage/"summary.json")
    frozen = cap["revision"] == BASE
    assert (frozen and stage.name == "frozen") or cap["revision"] == "after"
    assert cap["dpi"] == DPI and not cap["errors"] and not cap["badRequests"]
    assert cap["summarySha256"] == sha(stage/"summary.json") and summary["gate"]["accepted"]
    assert summary["nativeLatexEngine"] == summary["tikztosvgEngine"] == "pdflatex" and summary["comparisonGridMode"] == "none"
    assert [r["id"] for r in cap["rows"]] == list(CASES) == read_json(HERE/"milestone-1.json")["caseIds"]
    baseline = cap if frozen else read_json(stage.parent/"frozen/capture.json")
    assert baseline["revision"] == BASE and cap["browser"] == baseline["browser"]
    if not frozen:
        assert read_json(stage.parent/"frozen/measurements.json")["expectedStageOutcomeVerified"]
    assert all(cap["environment"][k] == baseline["environment"][k] for k in ("fontsSha256", "externalFontInventorySha256"))
    native = stage.parent/"native"
    native.mkdir(exist_ok=True)
    (stage/"capture/rsvg").mkdir(exist_ok=True)
    results, overview, accepted = {}, {}, True
    for row, old in zip(cap["rows"], baseline["rows"]):
        case, panels = row["id"], row["panels"]
        entry = next(e for e in summary["cases"] if e["id"] == case)
        assert entry["referenceKind"] == "tikztosvg" and entry["tikztosvgPngStatus"] == entry["mactexPngStatus"] == "rendered"
        prov = entry["referenceProvenance"]
        assert prov["independentNumerics"] and prov["tools"]["kind"] == "local-tools"
        assert entry["fingerprints"]["manifestSha256"] == sha(HERE/"manifest.json")
        assert row["editorRenderClicked"] and row["previousSvgDetached"] and row["originalPdfInputMatchesSource"]
        assert case == old["id"] and sha(HERE/row["source"]) == row["sourceSha256"] == old["sourceSha256"]
        assert (HERE/row["source"]).read_bytes() == (stage/".mactex-work"/case/"reference.tex").read_bytes()
        files, images = {}, {}
        for name, p in panels.items():
            fmt = "pdf" if name == "pdf" else "svg"
            files[name], images[name] = stage/p[fmt+"File"], stage/p["file"]
            assert sha(files[name]) == p[fmt+"Sha256"] and sha(images[name]) == p["sha256"]
        for k in ("pdf", "tikztosvg"):
            assert panels[k]["sha256"] == old["panels"][k]["sha256"]
        files["rsvg"], images["rsvg"] = files["tikztosvg"], stage/"capture/rsvg"/(case+".png")
        subprocess.run(["rsvg-convert", "-b", "white", "-d", str(DPI), "-p", str(DPI),
                        "-o", images["rsvg"], files["rsvg"]], check=True)
        for src, ext in [(files["pdf"], ".pdf"), (images["pdf"], "-pdf.png"),
                         (files["rsvg"], ".svg"), (images["rsvg"], "-strict.png")]:
            dest = native/(case+ext)
            if frozen and not dest.exists():
                shutil.copyfile(src, dest)
            # PDF trailer IDs may depend on the temporary output path. Pin the PDF pixels instead.
            if frozen or ext != ".pdf":
                assert sha(src) == sha(dest), (case, ext, "native reference changed")
        assert sha(native/(case+".pdf")) == old["panels"]["pdf"]["pdfSha256"]
        assert panels["tikztosvg"]["svgSha256"] == old["panels"]["tikztosvg"]["svgSha256"]
        edges = CASES[case][2]
        vec = {k: vectors(f, edges) for k, f in files.items() if k != "rsvg"}
        vec["rsvg"] = vec["tikztosvg"]
        paint = {k: ink(f, edges) for k, f in images.items()}
        controls = native_controls(case, vec["pdf"], paint["pdf"])
        modes = {}
        for k in files:
            modes[k] = {"vectorsMm": vec[k], "inkBoxesMm": {p: box(a) for p, a in paint[k].items()},
                        "vs": {ref: compare(vec[k], paint[k], vec[ref], paint[ref]) for ref in ("pdf", "rsvg")}}
            if case == "hmm-transition":
                b = modes[k]["inkBoxesMm"]
                modes[k]["labelToApexGapMm"] = {p: round(b[pen][1]-b[p][3], 4) if b[pen] and b[p] else None
                                                 for pen, p in [("orange", "violet"), ("red", "magenta")]}
        fails = {k: sorted(set(sum([s["failures"] for s in m["vs"].values()], []))) for k, m in modes.items()}
        native_ok = not any(fails[k] for k in ("pdf", "rsvg", "tikztosvg"))
        ok = (all(FROZEN_FAILURES[case].issubset(fails[k]) for k in ("live", "download")) if frozen else
              not any(fails[k] for k in ("live", "download")) and not row["diagnostics"])
        results[case] = {"sourceSha256": row["sourceSha256"], "nativeControls": controls, "panels": modes,
                         "failures": fails, "editorDiagnostics": row["diagnostics"], "exportDiagnostics": row["exportDiagnostics"]}
        accepted = accepted and native_ok and bool(ok)
        overview[case] = images
        print(case, " | ".join(k+": "+(", ".join(fails[k]) or "PASS") for k in ("rsvg", "live", "download")))
    report = {"revision": cap["revision"], "environment": cap["environment"], "browser": cap["browser"], "dpi": DPI,
              "toleranceMm": {"vectors": VECTOR, "routeInk": PAINT, "labelInk": TEXT},
              "gateRoutes": ["live", "download"], "supplementalRoutes": ["export"],
              "cases": results, "expectedStageOutcomeVerified": accepted}
    (stage/"measurements.json").write_text(json.dumps(report, indent=2)+"\n")
    write_sheets(stage, overview)
    return accepted


if __name__ == "__main__":
    sys.exit(0 if run(Path(sys.argv[1]).resolve()) else 1)
