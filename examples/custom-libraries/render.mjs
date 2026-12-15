import { readFile } from "node:fs/promises";
import { tikzToSvgAsync } from "@gezhi-io/tikzkit";

const read = file => readFile(new URL(file, import.meta.url), "utf8");
const customLibraries = { gezhi: await read("tikzlibrarygezhi.code.tex") };
const result = await tikzToSvgAsync(await read("flow.tex"), { customLibraries });
if (!result.ok) throw new Error(result.diagnostics.map(item => item.message).join("\n"));

process.stdout.write(result.svg);
