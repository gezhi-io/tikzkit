#!/bin/bash
set -euo pipefail
f=$(cd "$(dirname "$0")" && pwd -P); repo=$(cd "$f/../../.." && pwd -P)
name=${1:?usage: bash replay.sh frozen|after[-name] [absolute-output-root]}
qa=${2:-"$repo/outputs/qa/2026-12-03-domain-filters"}
[[ $qa = /* && $name != */* && ! -e "$qa/$name" ]]
export PATH="/Library/TeX/texbin:$PATH" SOURCE_DATE_EPOCH=1795730400
for p in pdflatex tikztosvg; do [[ $(command -v "$p") = "/Library/TeX/texbin/$p" ]]; done
command -v rsvg-convert pdftocairo >/dev/null
py=
while IFS= read -r p; do
  if "$p" -B -c 'import fitz, numpy, PIL, scipy' >/dev/null 2>&1; then py=$p; break; fi
done < <(type -ap python3)
[[ -n $py ]] || { echo "Python needs PyMuPDF, NumPy, Pillow and SciPy for physical QA." >&2; exit 2; }
for p in "${PW:-}" "$repo/node_modules/playwright/index.mjs" "$HOME"/.npm/_npx/*/node_modules/playwright/index.mjs; do
  if [[ -f $p ]]; then PW=$p; break; fi
done
[[ -f ${PW:-} ]] || { echo "Set PW to an existing Playwright index.mjs." >&2; exit 2; }
t=$(mktemp -d "${TMPDIR:-/tmp}/native-domain-filters.XXXXXX")
t=$(cd "$t" && pwd -P); trap 'rm -rf "$t"' EXIT
driver=test/fixtures/native-positioning-targets/capture.mjs
parts=(bin src web scripts package.json package-lock.json "$driver")
case $name in
  frozen) rev=adecd92c790111720a496e0ea98b05d03ef54859
    if [[ -n ${FROZEN_ARCHIVE:-} && -n ${FROZEN_TREE:-} ]]; then
      echo "Specify only one frozen input override." >&2; exit 2
    elif [[ -n ${FROZEN_ARCHIVE:-} ]]; then tar -xf "$FROZEN_ARCHIVE" -C "$t"
    elif [[ -n ${FROZEN_TREE:-} ]]; then tar -C "$FROZEN_TREE" --exclude .DS_Store -cf - "${parts[@]}" | tar -x -C "$t"
    else git -C "$repo" archive --format=tar "$rev" -- "${parts[@]}" | tar -x -C "$t"; fi
    "$py" -B "$f/pin.py" "$t"; cmp "$t/package-lock.json" "$repo/package-lock.json" ;;
  after|after-*) rev=after; [[ -s "$qa/frozen/measurements.json" ]]
    # The shared fingerprint includes every regular file under src, including Finder metadata.
    COPYFILE_DISABLE=1 tar -C "$repo" -cf - "${parts[@]}" | tar -x -C "$t" ;;
  *) exit 2 ;;
esac
cp -R "$repo/node_modules" "$t/"
mkdir -p "$qa"; mkdir "$qa/$name"
if [[ $name = frozen ]]; then
  originals="$qa/native-originals"; mkdir -p "$originals"
  for id in coordinates-scope tangent-jumps semilogy-table; do
    pdflatex -no-shell-escape -halt-on-error -interaction=batchmode -output-directory="$originals" "$f/$id.tex"
    pdftocairo -png -r 384 -singlefile "$originals/$id.pdf" "$originals/$id"
  done
fi
node "$t/scripts/render-example-fixtures.js" --fixtures "$f/catalog" --output "$qa/$name" --native-reference \
  --native-latex-engine pdflatex --strict-tikztosvg --tikztosvg-engine pdflatex --no-comparison-grid --math-renderer svg-text
TIKZKIT_QA_RERENDER=1 node "$t/$driver" "$t" "$qa/$name" "$PW" "$rev"
"$py" -B "$f/measure.py" "$qa/$name"
if [[ $rev = after ]]; then
  node --input-type=module -e 'import assert from "node:assert/strict"; import fs from "node:fs";
    import {pathToFileURL} from "node:url"; const [repo,stage]=process.argv.slice(1);
    const {fingerprintRenderEnvironment}=await import(pathToFileURL(repo+"/scripts/render-example-fixtures.js"));
    const captured=JSON.parse(fs.readFileSync(stage+"/capture.json")).environment;
    assert.deepEqual(captured,await fingerprintRenderEnvironment(),"Working tree changed during capture");
    console.log("Verified working-tree renderer SHA-256: "+captured.rendererSha256)' "$repo" "$qa/$name"
fi
