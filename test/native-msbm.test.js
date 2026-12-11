import assert from "node:assert/strict";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { layoutNativeMath } from "../src/tex/mathBox.js";
import { nativeMathGroups } from "./helpers/native-math-svg.js";

const caps10 = "TikZKitMath_AMSCaps";
const caps7 = "TikZKitMSBM7";
const caps5 = "TikZKitMSBM5";

// \wd, \ht, \dp of standalone math hboxes in MacTeX article + amssymb.
function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 0.0003, `${actual} != ${expected}pt`);
}
function assertDimensions(box, [width, height, depth]) {
  assert.ok(box);
  close(box.width, width);
  close(box.height, height);
  close(box.depth, depth);
}

test("MSBM capitals select the umsb.fd design at the current math size", () => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (const [size, face, dimensions] of [
    [5, caps5, [16.94397, 3.44444, 0.80891]],
    [6, caps7, [20.33311, 4.13333, 0.99998]],
    [7, caps7, [23.72197, 4.82222, 1.16664]],
    [8, caps10, [27.11118, 5.51111, 1.33333]],
    [10, caps10, [33.88896, 6.88889, 1.66666]]
  ]) {
    const options = { fontSizePt: size };
    const box = layoutNativeMath(`\\mathbb{${alphabet}}`, options);
    assert.equal(box.items.map(i => i.text).join(""), alphabet);
    assert.ok(box.items.every(i => i.family === face && i.size === size));
    assertDimensions(layoutNativeMath(String.raw`\mathbb{ARJQZ}`, options), dimensions);
  }
  for (const text of ["a", "0", "Ra"]) {
    assert.equal(layoutNativeMath(`x+\\mathbb{${text}}`), null);
  }
});

test("convolution caption and Huge title match native boxes and superscript baselines", () => {
  for (const [tex, size, scriptSize, digitFace, timesFace, rise, dimensions] of [
    [String.raw`F\in\mathbb{R}^{3\times3}`, 12, 8, "TikZKitCMR8", "TikZKitCMSY8",
      4.35471, [48.18272, 9.51027, 0.46916]],
    [String.raw`I\in\mathbb{R}^{7\times7}`, 24.88, 20.74, "TikZKitCMR17", "TikZKitCMSY10",
      9.02876, [96.733, 22.39798, 0.97275]]
  ]) {
    const box = layoutNativeMath(tex, { fontSizePt: size, mathExtension: "ams" });
    assertDimensions(box, dimensions);
    assert.deepEqual(box.items.map(i => i.family), [
      "TikZKitCMMI12", "TikZKitCMSY10", caps10, digitFace, timesFace, digitFace
    ]);
    for (const [index, i] of box.items.entries()) {
      assert.equal(i.size, index < 3 ? size : scriptSize);
      close(i.y, index < 3 ? 0 : -rise);
    }
  }
});

test("MSBM keeps the regular face in bold math and acts as a character under an accent", () => {
  const bold = layoutNativeMath(String.raw`\mathbb{A}^{\mathbb{R}}`, { mathVersion: "bold" });
  assertDimensions(bold, [12.77773, 8.45114, 0]);
  assert.deepEqual(bold.items.map(i => [i.family, i.weight]), [[caps10, 400], [caps7, 400]]);
  assertDimensions(layoutNativeMath(String.raw`\hat{\mathbb{R}}^2`), [11.70836, 9.52779, 0]);
});

test("both SVG modes package and paint the three MSBM optical faces for nested scripts", () => {
  const source = String.raw`\node {$\mathbb{R}^{\mathbb{R}^{\mathbb{R}}}$};`;
  for (const options of [{}, { mathRenderer: "svg-text" }]) {
    const { svg, diagnostics } = tikzToSvg(source, { ...options, fontUrlPrefix: "/fonts" });
    assert.deepEqual(diagnostics, []);
    const [group] = nativeMathGroups(svg);
    assert.equal(group.text, "RRR");
    assert.deepEqual(group.glyphs.map(i => [i.family, i.size]), [[caps10, 10], [caps7, 7], [caps5, 5]]);
    for (const i of group.glyphs) assert.ok(svg.includes(`url('/fonts/${i.family}-Regular.woff')`));
    assert.ok(!svg.includes("<foreignObject"));
  }
});
