import { execFileSync } from "node:child_process";
import { copyFile, cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { registry } from "./registry.mjs";

const output = process.argv[2];
if (!output) throw new Error("Usage: node build-public.mjs <new output directory>");
const root = fileURLToPath(new URL("./", import.meta.url));
const source = file => join(root, file);
function engineData(...args) {
  return JSON.parse(execFileSync(process.env.PYTHON || "python3", [source("engine_bridge.py"), ...args], {
    encoding: "utf8",
    timeout: 10_000,
  }));
}

const snapshot = await registry(engineData());
if (snapshot.warnings.length) throw new Error(snapshot.warnings.join("\n"));
const normalFiles = [
  "LICENSE", "style.css", "lab.css", "lab.mjs", "view.mjs", "flight.mjs",
  "engine-cards.mjs", "experiment-titles.mjs", "training-view.mjs", "training-inputs.mjs",
];
const reports = new Set();
const networks = new Map();
const code = new Map();
for (const row of snapshot.rows) {
  if (row.file) reports.add(row.file);
  if (row.available && row.engine && (row.candidate != null || row.generation == null)) {
    const generation = String(row.generation ?? "default");
    const candidate = String(row.candidate ?? "default");
    const key = row.engine + "-" + generation + "-" + candidate + ".json";
    if (!code.has(key) && (row.generation != null || !row.config))
      code.set(key, engineData("--code", row.engine, generation, candidate));
  }
  // The viewer also works on training checkpoints before their first test.
  if (row.weights || !row.available || !row.generation || row.candidate == null) continue;
  const file = `${row.engine}-g${row.generation}-c${row.candidate}.json`;
  if (!networks.has(file)) {
    const network = engineData("--network", row.engine, String(row.generation), String(row.candidate));
    if (network.layers) networks.set(file, network);
  }
  if (networks.has(file)) row.network = file;
}

await mkdir(output, { recursive: true });
if ((await readdir(output)).length) throw new Error("The public output directory must be empty.");
const archive = join(output, "archive");
await mkdir(join(archive, "reports"), { recursive: true });
await mkdir(join(archive, "networks"));
await mkdir(join(archive, "code"));
await Promise.all([
  ...[...code].map(([file, text]) => writeFile(join(archive, "code", file), JSON.stringify(text))),
  ...normalFiles.map(file => copyFile(source(file), join(output, file))),
  ...[...reports].map(file => copyFile(source(join("experiments", file)), join(archive, "reports", file))),
  ...[...networks].map(([file, network]) => writeFile(join(archive, "networks", file), JSON.stringify(network))),
  cp(source("assets"), join(output, "assets"), { recursive: true }),
  writeFile(join(archive, "registry.json"), JSON.stringify(snapshot)),
]);
const html = await readFile(source("index.html"), "utf8");
await writeFile(join(output, "index.html"), html.replace('<html lang="en">', '<html lang="en" data-public-archive>'));
console.log(`Exported ${snapshot.rows.length} experiment records and ${networks.size} replay checkpoints to ${output}.`);
