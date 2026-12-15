import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { tikzToSvgAsync } from "@gezhi-io/tikzkit";

const read = file => readFileSync(new URL("../examples/" + file, import.meta.url), "utf8");

async function renderExample(file, options) {
  const result = await tikzToSvgAsync(read(file), options);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.ok, true);
  assert.match(result.svg, /<svg\b/);
  assert.ok(result.ir.items.some(item => item.type === "path"), file);
  return result.ir.items;
}

for (const name of ["unit-circle", "damped-wave", "state-machine", "rc-filter", "data-bars", "rosette"]) {
  test("starter gallery: " + name + " renders without external inputs", async () => {
    await renderExample("gallery/" + name + ".tex");
  });
}

for (const [name, nodes] of [["fan-out", 4], ["review", 3]]) {
  test("personal library gallery: " + name + " expands boxes and links", async () => {
    const customLibraries = { gezhi: read("custom-libraries/tikzlibrarygezhi.code.tex") };
    if (name === "review") {
      customLibraries["gezhi.review"] = read("custom-libraries/tikzlibrarygezhi.review.code.tex");
    }
    const items = await renderExample("custom-libraries/" + name + ".tex", { customLibraries });
    assert.equal(items.filter(item => item.type === "nodeBox").length, nodes);
    assert.equal(items.filter(item => item.type === "path").length, 3);
  });
}
