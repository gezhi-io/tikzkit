import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [repo, tree, stage, rev] = process.argv.slice(2);
const capture = JSON.parse(await readFile(path.join(stage, "capture.json")));
const parts = ["bin", "src", "web", "scripts", "package.json", "package-lock.json",
  "test/fixtures/native-positioning-targets/capture.mjs"];
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

// In addition to the project's exact machine-local fingerprint, identify the complete
// distributable workbench and CLI (including uncommitted source, excluding Finder files).
async function portable(root) {
  const files = [];
  async function visit(name) {
    const file = path.join(root, name);
    if (!(await stat(file)).isDirectory()) {
      files.push([name, sha(await readFile(file))]);
      return;
    }
    for (const entry of (await readdir(file)).sort()) {
      if (entry !== ".DS_Store" && !entry.startsWith("._")) await visit(path.join(name, entry));
    }
  }
  for (const name of parts) await visit(name);
  return { sha256: sha(JSON.stringify(files)), fileCount: files.length };
}

const code = await portable(tree);
for (const root of rev === "after" ? [tree, repo] : [tree]) {
  const { fingerprintRenderEnvironment } = await import(pathToFileURL(path.join(root, "scripts/render-example-fixtures.js")));
  assert.deepEqual(capture.environment, await fingerprintRenderEnvironment(), root + ": renderer or fonts changed");
  assert.deepEqual(code, await portable(root), root + ": workbench runtime changed");
}
if (rev !== "after") assert.equal(capture.environment.rendererSha256, "f47ad934c9ae29a788659fd9afc0db2f7934c41ae8dd4129ad5b17a640a13eb6");
await writeFile(path.join(stage, "runtime.json"), JSON.stringify({ revision: rev, ...capture.environment, portable: code }, null, 2)+"\n");
console.log("Verified renderer: " + capture.environment.rendererSha256 + "; portable workbench: " + code.sha256);
