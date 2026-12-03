#!/bin/bash
set -euo pipefail
f=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$f/../../.." && pwd)
qa=${2:-"$repo/outputs/qa/2026-12-03-loop-routes"}
rev=3094c355d7dec75381f64505da369e05c1dfd5ea
driver=test/fixtures/native-positioning-targets/capture.mjs
parts=(bin src web scripts package.json package-lock.json "$driver")
phase=${1:-}
name=${3:-$phase}
[[ $qa = /* && $name != .* && $name != */* && ! -e "$qa/$name" ]] || { echo "Expected a fresh absolute stage." >&2; exit 2; }
export PATH="/Library/TeX/texbin:$PATH"
for cmd in pdflatex tikztosvg; do [[ $(command -v "$cmd") = /Library/TeX/texbin/"$cmd" ]]; done
command -v rsvg-convert pdftocairo >/dev/null
for p in "${PW:-}" "$repo/node_modules/playwright/index.mjs" "$HOME"/.npm/_npx/*/node_modules/playwright/index.mjs; do
  if [[ -f $p ]]; then PW=$p; break; fi
done
[[ -f ${PW:-} ]] || { echo "Set PW to an installed Playwright index.mjs." >&2; exit 2; }
tree=$(mktemp -d "${TMPDIR:-/tmp}/tikzkit-loop-routes.XXXXXX")
tree=$(cd "$tree" && pwd -P)
trap 'rm -rf "$tree"' EXIT
case $phase in
  frozen) [[ $name = frozen ]]
    git -C "$repo" archive "$rev" "${parts[@]}" | tar -x -C "$tree"
    cmp "$tree/package-lock.json" "$repo/package-lock.json" ;;
  after) [[ -s "$qa/frozen/measurements.json" && ( $name = after || $name = after-* ) ]]
    tar -C "$repo" -cf - "${parts[@]}" | tar -x -C "$tree"; rev=after ;;
  *) echo "usage: bash replay.sh frozen|after [absolute QA root [after-attempt]]" >&2; exit 2 ;;
esac
cp -R "$repo/node_modules" "$tree/"
export SOURCE_DATE_EPOCH=1795730400
mkdir -p "$qa"; mkdir "$qa/$name"
node "$tree/scripts/render-example-fixtures.js" --fixtures "$f" --output "$qa/$name" \
  --native-reference --native-latex-engine pdflatex --strict-tikztosvg \
  --tikztosvg-engine pdflatex --math-renderer svg-text --no-comparison-grid
TIKZKIT_QA_RERENDER=1 node "$tree/$driver" "$tree" "$qa/$name" "$PW" "$rev"
python3 -B "$f/measure.py" "$qa/$name"
