import assert from "node:assert/strict";
import test from "node:test";
import { passiveVoltageLayout } from "../src/extensions/circuitikz/passiveVoltage.js";

const ptPerCm = 72.27 / 2.54;
const p = (x, y) => ({ x, y });
const plus = "$+$", minus = String.raw`$\vphantom{+}-$`;
const layout = overrides => passiveVoltageLayout({
  from: p(0, 0), to: p(3, 0), bodyLength: 1.12, halfNormal: .21, ...overrides
});

// MacTeX TeX Live 2025: \draw (a) to[...,name=P,v...=$U$] (b);
// \pgfpointanchor{P-Vfrom}{center}, ditto for Vto and Vlab, in TeX pt.
// Body dimensions are passed in cm and need not already be rounded to sp.
function native(result, anchor, ...expected) {
  assert.equal(result.anchor, anchor);
  for (const [i, key] of ["Vfrom", "Vto", "Vlab"].entries()) {
    for (const [j, axis] of ["x", "y"].entries()) {
      const pt = result[key][axis] * ptPerCm;
      assert.ok(Math.abs(pt - expected[i][j]) < .001, `${key}.${axis}: ${pt} vs ${expected[i][j]} pt`);
    }
  }
}

test("RP basic-bipoles: plus paints first but the backward Vfrom is exported last", () => {
  const result = layout({ legacy: true });
  native(result, "north", [70.74062, -3.18675], [14.61758, -3.18675], [42.67911, -9.75938]);
  assert.deepEqual(result.signs, [{ point: result.Vto, text: plus }, { point: result.Vfrom, text: minus }]);
});

test("old/RP and noold/EF give bare v the same ink, but explicit directions reverse polarity", () => {
  for (const mode of ["old", "RP", "noold", "EF"]) {
    const old = mode === "old" || mode === "RP";
    for (const [key, backward] of [["v", old], ["v^>", false], ["v_<", true]]) {
      const result = layout({ key, keys: { "voltage dir": mode }, legacy: !old });
      const [first, last] = result.signs;
      assert.ok(first.point.x < last.point.x);
      assert.equal(result.Vfrom, backward ? last.point : first.point);
      assert.equal(first.text, backward === old ? plus : minus);
      assert.equal(last.text, backward === old ? minus : plus);
      assert.equal(result.anchor, key.includes("^") ? "south" : "north");
    }
  }
  native(layout({ key: "v^<", to: p(0, 3) }), "east",
    [-3.18675, 70.74062], [-3.18675, 14.61758], [-9.75938, 42.67911]);
});

test("generic resistor uses its own .4 lead fraction, scaled normal gap, and unscaled arrow length", () => {
  const keys = { "resistors/scale": .75, "bipoles/length": "1.8cm", "current arrow scale": 9,
    "bipoles/border margin": 1.2, "voltage/shift": .5, "voltage/distance from node": .7,
    "voltage/distance from line": .15, "voltage/american label distance": 2 };
  native(layout({ from: p(4, 3), to: p(1, 1), kind: "generic", key: "v_>", keys,
    bodyLength: 1.08, halfNormal: .2025 }), "south east",
    [94.21869, 82.68271], [38.45801, 45.50905], [60.58582, 72.72469]);
});

test("fixed capacitor uses per-bipole distances and retains the label when voltage symbols are suppressed", () => {
  const params = { from: p(1, -1), to: p(-1, 2), kind: "capacitor", key: "v^>", legacy: true,
    bodyLength: .336, halfNormal: .504,
    keys: { "capacitors/scale": 1.2, "voltage/distance from node": .1,
      "bipoles/capacitor/voltage/distance from node": .3, "bipoles/capacitor/voltage/additional shift": .4,
      "bipoles/capacitor/voltage/american label distance": 1.8 } };
  const result = layout(params);
  native(result, "north east", [15.29123, -18.36157], [-24.19995, 40.87521], [-22.35146, -.67445]);
  assert.equal(result.signs[0].text, minus);
  assert.deepEqual(layout({ ...params, keys: { ...params.keys, "voltage/symbols": false } }), { ...result, signs: [] });
});

test("short and zero-length residual leads use the actual directions of TikZ calc displacements", () => {
  // Shorter than the body, and longer than the body but with leads shorter
  // than a currarrow: both flip the signs to the opposite side of the wire.
  native(layout({ to: p(.6, 0) }), "north",
    [-4.94360, 3.18675], [22.01541, 3.18675], [8.53590, -9.75938]);
  native(layout({ to: p(1.22, 0) }), "north",
    [1.95613, 3.18675], [32.75624, 3.18675], [17.35619, -9.75938]);
  native(layout({ keys: { "voltage/distance from node": 1 } }), "north",
    [26.74559, 3.18675], [58.61263, 3.18675], [42.67911, -9.75938]);
});

test("honors custom American math signs without changing anchor geometry", () => {
  const keys = { "voltage/american plus": "$P$", "voltage/american minus": "$M$" };
  const standard = layout({}), custom = layout({ keys });
  assert.deepEqual(custom, { ...standard,
    signs: [{ point: standard.Vfrom, text: "$P$" }, { point: standard.Vto, text: "$M$" }] });
});

test("does not fabricate coordinates for unresolved directions or unsupported components", () => {
  for (const overrides of [{ to: p(0, 0) }, { to: p(1.12, 0) }, { kind: "vsource" },
    { keys: { "current arrow scale": 0 } }]) assert.equal(layout(overrides), null);
});
