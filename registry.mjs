import { readFile, readdir, writeFile, mkdir, stat, link, unlink } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { execFile } from "node:child_process";

const root = new URL("./", import.meta.url);
const dir = new URL("experiments/", root);
const data = async path => JSON.parse(await readFile(new URL(path, root), "utf8"));
const hash = async path => createHash("sha256").update(await readFile(new URL(path,root))).digest("hex");
const seeds = await data("seeds/validation.json");
const physics = await hash("flight.mjs");
const features = ["positionY","velocityY","gateDistance","gapOffset"];
const db = new DatabaseSync(fileURLToPath(new URL(".flight-lab.sqlite", root)));
db.exec("CREATE TABLE IF NOT EXISTS reports (file TEXT PRIMARY KEY, stamp TEXT, records TEXT)");
const lookup = db.prepare("SELECT records FROM reports WHERE file=? AND stamp=?");
const cache = db.prepare("INSERT OR REPLACE INTO reports VALUES(?,?,?)");

async function archive(name, record) {
  await mkdir(dir, {recursive:true});
  const temp = new URL(randomUUID()+".tmp",dir);
  const file = new URL(name+".json",dir);
  await writeFile(temp,JSON.stringify(record),{flag:"wx"});
  try { await link(temp,file); }
  catch(error) {
    if(error.code !== "EEXIST") throw error;
    const existing = JSON.parse(await readFile(file,"utf8"));
    if(existing.modelSha256 !== record.modelSha256) throw error;
  } finally { await unlink(temp); }
}

export async function logTraining(saved, model) {
  const {config, sourceEngine, generation, candidate, mean, startGeneration, history, durationMs} = model;
  const commit = await promisify(execFile)("git",["rev-parse","HEAD"],{cwd:root}).catch(()=>null);
  await archive(saved.id+"-training",{
    kind:"training", backend:model.backend, model:saved.id, config, sourceEngine, generation, candidate, mean, startGeneration,
    durationMs, startedAt: new Date(Date.now()-(durationMs||0)).toISOString(),
    simulatorSha256:physics, modelSha256:await hash("models/"+saved.id), gitHead:commit?.stdout.trim(),
    workerSha256:await hash("training-worker.mjs"), trainingSeeds:await data("seeds/training.json"),
    history:history?.map(({winner,metrics},i)=>({generation:startGeneration+i+1,winner,candidates:metrics??[]}))
  });
}

export async function logSingle(id,selection,seed,result,startedAt) {
  await archive("single-"+randomUUID(),{model:id,...selection,kind:"single",startedAt,
    simulatorSha256:physics,modelSha256:await hash("models/"+id),status:"complete",target:1000,
    runs:[{seed,...result}]});
}

const names = {"hand_rule.py":"Baseline","linear.py":"Linear","four_neurons.py":"Four neurons"};
function defaultConfig(layers, generations=200, seed=42) {
  return {inputs:features,layers,generations,seed,mutation:0.03,fitness:"mean"};
}
function historySummary(rows=[]) {
  return rows.map(({generation,candidates,winner})=>{
    const means = candidates.map(c=>c.mean);
    if(!means.length) return {generation,winner};
    return {generation,winner:winner??candidates[0].candidate, best:Math.max(...means),
      mean:means.reduce((s,m)=>s+m,0)/means.length,worst:Math.min(...means)};
  });
}
export function normalize(d,file) {
  const base = {file, backend:d.backend, seedSuite:d.seedSuite, target:d.target??d.courseTarget, tickRate:d.tickRate, reconstructed:d.reconstructed,startedAt:d.startedAt,simulator:d.simulatorSha256,modelHash:d.modelSha256};
  const records=[];
  function add(info, runs=[]) {
    const scores = runs.map(r=>({seed:r.seed,gates:r.gates??r.gatesCleared,ticks:r.ticks??r.ticksSurvived,outcome:r.outcome}));
    const bySeed = new Map(scores.map(r=>[r.seed,r]));
    const full = scores.length===seeds.length && seeds.every(seed=>bySeed.has(seed)) &&
      d.simulatorSha256===physics && (d.target??d.courseTarget??1000)===1000 && (!d.status||d.status==="complete");
    const ordered = full ? seeds.map(seed=>bySeed.get(seed)) : scores;
    const sorted = ordered.map(r=>r.gates).sort((a,b)=>a-b);
    const avg = a=>a.reduce((s,n)=>s+n,0)/a.length;
    const mean = avg(sorted);
    const n=sorted.length;
    records.push({...base,...info,full,runs:ordered,
      stats:n?{n,mean,finished:sorted.filter(x=>x===1000).length,min:sorted[0],max:sorted.at(-1),
        low:avg(sorted.slice(0,Math.ceil(n/10))),median:(sorted[Math.floor(n/2)]+sorted[Math.floor((n-1)/2)])/2,
        sd:Math.sqrt(avg(sorted.map(x=>(x-mean)**2)))}:null});
  }
  if(d.kind==="training" || d.runs) {
    add({engine:d.model,name:names[d.model],generation:d.generation,candidate:d.candidate,
      config:d.config, kind:d.kind??"batch",status:d.status,trainingMean:d.mean,
      history:historySummary(d.history),source:d.sourceEngine,durationMs:d.durationMs,commit:d.gitHead},d.runs);
    return records;
  }
  function checkpoint(name,c,history,config,extra={}) {
    const candidate=c.candidate??c.winner;
    const generation=c.generation??history.at(-1)?.generation;
    const winner=history.find(h=>h.generation===generation)?.candidates.find(x=>x.candidate===candidate);
    const weights=c.parameters??winner?.parameters;
    add({name,kind:"study",generation,candidate,config,weights,trainingMean:c.trainingMean??c.mean??winner?.mean,
      history:historySummary(history.filter(h=>h.generation<=generation)),...extra},c.validation?.runs);
  }
  for(const replicate of d.replicates??[]) for(const b of replicate.branches){
    const config=defaultConfig(b.champion.parameters.length===5?[]:[4],b.history.length,replicate.seed);
    config.mutation=b.limit??d.protocol.mutationLimit;
    const label=b.limit?`Mutation ±${b.limit}`:b.name;
    checkpoint(label+" · RNG "+replicate.seed,{...b.champion,validation:b.validation},b.history,config);
  }
  for(const b of d.branches??[]) {
    checkpoint("Linear · "+b.name,b,b.history,defaultConfig([],b.history.at(-1).generation),
      {engine:b.name==="Mean gates"?"linear.py":undefined});
  }
  if(d.checkpoints) {
    for(const c of [...d.checkpoints,d.final]) checkpoint("Linear · one elite",c,d.generations,{...defaultConfig([],100),elites:1});
  }
  if(d.settings) {
    for(const c of [d.baseline,d.best,d.endpoint]) checkpoint("Four neurons",c,d.history,
      defaultConfig([4],d.history.at(-1).generation,d.seed),{engine:"four_neurons.py"});
  }
  if(d.baseline && d.branches) checkpoint("Linear · Mean gates",{...d.baseline,generation:d.startingGeneration},
    [],defaultConfig([],d.startingGeneration),{engine:"linear.py"});
  if(!records.length) add({name:d.generations?"Linear · G3–10":file,kind:"study",
    history:historySummary(d.generations),config:defaultConfig([],10),engine:"linear.py"});
  return records;
}

export async function registry(engines) {
  await mkdir(dir,{recursive:true});
  const files = (await readdir(dir,{withFileTypes:true})).filter(f=>f.isFile()&&f.name.endsWith(".json"));
  const rows=[],warnings=[];
  for (const {name:file} of files) {
    try {
      const info=await stat(new URL(file,dir));
      const stamp="v4:"+physics+":"+seeds.join(",")+":"+info.mtimeMs+":"+info.size;
      let raw=lookup.get(file,stamp)?.records;
      if(!raw) {
        raw=JSON.stringify(normalize(await data("experiments/"+file),file));
        cache.run(file,stamp,raw);
      }
      for(const [i,row] of JSON.parse(raw).entries()){
        // Batch files rotate when the next evaluation starts. Preserve links across rotation.
        row.id=row.kind==="batch" && row.startedAt && file.includes("-test")
          ? [row.engine,row.generation,row.candidate,row.startedAt].join("@") : file+"#"+i;
        row.date=row.startedAt??info.mtime.toISOString();
        rows.push(row);
      }
    } catch(e){warnings.push(file+" · "+e.message);}
  }
  for(const engine of engines) {
    const id=engine.id, saved=rows.find(r=>r.engine===id&&r.kind==="training"&&!r.reconstructed);
    const g=engine.defaultGeneration??engine.winningGeneration;
    const config=saved?.config??(engine.inputs?{...defaultConfig(engine.layers,engine.originalGenerations??engine.trainedThrough,engine.seed),inputs:engine.inputs}:
      defaultConfig(id==="four_neurons.py"?[4]:[],200,id==="four_neurons.py"?2718:42));
    if(!saved && (!rows.some(r=>r.engine===id)||id.startsWith("trained_"))){
      rows.push({id,engine:id,kind:"training",generation:g,candidate:engine.generations?.find(x=>x.generation===g)?.candidate,
        trainingMean:engine.trainingAverage,source:engine.sourceEngine,runs:[],date:(await stat(new URL("models/"+id,root))).mtime.toISOString()});
    }
    for(const row of rows.filter(r=>r.engine===id)){
      row.name??=names[id]??engine.name;
      if(row.reconstructed) row.name="Linear · reconstructed G1–2";
      if(row.file==="four_neurons.py-100.json") {
        const match=rows.find(x=>x.weights?.length===25&&x.runs.every((v,i)=>v.ticks===row.runs[i]?.ticks));
        if(match) Object.assign(row,{weights:match.weights,generation:match.generation,candidate:match.candidate});
      }
      if(row.file==="linear.py-100.json") Object.assign(row,{generation:1,candidate:0});
      if(row.kind==="batch" && id==="linear.py" && row.generation<=2)
        row.history=rows.find(x=>x.reconstructed)?.history.slice(0,row.generation)??[];
      row.available=!engine.error;
      row.config??=config;
      if(row.config && !saved && !row.kind.includes("study") && row.generation && !id.startsWith("trained_"))
        row.config={...row.config,generations:row.generation};
      if(row.kind==="batch" && row.generation){
        const match=rows.find(x=>x.engine===id && x.generation===row.generation && x.candidate===row.candidate &&
          x.kind==="study" && x.history.length && x.runs.length===row.runs.length &&
          x.runs.every((v,i)=>v.seed===row.runs[i].seed&&v.ticks===row.runs[i].ticks));
        if(match) Object.assign(row,{history:match.history,weights:match.weights,trainingMean:match.trainingMean});
      }
      if(saved && row!==saved) {
        row.history=saved.history;
        row.source=saved.source;
        row.commit=saved.commit;
        row.durationMs=saved.durationMs;
      }
      if(id==="hand_rule.py" || id==="four_bit.py") delete row.config;
      row.through=engine.trainedThrough??engine.generations?.at(-1)?.generation;
    }
  }
  for(const r of rows) r.name??=r.engine??r.file;
  return {rows:rows.sort((a,b)=>a.date.localeCompare(b.date)),warnings,files:files.length};
}
