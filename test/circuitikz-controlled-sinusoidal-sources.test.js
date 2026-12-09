import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { tikzToSvg } from "../src/index.js";
const PLUS = "$+$", MINUS = "$\\vphantom{+}-$";

const SOURCE = readFileSync(
  new URL("./fixtures/examples/circuitikz/controlled-sinusoidal-sources.tex", import.meta.url),
  "utf8"
);

test("renders scaled circuitikz controlled sinusoidal sources", () => {
  const result = tikzToSvg(SOURCE, { margin: 0, mathRenderer: "svg-text" });
  const outlines = result.ir.items.filter((item) => item.subtype === "circuitikz-controlled-sinusoidal-source");
  const waves = result.ir.items.filter((item) => item.subtype === "circuitikz-controlled-sinusoidal-source-wave");
  const currentLabelArrow = result.ir.items.find((item) => item.subtype === "circuitikz-current-arrow");
  const currentInnerArrow = result.ir.items.find((item) => item.subtype === "circuitikz-controlled-current-source-arrow");
  const sourceLine = result.ir.items.find((item) => item.subtype === "circuitikz-controlled-voltage-source-line");

  assert.deepEqual(result.diagnostics, []);
  assert.equal(outlines.length, 3, "expected a diamond for every controlled sinusoidal source");
  assert.ok(outlines.every((item) => item.shape === "diamond"));
  assert.ok(outlines.every((item) => item.sourceKind === "sinusoidal"));
  assert.ok(outlines.every((item) => {
    const left = item.commands[0];
    const right = item.commands[2];
    return Math.hypot(right.x - left.x, right.y - left.y) > 1.15;
  }));
  assert.equal(waves.length, 3, "expected one waveform inside every controlled diamond");
  assert.ok(waves.every((item) => item.commands.filter((command) => command.type === "curveTo").length === 4));
  assert.ok(
    Math.abs(waves[0].style.lineWidth - outlines[0].style.lineWidth * 1.5) < 1e-9,
    "expected csources/symbol/thickness to affect the waveform only"
  );
  const [start, firstCurve, secondCurve, thirdCurve, fourthCurve] = waves[0].commands;
  const end = fourthCurve;
  const unit = {
    x: (end.x - start.x) / 4,
    y: (end.y - start.y) / 4
  };
  const lateral = {
    x: firstCurve.x - start.x - unit.x,
    y: firstCurve.y - start.y - unit.y
  };
  const point = (axisFactor, lateralFactor) => ({
    x: start.x + unit.x * axisFactor + lateral.x * lateralFactor,
    y: start.y + unit.y * axisFactor + lateral.y * lateralFactor
  });
  const closeTo = (actual, expected) => Math.hypot(actual.x - expected.x, actual.y - expected.y) < 1e-5;
  assert.ok(closeTo({ x: firstCurve.x1, y: firstCurve.y1 }, point(0.326, 0.512)));
  assert.ok(closeTo({ x: firstCurve.x2, y: firstCurve.y2 }, point(0.638, 1)));
  assert.ok(closeTo({ x: secondCurve.x1, y: secondCurve.y1 }, point(1.362, 1)));
  assert.ok(closeTo({ x: secondCurve.x2, y: secondCurve.y2 }, point(1.674, 0.512)));
  assert.ok(closeTo({ x: thirdCurve.x1, y: thirdCurve.y1 }, point(2.326, -0.512)));
  assert.ok(closeTo({ x: thirdCurve.x2, y: thirdCurve.y2 }, point(2.638, -1)));
  assert.ok(closeTo({ x: fourthCurve.x1, y: fourthCurve.y1 }, point(3.362, -1)));
  assert.ok(closeTo({ x: fourthCurve.x2, y: fourthCurve.y2 }, point(3.674, -0.512)));
  assert.ok(currentLabelArrow, "expected csI=$...$ to retain its external current annotation");
  assert.equal(currentInnerArrow, undefined, "controlled sinusoidal current sources contain a wave, not the plain-source arrow");
  assert.equal(sourceLine, undefined, "controlled sinusoidal voltage sources contain a wave, not the plain-source line");
  assert.ok(result.ir.items.some((item) => item.type === "textNode" && item.text === "$g v_x$"));
  const firstSourcePolarity = result.ir.items.filter((item) => item.type === "textNode" && [PLUS, MINUS].includes(item.text));
  assert.equal(firstSourcePolarity.length, 2, "expected external polarity markers for csV=$...$, but not l=$...$");
  assert.ok(firstSourcePolarity.some((item) => item.text === PLUS && item.x < 1.5 && item.y > 2));
  assert.ok(firstSourcePolarity.some((item) => item.text === MINUS && item.x > 1.5 && item.y > 2));
  assert.equal(
    result.ir.items.filter((item) => item.type === "textNode" && item.text === "$g i_x$").length,
    1,
    "expected csI=$...$ to render once beside its external arrow"
  );
  assert.ok(result.ir.items.some((item) => item.type === "textNode" && item.text === "$\\mu v_x$"));
});

test("places American polarity markers outside labelled sinusoidal voltage sources", () => {
  const result = tikzToSvg(String.raw`\begin{circuitikz}[american]
  \draw (0,0) to[sV=$V$] (3,0);
  \draw (0,2) to[csV=$U$] (3,2);
  \draw (0,4) to[csV<=$W$] (3,4);
\end{circuitikz}`, { mathRenderer: "svg-text" });
  const polarity = result.ir.items.filter((item) => item.type === "textNode" && [PLUS, MINUS].includes(item.text));
  const atHeight = (text, y) => polarity.find((item) => item.text === text && Math.abs(item.y - y) < 1);

  assert.deepEqual(result.diagnostics, []);
  assert.equal(polarity.length, 6);
  assert.ok(atHeight(PLUS, 0).x < 1.5, "forward sV puts + at the source input");
  assert.ok(atHeight(MINUS, 0).x > 1.5, "forward sV puts - at the source output");
  assert.ok(atHeight(PLUS, 2).x < 1.5, "forward csV keeps external polarity on its input");
  assert.ok(atHeight(PLUS, 4).x > 1.5, "csV< reverses the external polarity direction");
});

test("accepts circuitikz controlled sinusoidal source aliases", () => {
  const result = tikzToSvg(String.raw`\begin{circuitikz}
  \draw (0,0) to[cvsourcesin] (2,0);
  \draw (0,1) to[controlled vsourcesin] (2,1);
  \draw (0,2) to[cisourcesin] (2,2);
  \draw (0,3) to[controlled isourcesin] (2,3);
  \draw (0,4) to[controlled sinusoidal current source] (2,4);
  \draw (0,5) to[csV_>=$U$] (2,5);
  \draw (0,6) to[csI_<=$J$] (2,6);
\end{circuitikz}`, { mathRenderer: "svg-text" });

  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.ir.items.filter((item) => item.subtype === "circuitikz-controlled-sinusoidal-source").length, 7);
  assert.equal(result.ir.items.filter((item) => item.subtype === "circuitikz-controlled-sinusoidal-source-wave").length, 7);
  assert.ok(result.ir.items.some((item) => item.type === "textNode" && item.text === "$U$"));
  assert.ok(result.ir.items.some((item) => item.type === "textNode" && item.text === "$J$"));
});
