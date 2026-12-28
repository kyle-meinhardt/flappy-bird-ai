import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, copyFileSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { controller, runEpisode } from "./flight.mjs";
import { normalize,registry } from "./registry.mjs";

test("network and code viewers follow the chosen checkpoint across an input change", () => {
  const bridge = (...args) => JSON.parse(execFileSync("python3", ["engine_bridge.py", ...args]));
  const parent = "four_neurons.py";
  const child = bridge().find(engine => engine.sourceEngine === parent &&
    engine.firstSavedGeneration === 201 && engine.inputs.includes("nextGapDelta"));
  const checkpoint = ["200", "14"];
  for (const mode of ["--network", "--code"]) {
    assert.deepEqual(bridge(mode, child.id, ...checkpoint), bridge(mode, parent, ...checkpoint));
  }
  const current = bridge("--network", child.id, "264", "21");
  assert.deepEqual(current.inputs, child.inputs);
  assert.equal(current.layers[0][0].length, current.inputs.length + 1);
  assert.match(bridge("--code", child.id, "264", "21"), /nextGapDelta/);
});

test("historical results include all branches, untested models and validated checkpoints",async()=>{
  const engines=JSON.parse(execFileSync("python3",["engine_bridge.py"]));
  const {rows,warnings}=await registry(engines);
  assert.deepEqual(warnings,[]);
  for(const {id} of engines) assert.ok(rows.some(r=>r.engine===id));
  assert.equal(rows.filter(r=>r.name.startsWith("Mutation ±")).length,6);
  const a=rows.find(r=>r.file==="linear.py-gen-100-100.json");
  const b=rows.find(r=>r.file==="four_neurons.py-gen-200-100.json");
  assert.equal(a.stats.finished,66);
  assert.equal(b.stats.finished,67);
  assert.equal(a.runs.filter((v,i)=>v.gates===1000&&b.runs[i].gates===1000).length,59);
  const d=JSON.parse(readFileSync("./experiments/"+a.file));
  d.runs.reverse();
  assert.equal(normalize(d,a.file)[0].runs[0].seed,a.runs[0].seed);
  d.runs[0]=d.runs[1];
  assert.equal(normalize(d,a.file)[0].full,false);
  d.runs.pop();
  assert.equal(normalize(d,a.file)[0].full,false);
  for(const r of rows.filter(x=>x.weights)){
    const run=r.runs.find(v=>v.gates<1000)??r.runs[0];
    const replay=runEpisode(controller(r.weights),run.seed,1000);
    assert.equal(replay.ticksSurvived,run.ticks,r.name);
    assert.equal(replay.gatesCleared,run.gates,r.name);
  }
});

test("training and duplication save independent artifacts, metrics and resumable Python policies",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"flight-registry-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const folder of ["models","experiments","seeds"])mkdirSync(join(dir,folder));
  for(const f of ["trained-models.mjs","registry.mjs","flight.mjs","training-worker.mjs","training-inputs.mjs","engine_bridge.py","seeds/training.json","seeds/validation.json"])
    copyFileSync(f,join(dir,f));
  const root=pathToFileURL(dir+"/");
  const {saveTrainedModel}=await import(new URL("trained-models.mjs",root));
  const log=await import(new URL("registry.mjs",root));
  const code=readFileSync("training-worker.mjs","utf8").split("self.onmessage")[0];
  writeFileSync(join(dir,"worker-test.mjs"),code+"\nfunction postMessage(){}\nexport {train};");
  const {train}=await import(new URL("worker-test.mjs",root));
  const config={inputs:["gapOffset"],layers:[2],generations:2,seed:42,fitness:"finish",mutation:0.013,elites:1};
  const seeds=JSON.parse(readFileSync("seeds/training.json"));
  const model=await train(config,seeds);
  const token=randomUUID();
  const original=await saveTrainedModel({model,token});
  await log.logTraining(original,model);
  const clone=await train({...config,duplicateOf:original.id},seeds);
  const copy=await saveTrainedModel({model:clone,token:randomUUID()});
  await log.logTraining(copy,clone);
  assert.notEqual(copy.id,original.id);
  assert.deepEqual(clone.history,model.history);
  const state=JSON.parse(execFileSync("python3",["engine_bridge.py","--training-state",original.id],{cwd:dir}));
  assert.equal(state.config.fitness,"finish");
  assert.equal(state.population.length,21);
  const next=await train({...state.config,generations:1},seeds,state);
  assert.equal(next.generation,3);
  const archive=await log.registry([]);
  assert.equal(archive.rows.length,2);
  assert.equal(archive.rows[0].history.length,2);
  assert.equal(model.history[0].metrics[0].scores.length,100);
});
