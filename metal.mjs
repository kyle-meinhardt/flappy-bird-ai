import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, mkdir, stat, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execute = promisify(execFile);
const root = fileURLToPath(new URL(".", import.meta.url));
const inputs = ["positionY","velocityY","gateDistance","gapOffset","nextGapDelta"];
// Only the verified four-bit policy uses the two encoded Metal features.
const fourBit = ["distanceCode", "offsetCode"];
const fourBitHash = "a6defda5e2cd6403530a6248406c875a5f62d71bb95412723636ef63f537f21f";
const outcomes = [null,"gate_collision","ground_collision","target_reached"];
const physics = "cf0b1d147fc0a4d89a0fef880badff8306d0c62bdd516cd6fcc509dea7a02d77";
const training = JSON.parse(await readFile(join(root,"seeds/training.json")));
let binary;

async function build() {
  if (process.platform !== "darwin" || process.arch !== "arm64" || process.env.FLIGHT_CPU === "1")
    throw Error("Metal unavailable");
  const hash = createHash("sha256").update(await readFile(join(root,"flight.mjs"))).digest("hex");
  if (hash !== physics) throw Error("Physics version changed");
  // Reuse the Swift launcher across server restarts. It reads the current
  // Metal shader on every invocation. Never publish a partial compilation.
  const source = join(root,"FlightMetal.swift");
  const key = createHash("sha256").update(await readFile(source)).digest("hex");
  const cache = join(tmpdir(),"flight-lab-metal-" + process.getuid());
  await mkdir(cache,{recursive:true,mode:0o700});
  const info = await stat(cache);
  if (info.uid !== process.getuid() || (info.mode & 0o077)) throw Error("Unsafe Metal cache permissions");
  const path = join(cache,key);
  if (await stat(path).catch(()=>null)) return path;
  const staging = await mkdtemp(join(cache,"build-"));
  try {
    const output = join(staging,"evaluate");
    await execute("xcrun",["swiftc","-O",source,"-o",output],{timeout:60000});
    await rename(output,path);
  } finally {
    await rm(staging,{recursive:true,force:true});
  }
  return path;
}

// Bound absolute error through each affine layer. Hidden tanh has slope <= 1.
// Include float conversion, separate products and sums, and precise tanh rounding.
function tolerance(weights, layers, features) {
  let limits = features.map(i=>[2,1,2,8,4,2,3][i]);
  const epsilon = 2 ** -23;
  let errors = limits.map(n=>n*epsilon);
  let offset = 0;
  for (const width of [...layers,1]) {
    const next = [];
    for (let j=0;j<width;j++) {
      let magnitude = Math.abs(weights[offset++]), propagated = 0;
      for(let i=0;i<limits.length;i++){
        const weight = Math.abs(weights[offset++]);
        magnitude += weight*limits[i];
        propagated += weight*errors[i];
      }
      next.push(propagated + (limits.length+4)*epsilon*magnitude + 8*epsilon);
    }
    errors = next;
    limits = next.map(()=>1);
  }
  return errors[0]*2;
}

export async function evaluate(config, population, seeds=training, preview=false) {
  const {layers,inputs:fields}=config;
  if(!Array.isArray(fields)||!fields.length||fields.length>5||(fields!==fourBit && !fields.every(v=>inputs.includes(v)))||
     !Array.isArray(layers)||layers.length>3||!layers.every(n=>Number.isInteger(n)&&n>=1&&n<=16)||
     !Array.isArray(population)||!population.length||population.length>21||!seeds.length||seeds.length>100)
    throw Error("Invalid Metal batch");
  const features=fields===fourBit ? [5,6] : fields.map(f=>inputs.indexOf(f));
  const sizes=[fields.length,...layers,1];
  const stride=1+sizes.slice(1).reduce((n,size,i)=>n+size*(sizes[i]+1),0);
  const params=population.flatMap(weights=>{
    if(!Array.isArray(weights)||weights.length!==stride-1||!weights.every(x=>Number.isFinite(x)&&Math.abs(x)<1e5))
      throw Error("Invalid weights");
    return [fields===fourBit ? 0 : tolerance(weights,layers,features),...weights];
  });
  const width=preview?100+78683:100;
  const spec=[seeds.length,width,stride,layers.length,fields.length,...features,...Array(5-fields.length).fill(0),...layers,...Array(3-layers.length).fill(0)];
  binary ??= build().catch(error => { binary = undefined; throw error; });
  const command=execute(await binary,[join(root,"Flight.metal")],{encoding:"buffer",timeout:30000,maxBuffer:40*1024*1024});
  command.child.stdin.on("error",()=>{});
  command.child.stdin.end(JSON.stringify({spec,params,seeds}));
  const {stdout}=await command;
  if(stdout.length!==width*4*population.length*seeds.length)throw Error("Incomplete Metal output");
  return population.map((_,model)=>seeds.map((seed,i)=>{
    const offset=(model*seeds.length+i)*width*4;
    const u=j=>stdout.readUInt32LE(offset+4*j);
    const gates=u(0), ticks=u(1), outcome=outcomes[u(2)], count=u(3);
    if(!outcome||!ticks||ticks>78683||gates>1000)throw Error("Invalid flight result");
    if(count>16)return null;
    const checks=Array.from({length:count},(_,j)=>{
      const k=4+j*6;
      return [u(k)|0,stdout.readFloatLE(offset+4*(k+1)),u(k+2)|0,u(k+3),u(k+4),u(k+5)];
    });
    if(!preview)return {gates,checks};
    const actions=Buffer.allocUnsafe(ticks);
    for(let j=0;j<ticks;j++)actions[j]=48+u(100+j);
    return {gates,checks,actions:actions.toString(),ticks,outcome};
  }));
}

// Only bypass the per-tick interpreter for known policies or generated files
// whose content still matches their immutable training report.
const known = new Set([
  "565cedf00e21a0f1943cde0fee91a9458659237fd908b3ccabbdfffe4657ea8a",
  "f6550e4c6a4e0fdeba327bc8a451ac952bd944e08c25a883f2a36fe4d62d281f",
  "6038cdda8e704e13c64aad492672207107e55b4bb96929a5ec721e8afd7d4a6e",
  "4ae177c160b7760286a9ff685eaed1723c233efb474a7bd02f0d3cbb498c2255",
  "bf095acd538bc1b2117724f67d2437420fcc5366725a909ad8df980120c80b97",
  "2f68a21a70c0bd1b0d776d7572de521e8cab5365a554b5fda68b09bf84929a85"
]);

export async function validationBatch(id,selection,hash,seeds,visited=new Set()) {
  if (visited.has(id)) return null;
  visited.add(id);
  if (id === "four_bit.py") {
    if (hash !== fourBitHash) return null;
    // The two codes and all sums are exact small integers, including ties.
    const [runs] = await evaluate({inputs:fourBit,layers:[]}, [[0,-1,1]], seeds, true);
    return runs;
  }
  if(!known.has(hash)){
    if(!id.startsWith("trained_"))return null;
    const report=JSON.parse(await readFile(join(root,"experiments",id+"-training.json")));
    if(report.modelSha256!==hash)return null;
    if(selection && selection.generation<=report.startGeneration){
      // Inherited checkpoints still have the parent’s input count and weights.
      const parent=report.sourceEngine;
      if(!/^[a-zA-Z0-9_-]+[.]py$/.test(parent ?? ""))return null;
      const source=await readFile(join(root,"models",parent));
      return validationBatch(parent,selection,createHash("sha256").update(source).digest("hex"),seeds,visited);
    }
  }
  const python=process.env.PYTHON||"python3";
  const bridge=join(root,"engine_bridge.py");
  const args=[id,String(selection?.generation ?? "default"),String(selection?.candidate ?? "default")];
  let config={inputs:["gapOffset"],layers:[]}, weights=[-0.2,1];
  if(id!=="hand_rule.py"){
    const {stdout}=await execute(python,[bridge,"--network",...args],{timeout:5000});
    const network=JSON.parse(stdout);
    config={inputs:network.inputs,layers:network.layers.slice(0,-1).map(l=>l.length)};
    weights=network.layers.flat(2);
  }
  const [runs]=await evaluate(config,[weights],seeds,true);
  if(runs.some(r=>r?.checks.length)){
    const check=execute(python,[bridge,"--check",...args],{timeout:5000});
    check.child.stdin.on("error",()=>{});
    check.child.stdin.end(JSON.stringify(runs.map(r=>r?.checks??[])));
    const accepted=JSON.parse((await check).stdout);
    runs.forEach((r,i)=>{if(!accepted[i])runs[i]=null;});
  }
  return runs;
}
