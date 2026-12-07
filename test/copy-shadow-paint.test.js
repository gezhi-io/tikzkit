import assert from "node:assert/strict";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";

// tikz.code.tex sets /ca and /CA independently, even in a shadow preaction.
for (const [options, fill, stroke] of [
  ["opacity=.5", .5, .5],
  ["opacity=.5,draw opacity=.2", .5, .2],
  ["fill opacity=.1,opacity=.5", .5, .5]
]) {
  test(`copy shadow gives the fill and outline their own alpha: ${options}`, () => {
    const { svg, diagnostics } = tikzToSvg(String.raw`\usetikzlibrary{shadows}
      \begin{tikzpicture}\filldraw[copy shadow={${options}},fill=blue!20,draw=blue]
        (0,0) rectangle (2,1);\end{tikzpicture}`);
    assert.deepEqual(diagnostics, []);
    const path = svg.match(/class="tikz-path-shadow"[^>]*>(<path[^>]+>)/)?.[1];
    assert.ok(path);
    assert.doesNotMatch(path, /\sopacity="/);
    assert.ok(path.includes(`fill-opacity="${fill}"`));
    assert.ok(path.includes(`stroke-opacity="${stroke}"`));
  });
}
