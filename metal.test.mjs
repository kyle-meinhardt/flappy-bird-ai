import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync, readdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {validationBatch} from "./metal.mjs";
import {createFlight, step, courseTarget} from "./flight.mjs";

const execute = promisify(execFile);
const models = readdirSync("models");
const lookahead = models.find(id=>id.startsWith("trained_9a7e"));
const hash = id=>createHash("sha256").update(readFileSync("models/"+id)).digest("hex");
const seeds = JSON.parse(readFileSync("seeds/validation.json"));
// Run FLIGHT_METAL_FULL=1 node --test metal.test.mjs for all 700 flights.
const full = process.env.FLIGHT_METAL_FULL === "1";
const skip = !full && (process.platform !== "darwin" || process.arch !== "arm64" || process.env.FLIGHT_CPU === "1");
const reports = [
  "baseline-100.json", "linear.py-gen-100-100.json", "four_neurons.py-gen-200-100.json",
  ...["6ca7","9a7e","cb9e"].map((prefix,i)=>models.find(id=>id.startsWith("trained_"+prefix)) +
    "-gen-" + [58,264,4][i] + "-test.json"),
  "four_bit.py-test.json",
];

test("modified four-bit policies stay on the Python path", async()=>{
  assert.equal(await validationBatch("four_bit.py",null,"changed",[11]),null);
});

// Replay the GPU action stream in flight.mjs, then check every decision in Python.
const verify = `
import runpy, struct, sys
m=runpy.run_path(sys.argv[1])
policy=m["choose_action"] if len(sys.argv)==2 else m["policy_for_generation"](int(sys.argv[2]),int(sys.argv[3]))
for i,(y,v,x,c,n,a) in enumerate(struct.iter_unpack("<hfhhh?",sys.stdin.buffer.read())):
    if a != policy(dict(positionY=(y-190)/200,velocityY=v/8,gateDistance=(x-80)/288,
                        gapOffset=(y+10-c)/48,nextGapDelta=(n-c)/48)):
        raise ValueError((i,y,v,x,c,n,a))
`;
// A user may be running a fresh batch. Use a completed report for the same checkpoint.
function savedReport(file) {
  const read=name=>JSON.parse(readFileSync("experiments/"+name));
  const current=read(file);
  if(current.status==="complete" && current.runs.length===100)return current;
  const prefix=file.slice(0,-5)+"-";
  for(const name of readdirSync("experiments")){
    if(!name.startsWith(prefix)||!name.endsWith(".json"))continue;
    const saved=read(name);
    if(saved.status==="complete" && saved.runs.length===100 &&
       saved.generation===current.generation && saved.candidate===current.candidate)return saved;
  }
  throw Error("No complete validation report for "+file);
}

for(const file of reports) test("Metal matches Python and saved results for "+file,{skip},async t=>{
  const report=savedReport(file);
  const {model:id,generation,candidate}=report;
  const selection=generation==null?null:{generation,candidate};
  const suite=full?seeds:seeds.slice(0,2);
  const runs=await validationBatch(id,selection,hash(id),suite);
  assert.equal(runs?.length,suite.length);
  let ticks=0;
  const buf=Buffer.alloc(13*78683);
  for(const [i,seed] of suite.entries()){
    const run=runs[i],saved=report.runs.find(r=>r.seed===seed);
    assert.ok(run,"CPU fallback on seed "+seed);
    const f=createFlight(seed);
    let pos=0;
    for(const action of run.actions){
      const j=f.gates.findIndex(g=>g.x+52>=80);
      pos=buf.writeInt16LE(f.y,pos);
      pos=buf.writeFloatLE(f.velocity,pos);
      pos=buf.writeInt16LE(f.gates[j].x,pos);
      pos=buf.writeInt16LE(f.gates[j].center,pos);
      pos=buf.writeInt16LE(f.gates[j+1].center,pos);
      pos=buf.writeUInt8(Number(action),pos);
      step(f,action==="1");
    }
    const actual=[run.gates,run.ticks,run.outcome];
    assert.deepEqual(actual,[saved.gatesCleared,saved.ticksSurvived,saved.outcome]);
    assert.deepEqual(actual,[f.cleared,f.ticks,f.crash??"target_reached"]);
    assert.ok(!f.alive||f.cleared===courseTarget);
    ticks+=f.ticks;
    const check = execute("python3",["-B","-c",verify,"models/"+id,...(selection?[String(generation),String(candidate)]:[])],{timeout:15000});
    check.child.stdin.on("error",()=>{});
    check.child.stdin.end(buf.subarray(0,pos));
    await check;
  }
  t.diagnostic(suite.length+" Metal courses, "+ticks+" decisions");
});
test("lookahead inherits its original four-input checkpoints on Metal",{skip},async()=>{
  const sel={generation:200,candidate:14};
  const suite=[11,4294967295];
  const parent=await validationBatch("four_neurons.py",sel,hash("four_neurons.py"),suite);
  const inherited=await validationBatch(lookahead,sel,hash(lookahead),suite);
  assert.ok(parent.every(Boolean));
  assert.deepEqual(inherited,parent);
});
