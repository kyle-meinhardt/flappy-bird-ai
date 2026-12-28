import { catalogReady } from "./engine-cards.mjs";
import { reportTitles } from "./experiment-titles.mjs";
import { drawBird, drawCourse } from "./view.mjs";
import { createFlight, step, controller, observe, courseTarget, tickRate } from "./flight.mjs";
import { nextGapDelta } from "./training-inputs.mjs";

const $ = s=>document.querySelector(s);
const publicArchive = document.documentElement.hasAttribute("data-public-archive");
const registryUrl = publicArchive ? "./archive/registry.json" : "./api/registry";
const lab=$("#lab"), sim=$("main");
const esc = s=>String(s??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const num=n=>n==null?"—":n.toLocaleString("en-US",{maximumFractionDigits:1});
const title=r=>r.name+(r.generation!=null?" · G"+r.generation+" C"+r.candidate:"");
const arch=r=>r.config?[r.config.inputs.length,...r.config.layers,1].join(" → "):"Rule";
const tag=r=>r.kind==="single"?"Single":r.kind==="training"?"Training":r.full?"Validation":r.stats?"Archive":"Study";
const score=r=>r.stats? r.stats.finished+" / "+r.stats.n:"—";
const order=(a,b)=>b.stats.finished-a.stats.finished||b.stats.low-a.stats.low||b.stats.mean-a.stats.mean;
const link=(r,text)=>`<a href="#simulator/results/${encodeURIComponent(r.id)}" title="${esc(reportTitles(r).full)}">${esc(text??reportTitles(r).short)}</a>`;
const titleText=r=>`<span title="${esc(reportTitles(r).full)}">${esc(reportTitles(r).short)}</span>`;
let rows=[],valid=[],registry,revision=0,filter="",category="all",replayId=0;
function graph(series,max,labels,caption){
  const w=620,h=142,x=i=>38+i*568/Math.max(1,series[0].length-1),y=n=>h-124*n/max;
  return `<svg class="plot" viewBox="0 0 ${w} 171" role="img" aria-label="${esc(caption)}">
    ${[0,max/2,max].map(n=>`<path d="M38 ${y(n)}H606" stroke="#decebb"/><text x="31" y="${y(n)+4}" text-anchor="end">${n}</text>`).join("")}
    ${series.map((values,j)=>`<polyline points="${values.map((n,i)=>x(i)+","+y(n)).join(" ")}" fill="none" stroke="${["#625092","#c15e15","#669273"][j]}" stroke-width="3" stroke-linejoin="round" />`).join("")}
    ${series[0].length<=60?series[0].map((n,i)=>`<circle cx="${x(i)}" cy="${y(n)}" r="3.5" fill="#625092"><title>${esc(labels[i])} · ${num(n)}</title></circle>`).join(""):""}
    <text x="38" y="165">${esc(labels[0])}</text><text x="606" text-anchor="end" y="165">${esc(labels.at(-1))}</text></svg>`;
}
function overview(){
  const ranked=[...valid].sort(order);
  if(!ranked.length) return lab.innerHTML='<h1>No full validation batches yet</h1><a href="#simulator">Open simulator</a>';
  const best=ranked[0];
  const leaders=[...new Map(rows.filter(r=>r.full).sort(order).map(r=>[r.engine??r.name.split(" · RNG")[0],r]).reverse()).values()].sort(order);
  let peak=0;
  const values=valid.map(r=>r.stats.finished);
  lab.innerHTML=`<div class="goal player-card">
    <div><h1>1,000 gates on 100 unseen courses</h1><p>Best validation · ${link(best)}</p></div>
    <strong>${best.stats.finished}<small> / 100</small></strong>
    <meter min="0" max="100" value="${best.stats.finished}" aria-label="Runs reaching 1,000 gates"></meter>
    <div class="between"><span>Validation v1</span><span>Final test reserved</span></div></div>
    <div class="overview-grid"><section class="player-card block"><h2>Validation progress</h2>
    <p>Runs reaching 1,000 gates</p>
    ${graph([values,values.map(n=>peak=Math.max(peak,n))],100,values.map((n,i)=>"Result "+(i+1)),"Runs reaching 1,000 gates in archive order")}
    <div class="legend"><span>Result</span><span>Best so far</span></div>
    <p>Archive order uses report dates where available and file dates otherwise. Identical results appear once.</p></section>
    <section class="player-card block"><h2>Leading checkpoint</h2><p>${titleText(best)} · ${arch(best)}</p>
    ${metrics(best)}
    ${link(best,"Inspect failures →")}</section></div>
    <section class="player-card block"><div class="between"><h2>Leaderboard</h2><a href="#overview/results">All results →</a></div>
    <p>Best checkpoint per controller or study branch on the same 100 validation courses.</p>
    ${table(leaders)}</section>`;
}
function table(list,archive=false){
  return `<div class="scroll"><table><thead><tr><th>Experiment</th><th>${archive?"Record":"Network"}</th><th>Finished</th><th>Mean</th><th>Worst 10%</th><th>Min</th></tr></thead>
    <tbody>${list.map(r=>`<tr><td>${link(r)}${archive?`<small>${esc(r.date.slice(0,10))} · ${esc(r.status??r.kind)} · ${esc(r.file?.match(/[0-9a-f]{8}-[0-9a-f]{4}/g)?.at(-1)?.slice(0,6)??r.kind)}</small>`:""}</td>
    <td>${archive?tag(r):arch(r)}</td><td><b>${score(r)}</b></td><td>${num(r.stats?.mean)}</td><td>${num(r.stats?.low)}</td><td>${num(r.stats?.min)}</td></tr>`).join("")}</tbody></table></div>`;
}
function metrics(r){
  return '<dl class="numbers">'+[["Finished",score(r)],["Mean gates",num(r.stats.mean)],["Worst 10% mean",num(r.stats.low)],["Minimum",num(r.stats.min)]].map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")+'</dl>';
}
function archive(){
  lab.innerHTML=`<section class="player-card block"><div class="between"><h1>All results</h1></div>
  <p>${rows.length} records · ${registry.files} source reports · ${valid.length} distinct validation results</p>
  <div class="filters"><input id="find" type="search" placeholder="Search model, generation or file" aria-label="Search experiments" value="${esc(filter)}">
  <select id="category" aria-label="Filter records">${["all","Validation","Training","Single","Study","Archive"].map(c=>`<option value="${c}" ${category===c?"selected":""}>${c==="all"?"All records":c}</option>`).join("")}</select>
  <button id="refresh">Refresh</button></div><div id="records"></div></section>`;
  function list(){
    const found=rows.filter(r=>{
      const {short,full}=reportTitles(r);
      return (category==="all"||category===tag(r))&&[short,full,title(r),r.file,r.config?.hypothesis,r.engine]
        .join(" ").toLowerCase().includes(filter.toLowerCase());
    }).reverse();
    $("#records").innerHTML=found.length?found.map(r=>`<div class="record"><div>${link(r)}<small>${tag(r)} · ${esc(r.date.slice(0,10))}</small></div><b>${score(r)}</b></div>`).join(""):"<p>No matching records.</p>";
  }
  $("#find").oninput=e=>{filter=e.target.value;list();};
  $("#category").onchange=e=>{category=e.target.value;list();};

  $("#refresh").onclick=route;
  list();
}
function openModel(r,training){
  const button=[...document.querySelectorAll("#pilot-tab-strip button")].find(b=>b.dataset.engine===r.engine);
  if(!button) return $("#error").textContent="Model is still loading. Try again in a moment.";
  const target=document.getElementById(button.getAttribute("aria-controls"));
  if(target.querySelector(".engine-generation").disabled){
    $("#error").textContent="Wait for the current preview to finish before changing the selection.";
    return;
  }
  location.hash = "simulator";
  button.click();
  const panel=document.getElementById(button.getAttribute("aria-controls"));

  panel.querySelectorAll(".engine-tabs button")[training?0:r.config?1:0]?.click();
  if (!training) setCheckpoint(panel, r);
}
const gateBands = [
  { min: 0, label: "0–249" },
  { min: 250, label: "250–749" },
  { min: 750, label: "750–999" },
  { min: 1000, label: "1,000" },
];

function bandIndex(gates) {
  return gateBands.findLastIndex(band => gates >= band.min);
}

function survival(record) {
  const counts = Array(courseTarget + 1).fill(0);
  for (const run of record.runs) counts[run.gates]++;
  for (let i = courseTarget - 1; i >= 0; i--) counts[i] += counts[i+1];
  return counts;
}

function survivalPlot(series, total) {
  const x = gate => 30 + 284 * gate / courseTarget;
  const y = count => 155 - 135 * count / total;
  const ticks = [...new Set([0, Math.round(total / 2), total])];
  const lines = series.map((values, index) => {
    let path = "M30 20";
    for (let i=1; i<values.length; i++) {
      if (values[i] !== values[i-1]) path += ` H${x(i)} V${y(values[i])}`;
    }
    path += " H314";
    const color = index ? "#b95714" : "#625092";
    return `${index ? "" : `<path d="${path} V155 H30 Z" fill="#625092" opacity=".1"/>`}
      <path d="${path}" stroke="${color}" stroke-width="2" fill="none" ${index ? 'stroke-dasharray="5 3"' : ""}/>
      <circle cx="314" cy="${y(values.at(-1))}" r="3" fill="${color}"/>`;
  });
  return `<svg class="survival-plot" viewBox="0 0 334 184" role="img" aria-label="Runs reaching each gate. ${series.map(values=>values.at(-1)+" of "+total+" finished").join(" versus ")}">
    ${ticks.map(count=>`<path d="M30 ${y(count)}H314" stroke="#dfcdb7"/><text x="24" y="${y(count)+4}" text-anchor="end">${count}</text>`).join("")}
    ${[0,250,500,750,1000].map(gate=>`<path d="M${x(gate)} 20V155" stroke="#dfcdb7"/>`).join("")}
    ${lines.join("")}
    <text x="314" y="${y(series[0].at(-1))-7}" text-anchor="middle" font-weight="bold">${series[0].at(-1)}</text>
    ${[0,250,500,750,1000].map(gate=>`<text x="${x(gate)}" y="175" text-anchor="${gate===1000?"end":"middle"}">${num(gate)}</text>`).join("")}
  </svg>`;
}

function comparison(r,other){
  const series=[survival(r)];
  let text="";
  if(other){
    series.push(survival(other));
    let both=0,left=0,right=0,neither=0;
    r.runs.forEach((a,i)=>{
      const b=other.runs[i];
      if(a.gates===1000) b.gates===1000?both++:left++;
      else b.gates===1000?right++:neither++;
    });
    text=`<div class="pairs"><b>Both ${both}</b><b>A only ${left}</b><b>B only ${right}</b><b>Neither ${neither}</b></div>
      <p>B · ${link(other)} · ${score(other)} finished · ${num(other.stats.mean)} mean · ${num(other.stats.low)} worst 10% mean</p>`;
  }
  $("#survival").innerHTML = survivalPlot(series,r.stats.n) +
    (other ? '<div class="legend"><span>A · Selected</span><span>B · Comparison</span></div>' : "");
  $("#comparison-summary").innerHTML = text;
  const counts = gateBands.map(()=>0);
  for (const run of r.runs) counts[bandIndex(run.gates)]++;
  $("#run-key").innerHTML = gateBands.map((band,i)=>
    `<span><i class="heat-${i}"></i>${band.label}<b>${counts[i]}</b></span>`).join("");
  const grid=$("#heat");
  grid.innerHTML=r.runs.map((run,i)=>{
    const b=other?.runs[i],label=`Run ${i+1} · Seed ${run.seed} · ${run.gates} gates`+(b?" · B "+b.gates:"");
    return `<button class="heat-${bandIndex(run.gates)}" title="${label}" aria-label="${label}" data-i="${i}"></button>`;
  }).join("");
  grid.onclick=e=>{if(e.target.dataset.i!=null)choose(r,Number(e.target.dataset.i),other);};
  if (grid.dataset.selected != null) choose(r,Number(grid.dataset.selected),other);
}
function choose(r,i,other){
  replayId++;
  const run=r.runs[i];
  $("#heat").dataset.selected = String(i);
  $("#selected-course").hidden=false;
  for(const cell of $("#heat").children) cell.setAttribute("aria-pressed",cell.dataset.i===String(i));
  $("#selected-course").innerHTML=`<b>Run ${i+1} · Seed ${run.seed}</b><p>${run.gates} gates · ${esc(run.outcome.replaceAll("_"," "))} · ${num(run.ticks/tickRate)} s${other?" · B cleared "+other.runs[i].gates:""}</p>
  <button id="replay">Replay last 5 s</button> <button id="entire">Full replay</button><p id="replay-status" role="status"></p>`;
  $("#replay").onclick=()=>replay(r,run,true);
  $("#entire").onclick=()=>replay(r,run,false);
}
async function replay(r,run,short){
  const id=++replayId, status=$("#replay-status");
  status.textContent="Checking saved result…";
  try{
    const flight=createFlight(run.seed);
    let actions=[];
    if(r.weights || r.engine==="hand_rule.py" || (r.engine==="linear.py"&&!r.generation)){
      const policy=r.weights?controller(r.weights):s=>observe(s).gapOffset>0.2;
      while(flight.alive&&flight.cleared<courseTarget){
        const flap=policy(flight);
        actions.push(flap);
        step(flight,flap);
      }
    }else if(publicArchive){
      if (!r.network) throw Error("This archived checkpoint does not have replay data.");
      const response = await fetch("./archive/networks/" + encodeURIComponent(r.network));
      if (!response.ok) throw Error("Could not load this archived checkpoint.");
      const { inputs, layers } = await response.json();
      while (flight.alive && flight.cleared < courseTarget) {
        const observation = { ...observe(flight), nextGapDelta: nextGapDelta(flight) };
        let values = inputs.map(input => observation[input]);
        for (let i = 0; i < layers.length; i++) {
          values = layers[i].map(([bias, ...weights]) => {
            const sum = weights.reduce((total, weight, j) => total + weight * values[j], bias);
            return i === layers.length - 1 ? sum : Math.tanh(sum);
          });
        }
        const flap = values[0] > 0;
        actions.push(flap);
        step(flight, flap);
      }
    }else{
      const response=await fetch("./api/models/test",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:r.engine,seed:run.seed,generation:r.generation,candidate:r.candidate})});
      const data=await response.json();
      if(!response.ok) throw Error(data.error);
      actions=Array.from(data.actions,x=>x==="1");
      for(const action of actions) step(flight,action);
    }
    if(id!==replayId)return;
    if(flight.ticks!==run.ticks||flight.cleared!==run.gates||(flight.crash??"target_reached")!==run.outcome)
      throw Error("The available checkpoint does not reproduce this result. Replay withheld.");
    const state=createFlight(run.seed),start=short?Math.max(0,actions.length-5*tickRate):0;
    while(state.ticks<start)step(state,actions[state.ticks]);
    const dialog=$("#film"),ctx=dialog.querySelector("canvas").getContext("2d");
    ctx.imageSmoothingEnabled=false;
    dialog.showModal();
    dialog.onclose=()=>{replayId++;};
    const pause=$("#film-pause");
    pause.textContent="Pause";pause.disabled=false;
    let paused=false,time=performance.now(),delta=0;
    pause.onclick=()=>{paused=!paused;pause.textContent=paused?"Resume":"Pause";};
    function frame(now){
      if(id!==replayId||!dialog.open)return;
      if(!paused)delta+=Math.min(100,now-time)*Number($("#film-speed").value)*tickRate/1000;
      time=now;
      while(delta>=1&&state.ticks<actions.length){step(state,actions[state.ticks]);delta--;}
      drawCourse(state,ctx);drawBird(state,state.y,0,ctx);
      const done=state.ticks===actions.length;
      $("#film-info").textContent=`Seed ${run.seed} · ${state.cleared} gates`+(done?" · "+run.outcome.replaceAll("_"," "):"");
      if(!done)requestAnimationFrame(frame);else pause.disabled=true;
    }
    status.textContent="";
    frame(time);
  }catch(e){status.textContent=e.message;}
}
function runDetails(record) {
  const target = record.target ?? courseTarget;
  const rate = record.tickRate ?? tickRate;
  return `<details class="block player-card experiment-results"><summary>Run details (${record.runs.length})</summary>
    <p>Seed suite · ${esc(record.seedSuite ?? (record.full ? "Validation v1" : "Unrecorded"))}<br>
    Model · ${record.engine ? esc(record.engine) : titleText(record)}<br>
    ${record.generation == null ? "" : `Generation / candidate · ${record.generation} / ${record.candidate}<br>`}
    Model SHA-256 · ${esc(record.modelHash ?? "Unrecorded")}<br>
    Simulator SHA-256 · ${esc(record.simulator ?? "Unrecorded")}<br>
    Course endpoint · ${num(target)} gates</p>
    <div class="experiment-table-scroll" tabindex="0" role="region" aria-label="Run details table">
      <table><thead><tr><th scope="col">Run</th><th scope="col">Seed</th><th scope="col">Gates</th>
        <th scope="col">Ticks</th><th scope="col">Seconds</th><th scope="col">Outcome</th></tr></thead>
      <tbody>${record.runs.map((run,index)=>`<tr><td>${index+1}</td><td>${run.seed}</td><td>${run.gates}</td>
        <td>${run.ticks ?? "—"}</td><td>${run.ticks == null ? "—" : (run.ticks/rate).toFixed(2)}</td>
        <td>${esc((run.outcome ?? "Unrecorded").replaceAll("_"," "))}</td></tr>`).join("")}</tbody></table>
    </div></details>`;
}
function bestBatch(engine) {
  const batches = rows.filter(r => r.engine === engine && r.stats && r.kind !== "single" && r.status !== "running");
  return batches.filter(r => r.full).sort(order)[0] ??
    batches.filter(r => r.stats.n === 100).sort(order)[0];
}

function savedBatch(records, generation, candidate) {
  const batches = records.filter(row => row.stats && row.kind !== "single");
  const matching = batches.filter(row => row.generation === generation && row.candidate === candidate);
  return matching.find(row => row.full) ?? matching[0] ?? batches.find(row => row.full) ?? batches[0];
}

function detail(record,inline=false){
  const related = record.engine && !record.stats && record.status !== "running"
    ? savedBatch(rows.filter(row => row.engine === record.engine).reverse(), record.generation, record.candidate)
    : null;
  const r = related ?? record;
  const c=record.config,h=record.history?.filter(x=>x.best!=null)??[];
  const others=[...new Map(rows.filter(x=>x.full && x.id!==r.id && title(x)!==title(r))
    .map(x=>[title(x)+"-"+JSON.stringify(x.runs.map(v=>v.gates)),x])).values()].sort(order);

  const source=rows.find(x=>x.id===c?.duplicateOf)??rows.find(x=>x.engine&&x.engine===record.source);
  lab.innerHTML=`<a href="#overview/results">← All results</a>
    <section class="block player-card">
    <div class="between"><h1>${titleText(record)}</h1><span>${tag(record)} · ${esc(record.date.slice(0,10))}</span></div>
    <p>${esc(c?.hypothesis|| (c?arch(record)+" · "+c.inputs.join(", "):"Flap when the gap offset exceeds 0.20."))}</p>
    ${record.name.includes("Reliability")?"<p>The archived reliability ranking is unavailable in this trainer.</p>":""}
    <div class="actions">${!publicArchive&&record.available&&!inline?'<button id="test">Test model</button>':""}
    ${!publicArchive&&record.available&&c&&!inline?'<button id="continue">Continue training</button>':""}
    ${record.file?`<a download href="${publicArchive ? "./archive/reports/" : "./api/report?file="}${encodeURIComponent(record.file)}">Report JSON ↓</a>`:""}</div>
    <p id="error" role="status"></p>
    ${record.reconstructed?"<p>Reconstructed from the original Python populations. Candidate 19 led G1 at 72.53 gates and candidate 3 led G2 at 75.31.</p>":""}
    ${record.kind==="study"&&!record.available?"<p>Archived branch · Replay its saved weights.</p>":""}
    <details><summary>Configuration &amp; history</summary>
    ${c?`<p>${arch(record)} · ${esc(c.inputs.join(", "))}<br>Training budget · ${c.generations} generations · RNG ${c.seed} · mutation ±${c.mutation??0.03} · ${c.elites??0} elites · ${record.name.includes("Reliability")?"Reliability":c.fitness==="finish"?"Finishes first":"Mean gates"}</p>
    <p>Historical branches can use different initialization and selection rules.${record.available?" Continue starts at the latest saved population or checkpoint (G"+record.through+").":""}</p>`:""}
    ${source?`<p>Derived from ${link(source)}</p>`:""}
    <p>${esc(record.file??record.engine)}<br>Simulator · ${esc(record.simulator?.slice(0,12)??"Unverified")} · Git HEAD · ${esc(record.commit?.slice(0,9)??"Unavailable")}</p>
    ${record.durationMs?`<p>Training time · ${num(record.durationMs/1000)} s</p>`:""}
    </details></section>
    ${related ? `<b>Saved batch · ${titleText(related)}</b>` : ""}
    ${r.stats?`<section class="result-score">
      <div><strong>${score(r)}</strong><span>Runs reaching 1,000 gates</span></div>
      <progress value="${r.stats.finished}" max="${r.stats.n}" aria-label="Runs reaching 1,000 gates"></progress>
      <dl class="result-metrics">
        <div><dt>Average gates</dt><dd>${num(r.stats.mean)}</dd></div>
        <div><dt>Worst run</dt><dd>${num(r.stats.min)}</dd></div>
        <div><dt>Failed courses</dt><dd>${r.stats.n-r.stats.finished}</dd></div>
      </dl>
    </section>
    <div class="analysis-grid">
      <section class="course-grid">
        <h2>Course results</h2>
        <div id="heat" role="group" aria-label="Select a run to replay"></div>
        <div id="run-key" aria-label="Gates cleared and run counts"></div>
      </section>
      <section class="curve">
        <h2>Survival curve</h2>
        <div id="survival"></div>
        <div class="axis-title">Gates cleared</div>
        <div id="comparison-summary"></div>
      </section>
    </div>
    <div id="selected-course" hidden aria-live="polite"></div>
    <div id="compare-panel">
    ${r.full?`<label>Compare with<select id="compare"><option value="">Choose a validation result</option>${others.map(x=>`<option value="${esc(x.id)}" title="${esc(reportTitles(x).full)}">${esc(reportTitles(x).short)} · ${score(x)} · ${esc(x.date.slice(0,10))}</option>`).join("")}</select></label>`:""}
    </div>
    <details class="block player-card"><summary>Summary statistics</summary>
      ${metrics(r)}<p>Median ${num(r.stats.median)} · Standard deviation ${num(r.stats.sd)} · High ${num(r.stats.max)}${r.trainingMean!=null?" · Training mean "+num(r.trainingMean):""}</p>
    </details>
    ${runDetails(r)}`:
    `<section class="block player-card"><h2>${r.status==="running"?"Evaluation in progress":"Training record"}</h2>
    <p>${r.trainingMean!=null?"Best training mean · "+num(r.trainingMean)+" gates. ":""}This record has no validation scores.</p>
    </section>`}
    ${h.length?`<section class="block player-card"><h3>Training gates by generation</h3>${graph(["best","mean","worst"].map(key=>h.map(x=>x[key])),1000,h.map(x=>"G"+x.generation),"Best, mean and worst gates")}<div class="legend"><span>Best</span><span>Mean</span><span>Worst</span></div></section>`:""}
    <details class="block player-card" id="experiment-notes"><summary>Experiment notes</summary>
      <p>Record your conclusion and next change. Notes stay in this browser.</p>
      <textarea id="notes" rows="4" aria-label="Experiment notes" placeholder="What did you learn?"></textarea><small id="note-state" role="status"></small>
    </details>
    <dialog id="film" class="player-card"><p id="film-info"></p><canvas width="288" height="464"></canvas><div class="actions">
    <button id="film-pause">Pause</button><select id="film-speed" aria-label="Replay speed">${[0.25,0.5,1,2,5,10,50,100].map(n=>`<option value="${n}" ${n===1?"selected":""}>${n}×</option>`).join("")}</select><form method="dialog"><button>Close</button></form></div></dialog>`;
  if(inline){
    lab.firstElementChild.remove();
    const info=lab.querySelector(".block");
    info.querySelector(".between").remove();
    const settings=info.querySelector("details");
    settings.append(info.querySelector("p"));
    settings.append(info.querySelector(".actions"));
    lab.insertBefore(info,$("#experiment-notes"));
    const advanced = document.createElement("details");
    advanced.className="result-advanced";
    advanced.innerHTML="<summary>Advanced details</summary>";
    for(const child of [...lab.children]){
      if(child.matches(".block, #compare-panel") && (r.stats || child===info || child.id==="experiment-notes")) advanced.append(child);
    }
    lab.append(advanced);
  }
  const noteKey="flight-lab.notes."+record.id;
  try{$("#notes").value=localStorage.getItem(noteKey)??"";}catch{}
  $("#notes").oninput=e=>{
    try{localStorage.setItem(noteKey,e.target.value);$("#note-state").textContent="Saved locally";}
    catch{$("#note-state").textContent="Browser storage unavailable.";}
  };
  $("#test")?.addEventListener("click",()=>openModel(record,false));
  $("#continue")?.addEventListener("click",()=>openModel(record,true));
  if(r.stats){
    comparison(r);
    $("#compare")?.addEventListener("change",e=>{
      const select=e.currentTarget;
      select.title=select.selectedOptions[0].title;
      comparison(r,others.find(x=>x.id===select.value));
    });
  }
}
let switching=false;
let selectedCard=null;
let refreshTimer;
const resultsHost=card=>card?.panel.querySelector(".model-results");
function mount(host){
  lab.replaceChildren();
  host.append(lab);
  lab.hidden=false;
}
function activate(tab){
  switching=true;
  try { tab.click(); } finally { switching=false; }
}
function setCheckpoint(panel,r){
  for(const key of ["generation","candidate"]){
    const select=panel.querySelector(".engine-"+key);
    if(select.disabled||select.value===String(r[key]))continue;
    if([...select.options].some(o=>o.value===String(r[key]))){
      select.value=r[key];
      select.dispatchEvent(new Event("change"));
    }
  }
}
function modelResults(card,requested){
  const host=resultsHost(card);
  mount(host);
  const records=rows.filter(r=>r.engine===card.id).reverse();
  const exact=records.filter(r=>(r.generation??null)===card.generation&&(r.candidate??null)===card.candidate);
  const r = requested ?? exact.find(x => x.status === "running" || x.full)
    ?? exact.find(x => x.stats) ?? exact[0] ?? savedBatch(records,card.generation,card.candidate);
  const fallback = r && !exact.includes(r) && !requested;
  if(r) detail(r,true);
  else lab.innerHTML=`<p>No saved results for this selection yet. Open Test to run it.</p>`;
  const picker=document.createElement("div");
  picker.className="record-picker";
  picker.innerHTML=`<label>Saved results<select aria-label="Saved results">
    ${!r?`<option value="">G${card.generation} C${card.candidate} · No results</option>`:""}
    ${records.map(x=>`<option value="${esc(x.id)}" ${x===r?"selected":""}>${x.generation!=null?"G"+x.generation+" C"+x.candidate+" · ":""}${tag(x)} · ${x.stats?score(x):"History"} · ${esc(x.date.slice(0,10))}</option>`).join("")}
    </select></label>`;
  const select=picker.querySelector("select");
  if(!records.length)select.disabled=true;
  select.onchange=()=>{if(select.value) location.hash="simulator/results/"+encodeURIComponent(select.value);};
  if (fallback) {
    const notice = document.createElement("p");
    notice.textContent = `G${card.generation} C${card.candidate} has no saved runs. Showing ${reportTitles(r).short}.`;
    notice.title = reportTitles(r).full;
    picker.append(notice);
  }
  const advanced=lab.querySelector(".result-advanced");
  if(advanced) advanced.querySelector("summary").after(picker);
  else lab.prepend(picker);
  if(fallback) lab.prepend(picker.querySelector("p"));
  if(r?.status==="running"){
    function refreshIdle(){
      if(lab.querySelector(":focus")||lab.querySelector("dialog[open]")) refreshTimer=setTimeout(refreshIdle,2500);
      else route();
    }
    refreshTimer=setTimeout(refreshIdle,2500);
  }
}
function changeView(hash){
  history.replaceState(null,"",hash);
  route();
}
document.addEventListener("lab-mode",({detail:{card,results}})=>{
  selectedCard=card;
  if(switching||sim.hidden)return;
  if(results) changeView("#simulator/model/"+encodeURIComponent(card.id));
  else {
    revision++;
    clearTimeout(refreshTimer);
    replayId++;
    lab.hidden=true;
    history.replaceState(null,"","#simulator");
  }
});
document.addEventListener("lab-finished",({detail:card})=>{
  if(!sim.hidden && selectedCard===card && resultsHost(card)?.hidden===false)route();
});
async function route(){
  clearTimeout(refreshTimer);
  const rev=++revision;
  replayId++;
  const [page,sub,key]=location.hash.slice(1).split("/");
  const archiveList = (page === "overview" && sub === "results") ||
    (page === "simulator" && sub === "results" && !key) ||
    (page === "experiments" && !sub);
  const overviewPage = archiveList || (page !== "simulator" && page !== "experiments");
  for(const a of document.querySelectorAll("#lab-head a")){
    if(a.hash===(overviewPage?"#overview":"#simulator"))a.setAttribute("aria-current","page");
    else a.removeAttribute("aria-current");
  }
  sim.hidden=overviewPage;
  window.scrollTo(0,0);
  if(overviewPage) {
    sim.before(lab);
    lab.hidden=false;
  } else if(!sub && page==="simulator"){
    lab.hidden=true;
    if(selectedCard&&resultsHost(selectedCard)?.hidden===false){
      activate(selectedCard.panel.querySelector(".engine-tabs button:nth-last-child(2)"));
    }
    return;
  }
  lab.textContent="Reading experiment reports…";
  try{
    const [response]=await Promise.all([fetch(registryUrl),catalogReady]);
    if(!response.ok)throw Error("Could not load experiment reports.");
    const result=await response.json();
    if(rev!==revision)return;
    registry=result;
    rows=result.rows;
    const seen=new Set();
    valid=rows.filter(r=>{
      if(!r.full)return false;
      const fingerprint=JSON.stringify(r.runs.map(x=>[x.gates,x.ticks]));
      if(seen.has(fingerprint))return false;
      seen.add(fingerprint);return true;
    });
    if (archiveList) archive();
    else if (overviewPage) overview();
    else {
      const token=decodeURIComponent((page==="experiments"?sub:key)??"");
      let record=rows.find(x=>x.id===token);
      const engine=sub==="model"?token:record?.engine;
      const button=engine&&[...document.querySelectorAll("#pilot-tab-strip button[data-engine]")].find(b=>b.dataset.engine===engine);
      const panel=button&&document.getElementById(button.getAttribute("aria-controls"));
      const locked=panel?.querySelector(".engine-generation")?.disabled;
      if(sub==="model" && !locked) record=bestBatch(engine);
      const mismatch=locked&&record?.generation!=null&&["generation","candidate"].some(k=>panel.querySelector(".engine-"+k).value!==String(record[k]));
      if(button&&!mismatch){
        activate(button);

        if(record)setCheckpoint(panel,record);
        activate(panel.querySelector(".engine-tabs button:last-child"));
        modelResults(selectedCard,record);
      }else{
        sim.hidden = true;
        sim.before(lab);
        lab.hidden = false;
        document.querySelector('#lab-head a[href="#simulator"]').removeAttribute("aria-current");
        document.querySelector('#lab-head a[href="#overview"]').setAttribute("aria-current", "page");
        if(record)detail(record);else archive();
      }
    }
    if(result.warnings.length){
      const warning=document.createElement("p");
      warning.textContent="Unreadable reports · "+result.warnings.join(", ");
      lab.prepend(warning);
    }
  }catch(error){
    if(rev!==revision)return;
    if (!overviewPage) {
      sim.hidden = true;
      sim.before(lab);
      lab.hidden = false;
    }
    lab.textContent=error.message;
  }
}
window.addEventListener("hashchange",route);
route();
