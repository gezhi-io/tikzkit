#!/bin/bash
set -euo pipefail
f=$(cd "$(dirname "$0")" && pwd -P); repo=$(cd "$f/../../.." && pwd -P)
name=${1:?usage: bash replay.sh frozen|after[-name] [absolute QA directory] [all|prepare|browser|measure]}
qa=${2:-"$repo/outputs/qa/2026-12-03-rf-waves/acceptance"}; phase=${3:-all}
[[ $qa = /* && $name =~ ^(frozen|after(-[a-zA-Z0-9-]+)?)$ && $phase =~ ^(all|prepare|browser|measure)$ ]]
export PATH="/Library/TeX/texbin:$PATH" SOURCE_DATE_EPOCH=1795730400 COPYFILE_DISABLE=1 PYTHONDONTWRITEBYTECODE=1
for c in pdflatex tikztosvg; do [[ $(command -v "$c") = "/Library/TeX/texbin/$c" ]]; done
command -v pdftocairo rsvg-convert >/dev/null
py=
while IFS= read -r p; do
  if "$p" -B -c 'import fitz,numpy,PIL,scipy' 2>/dev/null; then py=$p; break; fi
done < <(type -ap python3)
[[ -n $py ]] || { echo "Python needs PyMuPDF, NumPy, Pillow and SciPy." >&2; exit 2; }
for p in "${PW:-}" "$repo/node_modules/playwright/index.mjs" "$HOME"/.npm/_npx/*/node_modules/playwright/index.mjs; do
  if [[ -f $p ]]; then PW=$p; break; fi
done
[[ -f ${PW:-} ]] || { echo "Set PW to an installed playwright/index.mjs." >&2; exit 2; }
t="$qa/runtime-$name"; stage="$qa/$name"; rev=after
driver=test/fixtures/native-positioning-targets/capture.mjs
parts=(bin src web scripts package.json package-lock.json "$driver")
if [[ $name = frozen ]]; then rev=34925b5d8db3ed2d0438f32a085a0337b4e5e873; fi
if [[ $phase = all || $phase = prepare ]]; then
  mkdir -p "$qa"; mkdir "$t" "$stage"
  if [[ $name = frozen ]]; then
    a="$qa/frozen-runtime.tar"
    if [[ ! -e $a ]]; then git -C "$repo" archive --format=tar --output="$a" "$rev" -- "${parts[@]}"; fi
    [[ $(git get-tar-commit-id < "$a") = "$rev" && $(shasum -a 256 "$a" | cut -d' ' -f1) = fa6417ed8e3c0d729e012da09e57eaa789c891a16e7bb4e1f54e2853f59f9ac4 ]]
    tar -xf "$a" -C "$t"
    originals="$qa/native-originals"; mkdir "$originals"
    for src in "$f"/*.tex; do
      id=$(basename "$src" .tex)
      pdflatex -no-shell-escape -halt-on-error -interaction=batchmode -output-directory="$originals" "$src"
      pdftocairo -png -r 384 -singlefile "$originals/$id.pdf" "$originals/$id"
    done
    pdflatex -no-shell-escape -halt-on-error -interaction=batchmode -output-directory="$originals" "$f/control/audio-anchors.tex"
    pdftocairo -png -r 384 -singlefile "$originals/audio-anchors.pdf" "$originals/audio-anchors"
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
