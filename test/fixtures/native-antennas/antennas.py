"""Antenna witnesses in absolute page mm. Use the existing browser, ink and signed-sheet utilities."""
import json
import runpy
import subprocess
import sys
from pathlib import Path

import fitz
import numpy as np
from scipy.spatial import cKDTree

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "native-supply-rails"))
from rails import colored_pixels, frozen_to_after, qa
from check import raster_pair
from sheets import overlay
native_diff_column = runpy.run_path(str(HERE.parent/"native-domain-filters"/"measure.py"))["native_diff_column"]

BASE = "f5470f3004736ea0bc71d966d8c95e99e50c2df2"
BARE, LEGACY, RF, LABEL, SCALE, TX, RX = (
    "bare-catalog", "legacy-catalog", "rf-manual", "anchor-labels", "rf-scale-inks", "natural-tx", "natural-rx")
PENS = {BARE: "black red blue teal violet", LEGACY: "black red blue violet magenta teal",
        RF: "black teal blue", LABEL: "black red blue violet magenta orange teal",
        SCALE: "black red orange blue teal violet", TX: "red teal", RX: "red teal"}
qa.RGB["black"] = (0, 0, 0)
FRAME = {BARE: (-7, -13, 89, 20), LEGACY: (-8, -7, 86, 30), RF: (-8, -37, 62, 14),
         LABEL: (-17, -11, 106, 16), SCALE: (-10, -14, 72, 22)}
# Source mast contact x, step in mm, direction. RX is translated; its circles are not mirrored.
FANS = {BARE: [("teal", 40, 3.5, 1), ("violet", 80, 3.5, -1)],
        LABEL: [("red", 0, 3.5, 1), ("blue", 60, 3.5, -1)], SCALE: [("red", 0, 5.25, 1)],
        TX: [("red", 0, 3.5, 1)], RX: [("red", 0, 3.5, -1)]}
DOTS = {LEGACY: {"teal": [(3.5, 10.5), (22, 21), (61, 0)]},
        LABEL: {"orange": [(14.7, 3.5), (45.3, 3.5)], "teal": [(0, 7), (56.5, 3.5), (90, 0), (92.8, 4.2)]}}
PT, B = 25.4 / 72.27, qa.BORDER


def page_spec(case):
    if case in FRAME:
        x, y, u, v = FRAME[case]
        return np.array([B-x, B+v]), np.array([u-x, v-y])+2*B
    # Native PGF surveys the CLIP triangle, not the invisible circle bounds.
    left = 3.5 + .4*PT if case == TX else 5.2*3.5
    right = 4.2*3.5 if case == TX else 3.5 + .4*PT
    return np.array([B+left, B+10.5]), np.array([left+right, 14+.2*PT])+2*B


def mm(case, xy):
    return page_spec(case)[0]+np.asarray(xy)*[1, -1]


def rnd(x):
    return np.round(x, 5).tolist()


def color(rgb, pens):
    if rgb is not None:
        for p in pens:
            if max(abs(np.array(rgb)*255-qa.RGB[p])) < 2:
                return p


def vectors(file, case):
    with (fitz.open(file) if file.suffix == ".pdf" else fitz.open(
            stream=subprocess.check_output(["rsvg-convert", "-f", "pdf", file]), filetype="pdf")) as doc:
        assert len(doc) == 1 and doc[0].cropbox == doc[0].mediabox and not doc[0].rotation
        page, ops = np.array(doc[0].rect)[2:]*qa.BP_MM, doc[0].get_drawings(extended=True)
        fonts = sorted({e[3].split("+")[-1] for e in doc[0].get_fonts()})
    lines, dots, circles, legacy = {}, {}, [], {}
    last_clip = None
    for op in ops:
        items = op.get("items", [])
        pen = color(op.get("color"), PENS[case].split())
        fill = color(op.get("fill"), DOTS.get(case, {}))
        if op["type"] == "clip" and len(items) == 3 and all(i[0] == "l" for i in items):
            last_clip = rnd(np.array([i[1] for i in items])*qa.BP_MM)
        if fill and items and all(i[0] == "c" for i in items):
            b = np.array(op["rect"]).reshape(2, 2)*qa.BP_MM
            dots.setdefault(fill, []).append(rnd(np.r_[b.mean(axis=0), np.ptp(b, axis=0)]))
        if not pen:
            continue
        if file.suffix == ".pdf" and len(items) == 24 and all(i[0] == "c" for i in items):
            # Four cubics per circle. Read actual painted PDF operators inside the clip.
            rings = np.array([i[1] for i in items]).reshape(6, 4, 2)*qa.BP_MM
            assert last_clip and op["level"] > 0
            circles.append({"pen": pen, "clipTriangleMm": last_clip, "centersMm": rnd(rings.mean(axis=1)),
                            "radiiMm": rnd(np.ptp(rings[:, :, 0], axis=1)/2)})
            last_clip = None
        if case == LEGACY and pen in ("blue", "violet"):
            arcs = [i[1:] for i in items if i[0] == "c"]
            if arcs:
                legacy.setdefault(pen, []).extend(rnd(np.array(arcs)*qa.BP_MM))
        # Compare straight centerlines with their own pen widths. Equivalent split/merged paths are OK.
        for kind, *args in items:
            if kind == "l":
                pts = args
            elif kind in ("re", "qu"):
                q = args[0]
                pts = [q.tl, q.tr, q.br, q.bl, q.tl] if kind == "re" else [q.ul, q.ur, q.lr, q.ll, q.ul]
            else:
                continue
            pts = np.array(pts)*qa.BP_MM
            for a, b in zip(pts, pts[1:]):
                if np.linalg.norm(b-a) > .0001:
                    w = op["width"]*qa.BP_MM
                    lines.setdefault(pen, []).append(rnd([np.r_[a, w], np.r_[b, w]]))
    return {"pageMm": rnd(page), "straightSegmentsXYpenMm": lines,
            "anchorCentersXYwhMm": {p: sorted(ds) for p, ds in dots.items()},
            "nativeClippedCircles": circles, "legacyOpenCubicsMm": legacy, "pdfFonts": fonts}


def distance(a, b):
    if not len(a) or not len(b):
        return None
    return round(float(max(cKDTree(a).query(b)[0].max(), cKDTree(b).query(a)[0].max())), 5)


def straight_error(a, b):
    if not a or not b:
        return None
    def one(wanted, seen):
        a, b = np.asarray(wanted), np.asarray(seen)
        q = (a[:, :1]+np.array([0, .25, .5, .75, 1])[None, :, None]*(a[:, 1:]-a[:, :1])).reshape(-1, 1, 3)
        v, u = b[:, 1]-b[:, 0], q-b[:, 0]
        t = np.clip((u*v).sum(axis=2)/(v*v).sum(axis=1), 0, 1)
        return np.linalg.norm(u-t[:, :, None]*v, axis=2).min(axis=1).max()
    return round(float(max(one(a, b), one(b, a))), 5)


def crossings(pts, center, lo, hi, dy=0):
    row = (np.floor((center[1]+dy)/qa.PX_MM)+.5)*qa.PX_MM
    x = pts[(abs(pts[:, 1]-row)<.001) & (pts[:, 0]>lo) & (pts[:, 0]<hi), 0]
    runs = np.split(np.unique(x), np.flatnonzero(np.diff(np.unique(x)) > 1.1*qa.PX_MM)+1)
    return rnd([r.mean() for r in runs if len(r)])


def wave_witness(case, ink, chrome_ref=None):
    result, fail = {}, []
    for p, x, s, sign in FANS.get(case, []):
        c = mm(case, (x if sign == 1 else x-5.2*s, s))
        part = ink[p][(ink[p][:, 0]>c[0]+1.25*s) & (ink[p][:, 0]<c[0]+4.12*s)]
        radii = np.arange(1.5, 4.1, .5)*s
        angle = np.arctan2(2, 4.2)
        tips = np.vstack([c+np.outer(radii, [np.cos(angle), side*np.sin(angle)]) for side in (-1, 1)])
        tip = round(float(cKDTree(part).query(tips)[0].max()), 5) if len(part) else None
        d = part-c
        outside = round(max(0., float((abs(d[:, 1])*np.cos(angle)-d[:, 0]*np.sin(angle)).max())), 5) if len(part) else None
        scans = [crossings(part, c, c[0]+1.25*s, c[0]+4.12*s, y*s) for y in (0, .35)]
        error = [qa.delta(a, c[0]+np.sqrt(radii**2-(y*s)**2)) for a, y in zip(scans, (0, .35))]
        result[p] = {"centerMm": rnd(c), "horizontalCrossingsXmm": scans, "crossingErrorMm": error,
                     "maxClippedTipGapMm": tip, "maxInkOutsideClipMm": outside}
        if any(e is None or e>.12 for e in error) or tip is None or tip>.16 or outside>.10:
            fail.append(p+" six clipped waves")
    if case == LEGACY:
        for p, x, rx in [("blue", 15, False), ("violet", 54, True)]:
            c = mm(case, (x, 17.5))
            starts = np.arange(6 if rx else 5.5, 8.1 if rx else 7.6, .5)
            radii = np.arange(4, 1.9, -.5) if rx else np.arange(2, 4.1, .5)
            expected = c[0]+3.5*(starts+(1-np.cos(np.pi/6))*radii*(-1 if rx else 1))
            scan = crossings(ink[p], c, c[0]+5.2*3.5, c[0]+8.5*3.5)
            err = qa.delta(scan, expected)
            probe = {"horizontalCrossingsXmm": scan, "crossingErrorMm": err}
            passed = err is not None and err <= .12
            if chrome_ref is not None:
                # Keep the original analytic limit. Only an arc that ALSO crosses that
                # limit in an untouched native SVG reopened in Chrome can be a raster residual.
                ns = chrome_ref[p]["horizontalCrossingsXmm"]
                delta = qa.delta(scan, ns)
                bad = lambda xs: [i+1 for i, (a,b) in enumerate(zip(xs, expected)) if abs(a-b)>.12]
                probe.update(nativeChromeCrossingsXmm=ns, vsNativeChromeMm=delta, outsideAnalytic=bad(scan),
                             nativeChromeOutsideAnalytic=bad(ns))
                passed = (len(scan) == len(ns) == 5 and delta is not None and delta <= qa.PX_MM+.00001
                          and set(bad(scan)).issubset(bad(ns)))
            result[p] = probe
            if not passed: fail.append(p+" five legacy arcs")
    return result, fail


def controls(case, v):
    assert qa.delta(v["pageMm"], page_spec(case)[1]) < qa.VECTOR, (case, v["pageMm"])
    assert len(v["nativeClippedCircles"]) == len(FANS.get(case, []))
    for ring, (p, x, s, sign) in zip(v["nativeClippedCircles"], FANS.get(case, [])):
        c = mm(case, (x if sign == 1 else x-5.2*s, s))
        assert ring["pen"] == p and qa.delta(ring["centersMm"], np.tile(c, (6, 1))) < qa.VECTOR
        assert qa.delta(ring["radiiMm"], np.arange(4, 1.49, -.5)*s) < qa.VECTOR
        assert qa.delta(ring["clipTriangleMm"], c+np.array([[0, 0], [4.2, -2], [4.2, 2]])*s) < qa.VECTOR
    for p, expected in DOTS.get(case, {}).items():
        dots = np.array(v["anchorCentersXYwhMm"][p])
        assert qa.delta(dots[:, :2], mm(case, expected)) < qa.VECTOR and np.max(abs(dots[:, 2:]-.64)) < qa.VECTOR
    if case == LEGACY:
        assert {p: len(a) for p, a in v["legacyOpenCubicsMm"].items()} == {"blue": 5, "violet": 5}
        for p, arcs in v["legacyOpenCubicsMm"].items():
            a = np.array(arcs)
            assert np.max(abs(a[:, 0, 0]-a[:, -1, 0])) < .002 and np.min(a[:, -1, 1]-a[:, 0, 1]) > 6.9
            bend = (a[:, 1, 0]-a[:, 0, 0])*(1 if p == "blue" else -1)
            assert np.min(bend)>1 and np.min(np.diff(a[:, 0, 0]))>1.7


def check(v, ink, ref, native, case):
    d = {"page": qa.delta(v["pageMm"], ref["pageMm"])}
    for p in ref["straightSegmentsXYpenMm"]:
        d[p+" body/leads/pen"] = straight_error(v["straightSegmentsXYpenMm"].get(p), ref["straightSegmentsXYpenMm"][p])
    for p, dots in ref["anchorCentersXYwhMm"].items():
        d[p+" anchors"] = qa.delta(v["anchorCentersXYwhMm"].get(p, []), dots)
    for p, arcs in ref["legacyOpenCubicsMm"].items():
        d[p+" five open cubic control points"] = qa.delta(v["legacyOpenCubicsMm"].get(p, []), arcs)
    paint = {p: distance(a, native[p]) for p, a in ink.items()}
    fail = [k for k, val in d.items() if val is None or val>qa.VECTOR]
    for p, val in paint.items():
        label = p in ("magenta", "box text") or (case == RF and p == "blue")
        if val is None or val>(qa.TEXT if label else qa.PAINT): fail.append(p+" ink")
    return {"maxVectorMm": d, "maxNearestInkMm": paint, "failures": fail}


def read_ink(path, case):
    pixels = colored_pixels(path, PENS[case].split())
    # An overpainted magenta glyph/teal dot can resemble violet. Only count a pen
    # if the RGB value is consistent with its antialiasing over white (3 levels).
    a = np.asarray(qa.white_rgb(path), dtype=float)
    for p, pts in pixels.items():
        i = (pts/qa.PX_MM).astype(int)
        darkness = 255-a[i[:, 1], i[:, 0]]
        basis = 255-np.array(qa.RGB[p])
        alpha = (darkness @ basis)/(basis @ basis)
        pixels[p] = pts[np.max(abs(darkness-alpha[:, None]*basis), axis=1) <= 3]
    if case == RF:
        a = pixels["black"]; mask = np.zeros(len(a), dtype=bool)
        for center in [(44, -5), (24, -30)]:
            mask |= (abs(a-mm(case, center)) < [5.6, 3]).all(axis=1)
        pixels["box text"], pixels["black"] = a[mask], a[~mask]
    return pixels


def signed(a, b, dst):
    a, b = qa.white_rgb(a), qa.white_rgb(b)
    overlay(a, b).save(dst)
    aa, bb = raster_pair(a, b)
    diff = aa.min(axis=2).astype(float)-bb.min(axis=2)
    return {"referenceExcessMm2": round(float(np.maximum(-diff, 0).sum()/255*qa.PX_MM**2), 5),
            "observedExcessMm2": round(float(np.maximum(diff, 0).sum()/255*qa.PX_MM**2), 5),
            "changedRgbPixels": int((aa != bb).any(axis=2).sum())}


def label_boxes(case, ink):
    if case not in (LABEL, LEGACY): return {}
    a = ink["magenta"]
    names, xs = (["Tx", "Rx", "A"], [0, 60, 90]) if case == LABEL else (["A", "T", "R"], [0, 15, 54])
    positions = mm(case, [(x, 0) for x in xs])[:, 0]
    cells = np.r_[-np.inf, (positions[:-1]+positions[1:])/2, np.inf]
    return {n: qa.box(a[(a[:, 0]>l) & (a[:, 0]<r)]) for n, l, r in zip(names, cells, cells[1:])}


def run(stage):
    read, sha = qa.read_json, qa.sha
    frozen, base = stage.name == "frozen", stage.parent/"frozen"
    cap, old = read(stage/"capture.json"), read(base/"capture.json")
    catalog, summary = HERE/"catalog", read(stage/"summary.json")
    assert old["revision"] == BASE and cap["revision"] == (BASE if frozen else "after")
    if not frozen: assert read(base/"measurements.json")["expectedStageOutcomeVerified"]
    assert cap["summarySha256"] == sha(stage/"summary.json") and summary["gate"]["accepted"]
    assert summary["nativeLatexEngine"] == summary["tikztosvgEngine"] == "pdflatex" and summary["comparisonGridMode"] == "none"
    assert cap["dpi"] == old["dpi"] == qa.DPI and cap["browser"] == old["browser"] and not (cap["errors"] or cap["badRequests"])
    for k in ("fontsSha256", "externalFontInventorySha256"): assert cap["environment"][k] == old["environment"][k]
    assert [r["id"] for r in cap["rows"]] == list(PENS) == read(catalog/"milestone-1.json")["caseIds"]
    (stage/"capture/rsvg").mkdir(exist_ok=True)
    (stage/"signed").mkdir(exist_ok=True)
    originals = stage.parent/"native-originals"
    originals.mkdir(exist_ok=True)
    pages, cases, ok = {}, {}, True
    for row, orig in zip(cap["rows"], old["rows"]):
        case = row["id"]
        e = next(e for e in summary["cases"] if e["id"] == case)
        prov = e["referenceProvenance"]
        assert e["referenceKind"] == "tikztosvg" and e["tikztosvgPngStatus"] == e["mactexPngStatus"] == "rendered"
        assert prov["independentNumerics"] and prov["tools"]["kind"] == "local-tools"
        assert not prov["transformations"]
        assert e["fingerprints"]["environment"] == cap["environment"] and e["fingerprints"]["manifestSha256"] == sha(catalog/"manifest.json")
        assert case == orig["id"] and row["sourceSha256"] == orig["sourceSha256"] == sha(catalog/row["source"]) == sha(stage/".mactex-work"/case/"reference.tex")
        assert row["editorRenderClicked"] and row["previousSvgDetached"] and row["originalPdfInputMatchesSource"] and row["suggestedDownload"] == case+".svg"
        paths, v, pixels = {}, {}, {}
        for k in ("pdf", "rsvg", "live", "download"):
            key = "tikztosvg" if k == "rsvg" else k
            p, f = row["panels"][key], "pdf" if k == "pdf" else "svg"
            file, img = stage/p[f+"File"], stage/p["file"]
            assert sha(file) == p[f+"Sha256"] and sha(img) == p["sha256"]
            if k == "pdf": assert p["sha256"] == orig["panels"][key]["sha256"]
            if k == "rsvg":
                assert p["svgSha256"] == orig["panels"][key]["svgSha256"]
                img = stage/"capture/rsvg"/(case+".png")
                subprocess.run(["rsvg-convert", "-b", "white", "-d", str(qa.DPI), "-p", str(qa.DPI), "-o", img, file], check=True)
                assert sha(img) == sha(base/"capture/rsvg"/img.name)
            paths[k], v[k], pixels[k] = img, vectors(file, case), read_ink(img, case)
        controls(case, v["pdf"])
        # Compile the canonical file directly, independently of the strict harness.
        if frozen:
            subprocess.run(["pdflatex", "-no-shell-escape", "-halt-on-error", "-interaction=batchmode",
                            "-output-directory="+str(originals), (catalog/row["source"]).resolve()], check=True, stdout=subprocess.DEVNULL)
            subprocess.run(["pdftocairo", "-png", "-r", str(qa.DPI), "-singlefile", originals/(case+".pdf"), originals/case], check=True)
        assert sha(originals/(case+".png")) == sha(paths["pdf"])
        assert vectors(originals/(case+".pdf"), case) == v["pdf"]
        # This independently rendered native SVG went through the exact same standalone
        # browser screenshot path as the actual download. No pixel grids are registered.
        strict = row["panels"]["tikztosvg"]
        assert sha(stage/strict["file"]) == strict["sha256"] == orig["panels"]["tikztosvg"]["sha256"]
        native_chrome = read_ink(stage/strict["file"], case)
        native_waves, native_analytic = wave_witness(case, native_chrome)
        boxes = label_boxes(case, pixels["pdf"])
        if case == LABEL:
            assert boxes["Tx"][2] < mm(case, (0,0))[0]-3.5 and boxes["Rx"][0] > mm(case, (60,0))[0]+3.5
            assert boxes["A"][0] > mm(case, (90,0))[0]+2.8
        diff = {}
        for label, a, b in [("pdf-strict", paths["pdf"], paths["rsvg"]), ("render-download", paths["live"], paths["download"])]:
            diff[label] = signed(a, b, stage/"signed"/(case+"-"+label+".png"))
        panels = {}
        for k in paths:
            waves, fails = wave_witness(case, pixels[k], native_waves if k == "download" else None)
            vs = {ref: check(v[k], pixels[k], v[ref], pixels[ref], case) for ref in ("pdf", "rsvg")}
            fontinfo = row["panels"][k]["fonts"] if k in ("live", "download") else None
            if fontinfo is not None:
                expected = {"TikZKit"+f for f in v["pdf"]["pdfFonts"]}
                if not expected <= set(fontinfo["loaded"]) or expected != set(fontinfo["textFamilies"]):
                    fails.append("font family/load")
            actual_boxes = label_boxes(case, pixels[k])
            for n, box in boxes.items():
                err = qa.delta(actual_boxes[n], box)
                if err is None or err > qa.TEXT: fails.append(n+" glyph bounds")
            fails = sorted(set(fails+[f for comparison in vs.values() for f in comparison["failures"]]))
            panels[k] = {"vectors": v[k], "inkBoxMm": {p: qa.box(a) for p, a in pixels[k].items()},
                         "inkPixelCounts": {p: len(a) for p, a in pixels[k].items()}, "waves": waves, "labelInkMm": actual_boxes,
                         "browserFonts": fontinfo, "vs": vs, "failures": fails}
            if frozen and k in ("live", "download"):
                # The archived renderer had silent generic-node fallbacks, even where the page/wire was correct.
                ok &= bool(fails) and (case != BARE or all(not len(pixels[k][p]) for p in ("red", "blue", "teal", "violet")))
                if case in (TX, RX): ok &= "page" in fails and not len(pixels[k]["red"])
            else:
                ok &= not fails
            if not frozen and k in ("live", "download"):
                previous = base/orig["panels"][k]["file"]
                assert sha(previous) == orig["panels"][k]["sha256"]
                diff["frozen-"+k] = signed(previous, paths[k], stage/"signed"/(case+"-frozen-"+k+".png"))
        ok &= not (row["diagnostics"] or row["exportDiagnostics"])
        print(case, " | ".join(k+": "+(", ".join(p["failures"]) or "PASS") for k, p in panels.items()), flush=True)
        cases[case] = {"sourceSha256": row["sourceSha256"], "diagnostics": row["diagnostics"],
                       "exportDiagnostics": row["exportDiagnostics"], "signed": diff, "panels": panels,
                       "nativeStandaloneChrome": {"file": strict["file"], "waves": native_waves, "rawAnalyticFailures": native_analytic,
                       "intrinsicCssPx": strict["intrinsicCssPx"], "downloadCssPx": row["panels"]["download"]["intrinsicCssPx"],
                       "devicePixelMm": qa.PX_MM}}
        pages[case] = paths
    result = {"revision": cap["revision"], "environment": cap["environment"], "browser": cap["browser"], "dpi": qa.DPI,
              "errors": cap["errors"], "badRequests": cap["badRequests"], "limitsMm": {"vectors": qa.VECTOR, "ink": qa.PAINT,
              "text": qa.TEXT, "waveCrossings": .12, "standaloneLegacyCrossingsVsNativeChrome": qa.PX_MM, "clippedTips": .16, "inkOutsideClip": .10},
              "cases": cases, "expectedStageOutcomeVerified": bool(ok)}
    (stage/"measurements.json").write_text(json.dumps(result, indent=2)+"\n")
    qa.write_sheets(stage, pages)
    native_diff_column(stage, pages)
    if not frozen: frozen_to_after(stage, pages)
    return ok


if __name__ == "__main__":
    sys.exit(0 if run(Path(sys.argv[1]).resolve()) else 1)
