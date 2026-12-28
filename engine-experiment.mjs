import { validationBatch } from "./metal.mjs";
import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { courseTarget, tickRate } from "./flight.mjs";

export const baselineId = "hand_rule.py";
const outputDir = new URL("./experiments/", import.meta.url);
const simulatorFile = new URL("./flight.mjs", import.meta.url);
const validationFile = new URL("./seeds/validation.json", import.meta.url);
const validationSeeds = JSON.parse(await readFile(validationFile, "utf8"));
export const maxValidationRuns = validationSeeds.length;
const parallelRuns = 8;

function createLiveBatch(startedAt, seeds) {
  const events = [{ type: "courses", seeds }];
  const listeners = new Set();
  return {
    startedAt,
    publish(event) {
      events.push(event);
      for (const listener of listeners) listener(event);
      if (event.type === "end") listeners.clear();
    },
    subscribe(listener) {
      for (const event of events) listener(event);
      if (events.at(-1).type !== "end") listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

async function fileHash(file) {
  return createHash("sha256").update(await readFile(file)).digest("hex");
}

const simulatorSha256 = await fileHash(simulatorFile);

export async function createEngineExperiment(id, runEngine, selection) {
  const { generation, candidate, winner } = selection ?? {};
  const suffix = generation == null ? "" : `-gen-${generation}${winner ? "" : `-candidate-${candidate}`}`;
  const reportPrefix = id === baselineId ? "baseline" : `${encodeURIComponent(id)}${suffix}`;
  const reportName = `${reportPrefix}-test`;
  const legacyReportFile = new URL(`${encodeURIComponent(reportPrefix)}-100.json`, outputDir);
  const reportFile = new URL(`${encodeURIComponent(reportName)}.json`, outputDir);
  const pendingFile = new URL(`${encodeURIComponent(reportName)}.json.tmp`, outputDir);
  const engineFile = new URL(`./models/${encodeURIComponent(id)}`, import.meta.url);

  async function save(report) {
    await mkdir(outputDir, { recursive: true });
    await writeFile(pendingFile, JSON.stringify(report, null, 2) + "\n");
    await rename(pendingFile, reportFile);
  }

  function newReport(plannedRuns = maxValidationRuns) {
    return {
      model: id,
      ...(generation == null ? {} : { generation, candidate }),
      target: courseTarget,
      tickRate,
      plannedRuns,
      seedSuite: "Validation v1",
      simulatorSha256,
      status: "ready",
      runs: [],
    };
  }

  let report;
  try {
    const content = await readFile(reportFile, "utf8").catch(error => {
      if (error.code !== "ENOENT") throw error;
      return readFile(legacyReportFile, "utf8");
    });
    report = JSON.parse(content);
    if (report.status === "running") report.status = "interrupted";
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    report = newReport();
  }

  let active = false;
  let live;

  async function run(seeds) {
    report.modelSha256 = await fileHash(engineFile);
    try {
      await copyFile(reportFile, new URL(`${encodeURIComponent(reportName)}-${randomUUID()}.json`, outputDir));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await save(report);

    const batch = await validationBatch(id, selection, report.modelSha256, seeds).catch(error => {
      console.warn("Using Python evaluation", error.message);
      return null;
    });
    const accelerated = batch?.filter(Boolean).length ?? 0;
    report.backend = accelerated === seeds.length ? "Metal" : accelerated ? "Metal + CPU" : "CPU";
    let nextIndex = 0;
    let failure;
    let pendingSave = Promise.resolve();
    async function worker() {
      while (!failure && nextIndex < seeds.length) {
        const index = nextIndex++;
        const seed = seeds[index];
        const gpu = batch?.[index];
        if (gpu) live.publish({ type: "actions", index, actions: gpu.actions });
        const result = gpu ? {
          ticksSurvived: gpu.ticks, secondsSurvived: gpu.ticks / tickRate,
          gatesCleared: gpu.gates, outcome: gpu.outcome,
        } : await runEngine(id, seed, {
          generation,
          candidate,
          onActions: actions => live.publish({ type: "actions", index, actions }),
        });
        if (await fileHash(engineFile) !== report.modelSha256) {
          throw new Error("The engine file changed during the experiment.");
        }
        if (failure) return;
        pendingSave = pendingSave.then(async () => {
          const runs = [...report.runs, { seed, ...result }];
          runs.sort((a, b) => seeds.indexOf(a.seed) - seeds.indexOf(b.seed));
          const updated = { ...report, runs };
          await save(updated);
          report = updated;
          live.publish({ type: "finished", index });
        });
        await pendingSave;
      }
    }
    await Promise.all(Array.from({ length: parallelRuns }, () => worker().catch(error => {
      failure ??= error;
    })));
    if (failure) throw failure;
    const completed = { ...report, status: "complete" };
    await save(completed);
    report = completed;
  }

  return {
    getReport: () => report,
    getLive: startedAt => live?.startedAt === startedAt ? live : null,
    start(runs) {
      if (active) return;
      const seeds = validationSeeds.slice(0, runs);
      active = true;
      report = { ...newReport(seeds.length), status: "running", startedAt: new Date().toISOString() };
      live = createLiveBatch(report.startedAt, seeds);
      run(seeds).catch(async error => {
        report.status = "interrupted";
        report.error = error.message;
        try {
          await save(report);
        } catch (saveError) {
          console.error(saveError.message);
        }
      }).finally(() => {
        live.publish({ type: "end", error: report.error });
        active = false;
      });
    },
  };
}
