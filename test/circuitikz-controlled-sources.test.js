import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { tikzToSvg } from "../src/index.js";

const SOURCE = readFileSync(
  new URL("./fixtures/examples/circuitikz/controlled-sources.tex", import.meta.url),
  "utf8"
);

test("renders circuitikz controlled sources as scaled diamond symbols", () => {
  const result = tikzToSvg(SOURCE, { margin: 0, mathRenderer: "svg-text" });
  const controlled = result.ir.items.filter((item) => item.subtype?.startsWith("circuitikz-controlled-"));
  const diamonds = controlled.filter((item) => item.shape === "diamond");
  const americanVoltage = diamonds.find((item) => item.subtype === "circuitikz-controlled-voltage-source");
  const left = americanVoltage?.commands?.[0];
  const right = americanVoltage?.commands?.[2];

  assert.deepEqual(result.diagnostics, []);
  assert.equal(diamonds.length, 4);
  assert.equal(controlled.filter((item) => item.subtype === "circuitikz-controlled-voltage-source-line").length, 1);
  assert.equal(controlled.filter((item) => item.subtype === "circuitikz-controlled-current-source-line").length, 1);
  assert.equal(controlled.filter((item) => item.subtype === "circuitikz-controlled-current-source-arrow").length, 1);
  assert.ok(left && right, "expected controlled-voltage diamond path");
  assert.ok(Math.abs(right.y - left.y) > 1.15, `expected csources/scale=1.2 span, got ${JSON.stringify({ left, right })}`);
  assert.ok(result.ir.items.some((item) => item.type === "textNode" && item.text === "$+$" && item.x === 0 && item.y < 1.5));
  assert.ok(result.ir.items.some((item) => item.type === "textNode" && item.text === "$\\vphantom{+}-$" && item.x === 0 && item.y > 1.5));
  assert.equal(result.ir.items.filter((item) => item.subtype === "circuitikz-current-arrow").length, 1);

  const voltageLabel = result.ir.items.find((item) => item.type === "textNode" && item.text === "$g v_x$");
  const componentLabel = result.ir.items.find((item) => item.type === "textNode" && item.text === "$\\mu v_x$");
  const currentLabel = result.ir.items.find((item) => item.type === "textNode" && item.text === "$g i_x$");
  assert.ok(voltageLabel?.x < -0.7, `expected cV label outside the source, got ${JSON.stringify(voltageLabel)}`);
  assert.ok(componentLabel?.x < 4.3, `expected l= label outside the source, got ${JSON.stringify(componentLabel)}`);
  assert.ok(currentLabel?.y > 2, `expected cI value on the post-source current arrow, got ${JSON.stringify(currentLabel)}`);
});

test("matches Circuitikz's compact currarrow shape and current arrow scale", () => {
  const result = tikzToSvg(String.raw`
    \begin{circuitikz}[american, thick]
      \ctikzset{current arrow scale=8}
      \draw (0,0) to[cI] (0,3);
    \end{circuitikz}
  `, { margin: 0, mathRenderer: "svg-text" });
  const arrow = result.ir.items.find((item) => item.subtype === "circuitikz-controlled-current-source-arrow");
  const yValues = arrow?.commands?.filter((command) => Number.isFinite(command.y)).map((command) => command.y) || [];

  assert.deepEqual(result.diagnostics, []);
  assert.ok(arrow, "expected a controlled-source currarrow path");
  assert.equal(arrow.style.markerEnd, undefined);
  assert.equal(arrow.style.fill, arrow.style.stroke);
  assert.equal(arrow.commands.at(-1).type, "closePath");
  assert.ok(Math.abs(Math.max(...yValues) - Math.min(...yValues) - 0.2975) < 0.0001,
    `expected Rlen/current-arrow-scale arrow span, got ${JSON.stringify(yValues)}`);
  assert.ok(Math.abs(Math.max(...yValues) - 1.92) < 0.0001,
    `expected currarrow translated into the source's upper half, got ${JSON.stringify(yValues)}`);
});
