#!/bin/bash
# Separate phases also allow a failed browser launch to be retried without recreating the baseline.
set -euo pipefail
f=$(cd "$(dirname "$0")" && pwd -P)
repo=$(cd "$f/../../.." && pwd -P)
name=${1:?usage: bash replay.sh frozen|after[-name] [absolute QA root] [all|prepare|browser|measure]}
qa=${2:-"$repo/outputs/qa/2026-12-03-circuitikz-antennas"}
phase=${3:-all}
[[ $qa = /* && $name =~ ^(frozen|after(-[a-zA-Z0-9-]+)?)$ && $phase =~ ^(all|prepare|browser|measure)$ ]]
export PATH="/Library/TeX/texbin:$PATH" SOURCE_DATE_EPOCH=1795730400 COPYFILE_DISABLE=1 PYTHONDONTWRITEBYTECODE=1
for c in pdflatex tikztosvg; do [[ $(command -v "$c") = "/Library/TeX/texbin/$c" ]]; done
command -v rsvg-convert pdftocairo >/dev/null
py=
while IFS= read -r p; do
  if "$p" -B -c 'import fitz,numpy,PIL,scipy' 2>/dev/null; then py=$p; break; fi
done < <(type -ap python3)
[[ -n $py ]] || { echo "Python needs PyMuPDF, NumPy, Pillow and SciPy." >&2; exit 2; }
for p in "${PW:-}" "$repo/node_modules/playwright/index.mjs" "$HOME"/.npm/_npx/*/node_modules/playwright/index.mjs; do
  if [[ -f $p ]]; then PW=$p; break; fi
done
[[ -f ${PW:-} ]] || { echo "Set PW to an installed playwright/index.mjs." >&2; exit 2; }
root="$qa/$name"; t="$qa/runtime-$name"
rev=after
if [[ $name = frozen ]]; then rev=f5470f3004736ea0bc71d966d8c95e99e50c2df2; fi
driver=test/fixtures/native-positioning-targets/capture.mjs
parts=(bin src web scripts package.json package-lock.json "$driver")
if [[ $phase = all || $phase = prepare ]]; then
  [[ ! -e $root && ! -e $t ]] || { echo "Use a fresh QA stage for prepare." >&2; exit 2; }
  mkdir -p "$qa"; mkdir "$t" "$root"
  if [[ $name = frozen ]]; then
    if [[ -n ${FROZEN_ARCHIVE:-} ]]; then
      archive=$FROZEN_ARCHIVE
      [[ $(shasum -a 256 "$archive" | cut -d' ' -f1) = 37db22ba0bb38e4c71e346f5c493f3c0d0ea36e2055077e6cc7ee73b90a033c9 ]]
    else
      archive="$root/runtime.tar"
      git -C "$repo" archive --format=tar --output="$archive" "$rev" -- "${parts[@]}"
    fi
    [[ $(git get-tar-commit-id < "$archive") = "$rev" ]]
    tar -xf "$archive" -C "$t"
    "$py" -B "$f/native.py" "$qa/manual-originals"
  else
    [[ -s "$qa/frozen/measurements.json" ]]
    tar -C "$repo" -cf - "${parts[@]}" | tar -x -C "$t"
  fi
  cmp "$t/package-lock.json" "$repo/package-lock.json"
  cp -R "$repo/node_modules" "$t/"
  node "$t/scripts/render-example-fixtures.js" --fixtures "$f/catalog" --output "$root" --native-reference \
    --native-latex-engine pdflatex --strict-tikztosvg --tikztosvg-engine pdflatex --no-comparison-grid --math-renderer svg-text
fi
if [[ $phase = all || $phase = browser ]]; then
  TIKZKIT_QA_RERENDER=1 node "$t/$driver" "$t" "$root" "$PW" "$rev"
fi
if [[ $phase = all || $phase = measure ]]; then
  node "$f/runtime.mjs" "$repo" "$t" "$root" "$rev"
  "$py" -B "$f/antennas.py" "$root"
fi
