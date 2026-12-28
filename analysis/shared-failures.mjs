import {createFlight,observe,step,courseTarget} from '../flight.mjs';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const reports=['linear.py-gen-100-100.json','four_neurons.py-gen-200-100.json','trained_6ca71ef6-d1dc-4d6a-a620-0a23e0fc2e1e.py-gen-58-test.json'].map(name=>JSON.parse(readFileSync('experiments/'+name)));
const seeds=reports[0].runs.map(r=>r.seed).filter(seed=>reports.every(d=>d.runs.some(r=>r.seed===seed&&r.gatesCleared<courseTarget)));
assert.equal(seeds.length,21);
const rows=[];
for(const {model,generation,candidate,runs} of reports){
 const {layers,inputs}=JSON.parse(execFileSync('python3',['engine_bridge.py','--network',model,generation,candidate].map(String)));
 const policy=f=>{
  const o=observe(f);
  let a=inputs.map(k=>o[k]);
  for(const layer of layers) a=layer.map(w=>Math.tanh(a.reduce((s,v,i)=>s+v*w[i+1],w[0])));
  return a[0]>0;
 };
 for(const seed of seeds){
  const r=runs.find(x=>x.seed===seed), f=createFlight(seed);
  let prev,exitY,exitV,flaps=0,last;
  while(f.alive&&f.cleared<courseTarget){
   const g=f.gates.find(g=>g.x+52>=80),n=f.cleared;
   const flap=policy(f);
   if(flap){flaps++;last=f.ticks+1}
   step(f,flap);
   if(f.cleared>n){prev=g.center;exitY=f.y+10;exitV=f.velocity;flaps=0}
   if(!f.alive) rows.push({seed,model:model.slice(0,8),cleared:n,prev,center:g.center,delta:g.center-prev,exitY,exitV:+exitV.toFixed(2),flaps,since:f.ticks-last,x:g.x,offset:f.y+10-g.center,velocity:+f.velocity.toFixed(2)});
  }
  assert.deepEqual([f.ticks,f.cleared,f.crash],[r.ticksSurvived,r.gatesCleared,r.outcome]);
 }
}
const csv=[Object.keys(rows[0]),...rows.map(r=>Object.values(r))].map(r=>r.join(',')).join('\n')+'\n';
writeFileSync('analysis/shared-failures.csv',csv);
console.log(csv.split('\n').slice(0,22).join('\n'))
