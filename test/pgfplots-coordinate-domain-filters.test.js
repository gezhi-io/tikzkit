import assert from "node:assert/strict";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { filterUnboundedCoordinates, parseCoordinateList } from "../src/pgfplots/coordinates.js";

function plot(data, options = "", axis = "", preamble = "") {
  const source = preamble + String.raw`\begin{tikzpicture}\begin{axis}[scale only axis,width=4cm,height=4cm,enlargelimits=false,${axis}]
    \addplot[red,mark=*,${options}] ${data};\end{axis}\end{tikzpicture}`;
  const { ir, diagnostics } = tikzToSvg(source);
  assert.deepEqual(diagnostics, []);
  return ir.items.filter(item => item.subtype === "axis-plot" || item.subtype === "axis-mark")
    .map(({ subtype, commands, cx, cy }) => [subtype, commands ?? [cx, cy]]);
}

test("a rejected table row changes neither automatic limit and interrupts the line only in jump mode", () => {
  const data = "table[col sep=comma] {x,y\n0,1\n1,2\n90,4\n3,2\n4,1\n}";
  const finite = "coordinates {(0,1)(1,2)(3,2)(4,1)}";
  const gap = "coordinates {(0,1)(1,2)(2,nan)(3,2)(4,1)}";
  for (const [options, axis, expected] of [
    ["restrict y to domain=0:2", "", plot(gap, "unbounded coords=jump")],
    ["unbounded coords=discard", "/pgfplots/restrict y to domain=0:2", plot(finite)],
    ["unbounded coords=discard,restrict y to domain=0:2", "", plot(gap, "unbounded coords=jump")],
  ]) assert.deepEqual(plot(data, options, axis), expected);
});

test("starred restrictions retain input order and multiplicity at a boundary", () => {
  const data = "coordinates {(-1,-2)(0,1)(2,3)(4,4)(5,1)}";
  const clamped = "coordinates {(0,0)(0,1)(2,2)(4,2)(4,1)}";
  assert.deepEqual(plot(data, "restrict y to domain*=0:2", "restrict x to domain*=0:4"), plot(clamped));
  assert.deepEqual(plot(data, String.raw`restrict y to domain*=0:\upperlimit`, "restrict x to domain*=0:4",
    String.raw`\newcommand{\upperlimit}{2}`), plot(clamped));
});

test("clamping or inserting a jump preserves the tuple's original values, errors and symbolic meta", () => {
  const options = { "restrict x to domain*": "0:2", "restrict y to domain": "0:2", "point meta": "explicit symbolic" };
  const points = parseCoordinateList("(0,0)(1,4)(3,1) +=(0.1,0.2)[kept]", options);
  const [plot] = filterUnboundedCoordinates([{ type: "coordinates", options, points }], {});
  assert.equal(plot.points.length, 2);
  assert.equal(plot.points[0], points[0]);
  const last = plot.points[1];
  assert.deepEqual([last.x, last.y, last.breakBefore, last.meta, last.rawX, last.rawY], [2,1,true,"kept","3","1"]);
  assert.deepEqual(last.errors, { x: { plus: .1 }, y: { plus: .2 } });
  assert.equal(points[2].x, 3);
});

test("appended restrictions execute in order across global, axis, named style and plot scopes", () => {
  const src = "coordinates {(0,-1)(1,1)(2,4)(3,1)}";
  // PGF sets +inf below the interval and -inf above it. A later starred
  // restriction therefore maps them to the upper and lower bounds respectively.
  const expected = plot("coordinates {(0,2)(1,1)(2,0)(3,1)}");
  const chain = "restrict y to domain=0:2,restrict y to domain*=0:2";
  assert.deepEqual(plot(src, chain), expected);
  assert.deepEqual(plot(src, "restrict y to domain*=0:2", "reject",
    String.raw`\pgfplotsset{reject/.style={restrict y to domain=0:2}}`), expected);
  assert.deepEqual(plot(src, "", "restrict y to domain*=0:2",
    String.raw`\pgfplotsset{restrict y to domain=0:2}`), expected);
  assert.deepEqual(plot(src, "restrict y to domain*=0:2", "",
    String.raw`\pgfplotsset{every axis plot/.append style={restrict y to domain=0:2}}`), expected);
  assert.deepEqual(plot(src, "restrict y to domain*=0:2,restrict y to domain*=0:4"),
    plot("coordinates {(0,0)(1,1)(2,2)(3,1)}"));
});
