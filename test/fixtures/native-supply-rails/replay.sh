#!/bin/bash
set -euo pipefail
f=$(cd "$(dirname "$0")" && pwd -P)
repo=$(cd "$f/../../.." && pwd -P)
name=${1:?usage: bash replay.sh frozen|after[-name] [absolute QA root]}
qa=${2:-"$repo/outputs/qa/2026-12-03-supply-rails"}
[[ $qa = /* && $name != */* && ! -e "$qa/$name" ]] || { echo "Expected a fresh absolute stage." >&2; exit 2; }
export PATH="/Library/TeX/texbin:$PATH" SOURCE_DATE_EPOCH=1795730400
for cmd in pdflatex tikztosvg; do [[ $(command -v "$cmd") = "/Library/TeX/texbin/$cmd" ]]; done
command -v rsvg-convert pdftocairo >/dev/null
for p in "${PW:-}" "$repo/node_modules/playwright/index.mjs" "$HOME"/.npm/_npx/*/node_modules/playwright/index.mjs; do
  if [[ -f $p ]]; then PW=$p; break; fi
done
[[ -f ${PW:-} ]] || { echo "Set PW to the installed Playwright index.mjs." >&2; exit 2; }
t=$(mktemp -d "${TMPDIR:-/tmp}/tikzkit-supply-rails.XXXXXX")
t=$(cd "$t" && pwd -P)
trap 'rm -rf "$t"' EXIT
driver=test/fixtures/native-positioning-targets/capture.mjs
parts=(bin src web scripts package.json package-lock.json "$driver")
case $name in
  frozen) rev=5a40a5ff439f85b25ccc6e35817aa454f6f96020
    git -C "$repo" archive "$rev" "${parts[@]}" | tar -x -C "$t"
    cmp "$t/package-lock.json" "$repo/package-lock.json" ;;
  after|after-*) rev=after; [[ -s "$qa/frozen/capture.json" ]]
    tar -C "$repo" -cf - "${parts[@]}" | tar -x -C "$t" ;;
  *) exit 2 ;;
esac
cp -R "$repo/node_modules" "$t/"
mkdir -p "$qa"; mkdir "$qa/$name"
if [[ $name = frozen ]]; then
  # Ask the installed PGF what each node key actually resolves to, independent of the renderer.
  pdflatex -no-shell-escape -halt-on-error -interaction=batchmode -jobname=shape-lookup -output-directory="$qa/frozen" \
    '\documentclass{article}\usepackage{circuitikz}\begin{document}\setbox0=\hbox{\begin{circuitikz}\foreach \k in {vcc,vee,vdd,vss}{\node[\k](sample){};\typeout{SUPPLYKEY \k: declared=\ifcsname pgf@sh@s@\k\endcsname yes\else no\fi; resolves=\csname pgf@sh@ns@sample\endcsname}}\end{circuitikz}}\end{document}'
fi
catdir="$f/catalog"
if [[ $name = after-legacy || $name = after-triangle-first ]]; then
  catdir="$qa/$name/inputs/catalog"; mkdir -p "$catdir"
  node --input-type=module -e 'import fs from "node:fs";import path from "node:path";const [src,out,name]=process.argv.slice(1);
    const m=JSON.parse(fs.readFileSync(src+"/manifest.json"));m.cases=m.cases.filter(c=>(c.id==="triangle-returns")===(name==="after-triangle-first"));
    for(const c of m.cases) fs.copyFileSync(path.resolve(src,c.source),path.resolve(out,c.source));
    for(const [f,v] of Object.entries({"manifest.json":m,"milestone-1.json":{sourceManifest:"manifest.json",caseIds:m.cases.map(c=>c.id)}}))
      fs.writeFileSync(out+"/"+f,JSON.stringify(v,null,2)+"\n");' "$f/catalog" "$catdir" "$name"
fi
node "$t/scripts/render-example-fixtures.js" --fixtures "$catdir" --output "$qa/$name" --native-reference \
  --native-latex-engine pdflatex --strict-tikztosvg --tikztosvg-engine pdflatex --no-comparison-grid --math-renderer svg-text
TIKZKIT_QA_RERENDER=1 node "$t/$driver" "$t" "$qa/$name" "$PW" "$rev"
python3 -B "$f/rails.py" "$qa/$name"
