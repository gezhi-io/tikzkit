#!/bin/bash
set -euo pipefail
f=$(cd "$(dirname "$0")" && pwd -P)
repo=$(cd "$f/../../.." && pwd -P)
qa=${2:-"$repo/outputs/qa/2026-12-03-edge-origins"}
name=${1:?usage: bash replay.sh frozen|after[-attempt] [absolute QA root]}
[[ $qa = /* && $name != */* && ! -e "$qa/$name" ]] || { echo "Expected a fresh absolute stage." >&2; exit 2; }
export PATH="/Library/TeX/texbin:$PATH" SOURCE_DATE_EPOCH=1795730400
for cmd in pdflatex tikztosvg; do [[ $(command -v "$cmd") = "/Library/TeX/texbin/$cmd" ]]; done
command -v rsvg-convert pdftocairo >/dev/null
for p in "${PW:-}" "$repo/node_modules/playwright/index.mjs" "$HOME"/.npm/_npx/*/node_modules/playwright/index.mjs; do
  if [[ -f $p ]]; then PW=$p; break; fi
done
[[ -f ${PW:-} ]] || { echo "Set PW to a local Playwright index.mjs." >&2; exit 2; }
tree=$(mktemp -d "${TMPDIR:-/tmp}/tikzkit-edge-origins.XXXXXX")
tree=$(cd "$tree" && pwd -P)
trap 'rm -rf "$tree"' EXIT
driver=test/fixtures/native-positioning-targets/capture.mjs
parts=(bin src web scripts package.json package-lock.json "$driver")
case $name in
  frozen) rev=4a07fad6579d9597b55de942f8a2fdd25f959f2f
    git -C "$repo" archive "$rev" "${parts[@]}" | tar -x -C "$tree"
    cmp "$tree/package-lock.json" "$repo/package-lock.json" ;;
  after|after-*) rev=after; [[ -s "$qa/frozen/capture.json" ]]
    tar -C "$repo" -cf - "${parts[@]}" | tar -x -C "$tree" ;;
  *) exit 2 ;;
esac
cp -R "$repo/node_modules" "$tree/"
mkdir -p "$qa"; mkdir "$qa/$name"
node "$tree/scripts/render-example-fixtures.js" --fixtures "$f" --output "$qa/$name" \
  --native-reference --native-latex-engine pdflatex --strict-tikztosvg \
  --tikztosvg-engine pdflatex --math-renderer svg-text --no-comparison-grid
TIKZKIT_QA_RERENDER=1 node "$tree/$driver" "$tree" "$qa/$name" "$PW" "$rev"
python3 -B "$f/check_origins.py" "$qa/$name"
