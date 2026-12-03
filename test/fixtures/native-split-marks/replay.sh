#!/bin/bash
set -euo pipefail
f=$(cd "$(dirname "$0")" && pwd -P); repo=$(cd "$f/../../.." && pwd -P)
name=${1:?usage: bash replay.sh frozen|after[-name] [absolute QA root] [all|prepare|browser|measure]}
qa=${2:-"$repo/outputs/qa/2026-12-03-split-marks"}; phase=${3:-all}
[[ $qa = /* && $name =~ ^(frozen|after(-[a-zA-Z0-9-]+)?)$ && $phase =~ ^(all|prepare|browser|measure)$ ]]
export PATH="/Library/TeX/texbin:$PATH" SOURCE_DATE_EPOCH=1795730400 COPYFILE_DISABLE=1 PYTHONDONTWRITEBYTECODE=1
for c in pdflatex tikztosvg; do [[ $(command -v "$c") = "/Library/TeX/texbin/$c" ]]; done
command -v pdftocairo rsvg-convert >/dev/null
py=
while IFS= read -r p; do
  if "$p" -B -c 'import fitz,numpy,PIL,scipy' 2>/dev/null; then py=$p; break; fi
done < <(type -ap python3)
[[ -n $py ]] || { echo "Install PyMuPDF, NumPy, Pillow and SciPy for physical measurements." >&2; exit 2; }
for p in "${PW:-}" "$repo/node_modules/playwright/index.mjs" "$HOME"/.npm/_npx/*/node_modules/playwright/index.mjs; do
  if [[ -f $p ]]; then PW=$p; break; fi
done
[[ -f ${PW:-} ]] || { echo "Set PW to an installed playwright/index.mjs." >&2; exit 2; }
rev=after; [[ $name != frozen ]] || rev=912867b99ae74e563c65107c6cee275b6031dbb6
t="$qa/runtime-$name"; stage="$qa/$name"; driver=test/fixtures/native-positioning-targets/capture.mjs
parts=(bin src web scripts package.json package-lock.json "$driver")
if [[ $phase = all || $phase = prepare ]]; then
  mkdir -p "$qa"; mkdir "$t" "$stage"
  if [[ $name = frozen ]]; then
    a="$qa/frozen-runtime.tar"
    if [[ ! -e $a ]]; then git -C "$repo" archive --format=tar --output="$a" "$rev" -- "${parts[@]}"; fi
    [[ $(git get-tar-commit-id < "$a") = "$rev" && $(shasum -a 256 "$a" | cut -d' ' -f1) = ee59650231e69cd7b0bf2989be34e056f2b2e29bd795d94bc377594cef8b857d ]]
    tar -xf "$a" -C "$t"
    mkdir "$qa/native-originals"
    while IFS=$'\t' read -r id src; do
      pdflatex -no-shell-escape -halt-on-error -interaction=batchmode -jobname="$id" -output-directory="$qa/native-originals" "$f/catalog/$src"
      pdftocairo -png -r 384 -singlefile "$qa/native-originals/$id.pdf" "$qa/native-originals/$id"
    done < <(node -e 'for(const e of require(process.argv[1]).cases) console.log(e.id+"\t"+e.source)' "$f/catalog/manifest.json")
  else
    [[ -s "$qa/frozen/summary.json" ]]
    tar -C "$repo" -cf - "${parts[@]}" | tar -xf - -C "$t"
  fi
  cmp "$repo/package-lock.json" "$t/package-lock.json"; cp -R "$repo/node_modules" "$t/"
  node "$t/scripts/render-example-fixtures.js" --fixtures "$f/catalog" --output "$stage" --native-reference \
    --native-latex-engine pdflatex --strict-tikztosvg --tikztosvg-engine pdflatex --no-comparison-grid --math-renderer svg-text
fi
if [[ $phase = all || $phase = browser ]]; then
  TIKZKIT_QA_RERENDER=1 node "$t/$driver" "$t" "$stage" "$PW" "$rev"
fi
if [[ $phase = all || $phase = measure ]]; then
  if [[ $rev = after ]]; then node "$f/../native-antennas/runtime.mjs" "$repo" "$t" "$stage" after; fi
  "$py" -B "$f/proof.py" "$stage"
fi
