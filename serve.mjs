import { createHash } from "node:crypto";
import { evaluate, validationBatch } from "./metal.mjs";
import { registry, logTraining, logSingle } from "./registry.mjs";
import { execFile, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { courseTarget, createFlight, observe, step, tickRate } from "./flight.mjs";
import { nextGapDelta } from "./training-inputs.mjs";
import { baselineId, createEngineExperiment, maxValidationRuns } from "./engine-experiment.mjs";
import { saveTrainedModel } from "./trained-models.mjs";

const python = process.env.PYTHON || "python3";
const bridge = fileURLToPath(new URL("./engine_bridge.py", import.meta.url));
const port = Number(process.argv[2] ?? 8017);
const engineIdleTimeout = 30_000;
const execute = promisify(execFile);

const staticFiles = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/style.css", "style.css"],
  ["/lab.mjs","lab.mjs"], ["/lab.css","lab.css"],
  ["/view.mjs", "view.mjs"],
  ["/flight.mjs", "flight.mjs"],
  ["/engine-cards.mjs", "engine-cards.mjs"],
  ["/experiment-titles.mjs", "experiment-titles.mjs"],
  ["/training-view.mjs", "training-view.mjs"],
  ["/training-worker.mjs", "training-worker.mjs"],
  ["/training-inputs.mjs", "training-inputs.mjs"],
  ["/seeds/training.json", "seeds/training.json"],
  ["/seeds/validation.json", "seeds/validation.json"],
  ...["chick.svg", "day.svg", "peaks.svg", "pines.svg", "timber.svg", "brass.svg", "grass.svg",
    "cloud.svg", "flask.svg", "gamepad.svg", "trophy.svg", "panel.svg", "tab.svg", "tab-active.svg",
    "action.svg", "flight-block.woff2", "nunito-sans.woff2", "nunito-sans-OFL.txt"].map(file =>
    [`/assets/${file}`, `assets/${file}`]),
  ...["dusk", "far-ridge", "near-ridge", "swift", "planks", "earth", "flight-banner"].map(name =>
    [`/assets/${name}.png`, `assets/${name}.png`]),
]);
const contentTypes = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  png: "image/png",
  svg: "image/svg+xml",
  woff2: "font/woff2",
  txt: "text/plain; charset=utf-8",
};

async function listEngines() {
  const { stdout } = await execute(python, [bridge], { timeout: 5000 });
  return JSON.parse(stdout);
}

async function runEngine(id, seed, { response, onActions, collect = false, generation, candidate } = {}) {
  const custom = id.startsWith("trained_");
  const args = ["-u", bridge, id];
  if (generation != null) args.push(String(generation));
  if (candidate != null) args.push(String(candidate));
  const child = spawn(python, args, { stdio: ["pipe", "pipe", "ignore"] });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const messages = lines[Symbol.asyncIterator]();
  let failure = "";
  child.on("error", error => { failure = error.message; });
  child.stdin.on("error", () => {});
  const timeout = setTimeout(() => {
    failure = "The engine stopped responding during the test.";
    child.kill("SIGKILL");
  }, engineIdleTimeout);
  const cancel = () => child.kill("SIGKILL");
  response?.once("close", cancel);

  async function expect(...expected) {
    const { value } = await messages.next();
    if (expected.includes(value)) {
      timeout.refresh();
      return value;
    }
    if (value?.startsWith("{")) throw new Error(JSON.parse(value).error);
    throw new Error(failure || "The engine stopped before returning a decision.");
  }

  try {
    await expect("ready");
    const flight = createFlight(seed);
    let actions = "";
    let chunk = "";
    while (flight.alive && flight.cleared < courseTarget) {
      const observation = observe(flight);
      if (custom) observation.nextGapDelta = nextGapDelta(flight);
      child.stdin.write(JSON.stringify(observation) + "\n");
      const action = await expect("0", "1");
      if (collect) actions += action;
      if (onActions) {
        chunk += action;
        if (chunk.length === 30) {
          await onActions(chunk);
          chunk = "";
        }
      }
      step(flight, action === "1");
    }
    if (chunk) await onActions(chunk);
    if (collect) return { actions };
    return {
      ticksSurvived: flight.ticks,
      secondsSurvived: flight.ticks / tickRate,
      gatesCleared: flight.cleared,
      outcome: flight.crash ?? "target_reached",
    };
  } finally {
    clearTimeout(timeout);
    response?.off("close", cancel);
    lines.close();
    child.stdin.end();
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }
}

function openStream(response) {
  response.writeHead(200, {
    "Content-Type": "application/x-ndjson",
    "Cache-Control": "no-store",
  });
  response.flushHeaders();
}

function sendEvent(response, event) {
  if (!response.destroyed) response.write(JSON.stringify(event) + "\n");
}

function json(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(data));
}

async function readTestRequest(request) {
  const input = await readJsonRequest(request, 4096);
  if (typeof input?.id === "string" &&
      Number.isInteger(input.seed) && input.seed >= 0 && input.seed <= 0xffffffff) return input;
  return null;
}

async function readJsonRequest(request, limit) {
  if (request.headers["content-type"] !== "application/json") return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks, size));
  } catch {
    return null;
  }
}

const experiments = new Map();

function selectCandidate(engine, generation, candidate) {
  if (generation == null && candidate == null) return null;
  const option = engine.generations?.find(option => String(option.generation) === generation);
  if (!option) return undefined;
  const selected = candidate == null ? option.candidate :
    option.candidates.find(id => String(id) === candidate);
  if (selected === undefined) return undefined;
  return { generation: option.generation, candidate: selected, winner: selected === option.candidate };
}

function experimentKey(id, selection) {
  return JSON.stringify([id, selection?.generation, selection?.candidate]);
}

function getExperiment(id, selection) {
  const key = experimentKey(id, selection);
  if (!experiments.has(key)) {
    experiments.set(key, createEngineExperiment(id, runEngine, selection).catch(error => {
      experiments.delete(key);
      throw error;
    }));
  }
  return experiments.get(key);
}

async function findEngine(id) {
  return (await listEngines()).find(engine => engine.id === id);
}

const server = createServer(async (request, response) => {
  const host = request.headers.host;
  if (!/^(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(host ?? "") ||
      (request.headers.origin && request.headers.origin !== `http://${host}`)) {
    return json(response, 403, { error: "Use the simulator from its local address." });
  }

  const { pathname, searchParams } = new URL(request.url, `http://${host}`);
  try {
    if (request.method === "POST" && pathname === "/api/metal/training") {
      const input = await readJsonRequest(request, 1024 * 1024);
      try {
        return json(response, 200, await evaluate(input.config, input.population));
      } catch (error) {
        console.warn("Metal training unavailable", error.message);
        return json(response, 503, {error: "Use local CPU evaluation."});
      }
    }
    if (request.method === "GET" && pathname === "/api/registry") {
      return json(response,200,await registry(await listEngines()));
    }
    if (request.method === "GET" && pathname === "/api/report") {
      const file = searchParams.get("file");
      if (!file || !(await registry([])).rows.some(r=>r.file===file)) return json(response,404,{error:"Report unavailable"});
      return json(response,200,JSON.parse(await readFile(new URL("./experiments/"+file,import.meta.url),"utf8")));
    }
    if (request.method === "GET" && pathname === "/api/models") {
      return json(response, 200, await listEngines());
    }

    if (request.method === "GET" && pathname === "/api/models/code") {
      const id = searchParams.get("id");
      const engine = await findEngine(id);
      const selection = engine && selectCandidate(engine, searchParams.get("generation"), searchParams.get("candidate"));
      if (!engine || engine.error || selection === undefined || (!selection && engine.generations?.length))
        return json(response, 404, { error: "Unknown controller or checkpoint." });
      const { stdout } = await execute(python, [bridge, "--code", id,
        String(selection?.generation ?? "default"), String(selection?.candidate ?? "default")], { timeout: 5000 });
      return json(response, 200, JSON.parse(stdout));
    }

    if (request.method === "GET" && pathname === "/api/models/network") {
      const id = searchParams.get("id");
      const engine = await findEngine(id);
      const selection = engine && selectCandidate(engine, searchParams.get("generation"), searchParams.get("candidate"));
      if (!selection) return json(response, 404, { error: "Unknown model selection." });
      const { stdout } = await execute(python, [bridge, "--network", id,
        String(selection.generation), String(selection.candidate)], { timeout: 5000 });
      return json(response, 200, JSON.parse(stdout));
    }

    if (request.method === "GET" && pathname === "/api/models/training-state") {
      const id = searchParams.get("id") ?? "";
      const supportsTraining = id === "linear.py" || id === "four_neurons.py" || id.startsWith("trained_");
      if (!supportsTraining || !await findEngine(id)) {
        return json(response, 404, { error: "This experiment has no saved training state." });
      }
      const { stdout } = await execute(python, [bridge, "--training-state", id], { timeout: 5000 });
      return json(response, 200, JSON.parse(stdout));
    }

    if (request.method === "POST" && pathname === "/api/models/trained") {
      const input = await readJsonRequest(request, 80 * 1024 * 1024);
      try {
        const saved = await saveTrainedModel(input ?? {});
        await logTraining(saved, input.model);
        return json(response, 201, await findEngine(saved.id) ?? saved);
      } catch (error) {
        if (error instanceof RangeError) return json(response, 400, { error: error.message });
        throw error;
      }
    }

    if (pathname === "/api/models/experiment") {
      const starting = request.method === "POST" && request.headers["content-type"] === "application/json";
      if (starting || request.method === "GET") {
        const id = searchParams.get("id") ?? baselineId;
        const generation = searchParams.get("generation");
        const engine = await findEngine(id);
        if (!engine) return json(response, 404, { error: "The engine file is no longer in models/." });
        if (starting && engine.error) return json(response, 422, { error: engine.error });
        const selection = selectCandidate(engine, generation, searchParams.get("candidate"));
        if (selection === undefined) return json(response, 400, { error: "Choose an available generation and candidate." });
        const experiment = await getExperiment(id, selection);
        if (!starting) return json(response, 200, experiment.getReport());
        const input = await readJsonRequest(request, 4096);
        const runs = input?.runs;
        if (!Number.isInteger(runs) || runs < 2 || runs > maxValidationRuns) {
          return json(response, 400, { error: `Choose between 2 and ${maxValidationRuns} validation runs.` });
        }
        experiment.start(runs);
        return json(response, 202, experiment.getReport());
      }
    }

    if (request.method === "GET" && pathname === "/api/models/experiment/live") {
      const id = searchParams.get("id") ?? baselineId;
      const engine = await findEngine(id);
      const selection = engine && selectCandidate(engine, searchParams.get("generation"), searchParams.get("candidate"));
      if (!engine || selection === undefined) return json(response, 404, { error: "This batch preview is unavailable." });
      const key = experimentKey(id, selection);
      const experiment = await experiments.get(key);
      const live = experiment?.getLive(searchParams.get("startedAt"));
      if (!live) return json(response, 404, { error: "This batch preview is unavailable." });
      openStream(response);
      const unsubscribe = live.subscribe(event => {
        sendEvent(response, event);
        if (event.type === "end") response.end();
      });
      response.once("close", unsubscribe);
      return;
    }

    if (request.method === "POST" && pathname === "/api/models/test") {
      const input = await readTestRequest(request);
      if (!input) return json(response, 400, { error: "Choose an engine and a valid course seed." });
      const engine = await findEngine(input.id);
      if (!engine) return json(response, 404, { error: "The engine file is no longer in models/." });
      if (engine.error) return json(response, 422, { error: engine.error });
      const selection = selectCandidate(engine, input.generation?.toString(), input.candidate?.toString());
      if (selection === undefined) {
        return json(response, 400, { error: "Choose an available generation and candidate." });
      }
      if (response.destroyed) return;
      const streaming = searchParams.get("stream") === "1";
      if (streaming) openStream(response);
      try {
        const startedAt = new Date().toISOString();
        const model = await readFile(new URL("./models/" + encodeURIComponent(input.id), import.meta.url));
        const hash = createHash("sha256").update(model).digest("hex");
        const batch = await validationBatch(input.id, selection, hash, [input.seed]).catch(error => {
          console.warn("Using Python evaluation", error.message);
          return null;
        });
        const gpu = batch?.[0];
        if (gpu && streaming) sendEvent(response, {type:"actions", actions:gpu.actions});
        const result = gpu ? (streaming ? {
          ticksSurvived: gpu.ticks, secondsSurvived: gpu.ticks / tickRate,
          gatesCleared: gpu.gates, outcome: gpu.outcome,
        } : {actions: gpu.actions}) : await runEngine(input.id, input.seed, {
          response,
          generation: selection?.generation,
          candidate: selection?.candidate,
          collect: !streaming,
          onActions: streaming ? actions => sendEvent(response, { type: "actions", actions }) : undefined,
        });
        if (streaming) {
          await logSingle(input.id,selection,input.seed,result,startedAt);
          sendEvent(response, { type: "end" });
          return response.end();
        }
        if (!response.destroyed) json(response, 200, result);
      } catch (error) {
        if (response.destroyed) return;
        if (!streaming) return json(response, 422, { error: error.message });
        sendEvent(response, { type: "end", error: error.message });
        response.end();
      }
      return;
    }

    const file = request.method === "GET" && staticFiles.get(pathname);
    if (!file) return json(response, 404, { error: "Not found." });
    const data = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, { "Content-Type": contentTypes[file.split(".").at(-1)] });
    response.end(data);
  } catch (error) {
    console.error(error.message);
    if (!response.destroyed) json(response, 500, { error: "The simulator could not load its files. Check the server terminal." });
  }
});
server.listen(port, "127.0.0.1", () => {
  console.log(`Tiny Flight Lab · http://127.0.0.1:${server.address().port}/`);
});
