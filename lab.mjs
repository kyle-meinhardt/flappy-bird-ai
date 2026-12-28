import { catalogReady } from "./engine-cards.mjs";
import { reportTitles } from "./experiment-titles.mjs";
import { drawBird, drawCourse, endPreview, updatePreview } from "./view.mjs";
import { createFlight, step, controller, observe, courseTarget, tickRate } from "./flight.mjs";
import { nextGapDelta } from "./training-inputs.mjs";

const $ = s=>document.querySelector(s);
const publicArchive = document.documentElement.hasAttribute("data-public-archive");
const registryUrl = publicArchive ? "./archive/registry.json" : "./api/registry";
const lab=$("#lab"), sim=$("main");
const esc = s=>String(s??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const num=n=>n==null?"—":n.toLocaleString("en-US",{maximumFractionDigits:1});
const arch=r=>r.config?[r.config.inputs.length,...r.config.layers,1].join(" → "):"Rule";
const tag=r=>r.kind==="single"?"Single":r.kind==="training"?"Training":r.full?"Validation":r.stats?"Archive":"Study";
const score=r=>r.stats? r.stats.finished+" / "+r.stats.n:"—";
const order=(a,b)=>b.stats.finished-a.stats.finished||b.stats.low-a.stats.low||b.stats.mean-a.stats.mean;
const titleText=r=>`<span title="${esc(reportTitles(r).full)}">${esc(reportTitles(r).short)}</span>`;
let rows=[],revision=0,replayId=0;
function graph(series,max,labels,caption){
  const w=620,h=142,x=i=>38+i*568/Math.max(1,series[0].length-1),y=n=>h-124*n/max;
  return `<svg class="plot" viewBox="0 0 ${w} 171" role="img" aria-label="${esc(caption)}">
    ${[0,max/2,max].map(n=>`<path d="M38 ${y(n)}H606" stroke="#dce0ee"/><text x="31" y="${y(n)+4}" text-anchor="end">${n}</text>`).join("")}
    ${series.map((values,j)=>`<polyline points="${values.map((n,i)=>x(i)+","+y(n)).join(" ")}" fill="none" stroke="${["#4a38bc","#c15e15","#669273"][j]}" stroke-width="3" stroke-linejoin="round" />`).join("")}
    ${series[0].length<=60?series[0].map((n,i)=>`<circle cx="${x(i)}" cy="${y(n)}" r="3.5" fill="#4a38bc"><title>${esc(labels[i])} · ${num(n)}</title></circle>`).join(""):""}
    <text x="38" y="165">${esc(labels[0])}</text><text x="606" text-anchor="end" y="165">${esc(labels.at(-1))}</text></svg>`;
}
function openModel(r,training){
  const button=[...document.querySelectorAll("#pilot-tab-strip button")].find(b=>b.dataset.engine===r.engine);
  if(!button) return $("#error").textContent="Model is still loading. Try again in a moment.";
  const target=document.getElementById(button.getAttribute("aria-controls"));
  if(target.querySelector(".engine-generation").disabled){
    $("#error").textContent="Wait for the current preview to finish before changing the selection.";
    return;
  }
  changeView(training?"#simulator/train/"+encodeURIComponent(r.engine):"#simulator/results/"+encodeURIComponent(r.id));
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

function survivalPlot(values, total) {
  // The viewBox matches the map's height, including the tick labels and caption.
  const x = gate => 43 + 420 * gate / courseTarget;
  const y = count => 168 - 154 * count / total;
  const ticks = [...new Set([0, Math.round(total / 2), total])];
  const finished = values.at(-1);
  const endY = y(finished);
  let path = "M43 14";
  for (let i = 1; i < values.length; i++) {
    if (values[i] !== values[i-1]) path += ` H${x(i)} V${y(values[i])}`;
  }
  return `<svg class="survival-plot" viewBox="0 0 490 227" role="img" aria-label="Runs remaining by gates cleared. ${finished} of ${total} finished">
    ${ticks.map(count => `<path d="M43 ${y(count)}H463" class="guide"/><text x="33" y="${y(count)+6}" text-anchor="end">${count}</text>`).join("")}
    <path d="M43 14V168H463" fill="none" stroke="var(--ink)" stroke-width="1.5"/>
    <path d="${path} H463" stroke="currentColor" stroke-width="3" fill="none"/>
    <circle cx="43" cy="14" r="5.5" fill="currentColor"/>
    <circle cx="463" cy="${endY}" r="5.5" fill="currentColor"/>
    <text class="finish-count" x="463" y="${endY < 28 ? endY+24 : endY-10}" text-anchor="middle">${finished}</text>
    ${[0,250,500,750,courseTarget].map(gate => `<text x="${x(gate)}" y="192" text-anchor="middle">${num(gate)}</text>`).join("")}
    <text x="253" y="224" text-anchor="middle">Gates cleared</text>
  </svg>`;
}

function connectRunKey(grid, counts) {
  const key = $("#run-key");
  key.innerHTML = `<div><b>Gates</b><b>Runs</b></div>` + gateBands.map((band, i) =>
    `<div><i class="heat-${i}"></i>${band.label}<b>${counts[i]}</b></div>`).join("");

  // Keep the tooltip out of hit testing, including when it covers other tiles.
  grid.onpointerover = ({target, pointerType}) => {
    if (target.dataset.i == null || pointerType === "touch") return;
    key.hidden = false;
    const x = target.offsetLeft + target.offsetWidth / 2;
    const left = Math.max(0, Math.min(x - key.offsetWidth / 2, grid.clientWidth - key.offsetWidth));
    const above = target.offsetTop + target.offsetHeight / 2 > grid.clientHeight / 2;
    key.classList.toggle("above", above);
    key.style.left = left + "px";
    key.style.top = (target.offsetTop + (above ? -key.offsetHeight - 7 : target.offsetHeight + 7)) + "px";
    key.style.setProperty("--tip", (x - left) + "px");
  };
  grid.onpointerout = grid.onpointercancel = () => { key.hidden = true; };
}

function renderRuns(r) {
  $("#survival").innerHTML = survivalPlot(survival(r), r.stats.n);
  const counts = gateBands.map(() => 0);
  for (const run of r.runs) counts[bandIndex(run.gates)]++;
  const grid = $("#heat");
  grid.innerHTML = r.runs.map((run, i) => {
    const band = bandIndex(run.gates);
    const label = `Run ${i+1} · Seed ${run.seed} · ${run.gates} ${run.gates === 1 ? "gate" : "gates"} · ${gateBands[band].label}: ${counts[band]} ${counts[band] === 1 ? "run" : "runs"}`;
    return `<button type="button" class="heat-${band}" aria-label="${esc(label)}" data-i="${i}" tabindex="${i ? -1 : 0}"></button>`;
  }).join("");
  connectRunKey(grid, counts);
  grid.onclick = e => { if (e.target.dataset.i != null) choose(r, Number(e.target.dataset.i)); };
  // One Tab stop for the map keeps both footer actions within easy reach.
  grid.onkeydown = e => {
    const i = Number(e.target.dataset.i);
    const next = {ArrowLeft:i-1, ArrowRight:i+1, ArrowUp:i-10, ArrowDown:i+10, Home:0, End:r.runs.length-1}[e.key];
    if (next == null) return;
    e.preventDefault();
    grid.children[next]?.focus();
  };
  grid.onfocusin = e => {
    grid.querySelector('[tabindex="0"]').tabIndex = -1;
    e.target.tabIndex = 0;
  };
}
function choose(r,i,preview=false){
  const run=r.runs[i];
  for (const cell of document.querySelectorAll("#heat button")) {
    cell.setAttribute("aria-pressed", !preview && Number(cell.dataset.i) === i);
  }
  const short=preview||run.gates<courseTarget;
  if(sim.hidden)replay(r,run,short);
  else inlineReplay(r,i,short,preview);
}
function stopReplay(){
  replayId++;
  $("#replay-bar").hidden=true;
  $("#playback")?.remove();
  updatePreview();
}
async function inlineReplay(r,i,short,startPaused=false){
  endPreview();
  const id=++replayId,run=r.runs[i];
  const bar=$("#replay-bar"),caption=$("#replay-caption"),toggle=$("#replay-toggle"),slider=$("#replay-time");
  $("#playback")?.remove();
  bar.hidden=false;
  caption.textContent="Loading seed "+run.seed+"…";
  slider.disabled=toggle.disabled=true;
  try{
    const actions=await recordedActions(r,run);
    if(id!==replayId)return;
    let state=createFlight(run.seed);
    const end=actions.length;
    let pos=0,paused=startPaused,last=performance.now(),fraction=0;
    function seek(tick){
      pos=Math.min(end,tick);
      slider.value=pos;
      if(pos<state.ticks)state=createFlight(run.seed);
      while(state.ticks<pos)step(state,actions[state.ticks]);
      const ctx=$("#playback").getContext("2d");
      ctx.imageSmoothingEnabled=false;
      drawCourse(state,ctx);
      drawBird(state,state.y,0,ctx);
      $("#progress").value=String(state.cleared);
      caption.textContent="Seed "+run.seed+" · "+Math.floor(pos/60)+" / "+Math.ceil(end/60)+" s";
      if(pos===end)paused=true;
      toggle.textContent=paused?"▶":"Ⅱ";
      toggle.setAttribute("aria-label",paused?"Play replay":"Pause replay");
    }
    if(!$("#playback")){
      const canvas=document.createElement("canvas");
      canvas.id="playback";canvas.width=288;canvas.height=464;
      canvas.setAttribute("aria-label","Saved run replay");
      $(".playfield").append(canvas);
    }
    slider.max=end;slider.disabled=toggle.disabled=false;
    slider.oninput=()=>seek(Number(slider.value));
    toggle.onclick=()=>{
      paused=!paused;
      seek(pos===end?0:pos);
      if(!paused && !pending){
        last=performance.now();
        pending=requestAnimationFrame(frame);
      }
    };
    seek(short?Math.max(0,run.ticks-5*tickRate):0);
    let pending;
    function frame(now){
      pending=null;
      if(id!==replayId)return;
      if(!paused){
        fraction+=Math.min(100,now-last)*Number($("#replay-rate").value)*tickRate/1000;
        if(fraction>=1){seek(pos+Math.floor(fraction));fraction%=1;}
      }
      last=now;
      if(!paused)pending=requestAnimationFrame(frame);
    }
    if(!paused)pending=requestAnimationFrame(frame);
  }catch(e){if(id===replayId)caption.textContent=e.message;}
}
// Mirror models/four_bit.py for local and archived replays.
function fourBitAction(flight) {
  const {gateDistance, gapOffset} = observe(flight);
  const x = Math.round(gateDistance * 288);
  const d = Math.round(gapOffset * 48);
  return d >= (x >= 25 ? 37 : x >= 17 ? 29 : 10);
}

async function recordedActions(r,run){
    const flight=createFlight(run.seed);
    let actions=[];
    if(r.weights || r.engine==="four_bit.py" || r.engine==="hand_rule.py" || (r.engine==="linear.py"&&!r.generation)){
      const policy = r.engine === "four_bit.py" ? fourBitAction :
        r.weights ? controller(r.weights) : s => observe(s).gapOffset > 0.2;
      while(flight.alive&&flight.cleared<courseTarget){
        const flap=policy(flight);
        actions.push(flap);
        step(flight,flap);
      }
    }else if(publicArchive||r.generation!=null){
      if (publicArchive&&!r.network) throw Error("This archived checkpoint does not have replay data.");
      const response = await fetch(publicArchive?"./archive/networks/" + encodeURIComponent(r.network):"./api/models/network?"+new URLSearchParams({id:r.engine,generation:r.generation,candidate:r.candidate}));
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
    if(flight.ticks!==run.ticks||flight.cleared!==run.gates||(flight.crash??"target_reached")!==run.outcome)
      throw Error("The available checkpoint does not reproduce this result. Replay withheld.");
    return actions;
}
async function replay(r,run,short){
  const id=++replayId, status=$("#replay-status");
  status.textContent="Checking saved result…";
  try{
    const actions=await recordedActions(r,run);
    if(id!==replayId)return;
    const state=createFlight(run.seed),start=short?Math.max(0,actions.length-5*tickRate):0;
    while(state.ticks<start)step(state,actions[state.ticks]);
    const dialog=$("#film"),ctx=dialog.querySelector("canvas").getContext("2d");
    const overlay=dialog.querySelector(".flight-score");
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
      overlay.value=String(state.cleared);
      const done=state.ticks===actions.length;
      $("#film-info").textContent=`Seed ${run.seed} · ${state.cleared} gates`+(done?" · "+run.outcome.replaceAll("_"," "):"");
      if(!done)requestAnimationFrame(frame);else pause.disabled=true;
    }
    status.textContent="";
    frame(time);
  }catch(e){status.textContent=e.message;}
}
function bestBatch(engine) {
  const batches = rows.filter(r => r.engine === engine && r.stats && r.kind !== "single" && r.status !== "running");
  return batches.filter(r => r.full).sort(order)[0] ??
    batches.filter(r => r.stats.n === 100).sort(order)[0];
}

function savedBatch(records, generation, candidate) {
  const batches = records.filter(row => row.stats && row.kind !== "single");
  const matching = batches.filter(row => row.generation === generation && row.candidate === candidate);
  return matching.find(row => row.full) ?? matching[0];
}

function detail(record,inline=false){
  const related = record.engine && !record.stats && record.status !== "running"
    ? savedBatch(rows.filter(row => row.engine === record.engine).reverse(), record.generation, record.candidate)
    : null;
  const r = related ?? record;
  const c=record.config,h=record.history?.filter(x=>x.best!=null)??[];
  lab.innerHTML=`${inline?"":`<a href="#experiments">← Experiments</a>
    <section class="block player-card">
    <div class="between"><h1>${titleText(record)}</h1><span>${tag(record)} · ${esc(record.date.slice(0,10))}</span></div>
    <p>${esc(c?.hypothesis|| (c?arch(record)+" · "+c.inputs.join(", "):record.engine==="four_bit.py" ? "Compare two quantized inputs using four bits in total." : "Flap when the gap offset exceeds 0.20."))}</p>
    ${record.name.includes("Reliability")?"<p>The archived reliability ranking is unavailable in this trainer.</p>":""}
    <div class="actions">${!publicArchive&&record.available&&!inline?'<button id="test">Test model</button>':""}
    ${!publicArchive&&record.available&&c&&!inline?'<button id="continue">Continue training</button>':""}
    ${record.file?`<a download href="${publicArchive ? "./archive/reports/" : "./api/report?file="}${encodeURIComponent(record.file)}">Report JSON ↓</a>`:""}</div>
    <p id="error" role="status"></p>
    ${record.reconstructed?"<p>Reconstructed from the original Python populations. Candidate 19 led G1 at 72.53 gates and candidate 3 led G2 at 75.31.</p>":""}
    ${record.kind==="study"&&!record.available?"<p>Archived branch · Replay its saved weights.</p>":""}
    </section>`}
    ${related ? `<b>Saved batch · ${titleText(related)}</b>` : ""}
    ${r.stats?`<dl class="result-metrics">
      <div class="finished"><dt>Finished</dt><dd>${r.stats.finished}<span>/${r.stats.n}</span></dd></div>
      <div><dt>Avg gates</dt><dd>${num(r.stats.mean)}</dd></div>
      <div><dt>Worst run</dt><dd>${num(r.stats.min)}</dd></div>
      <div><dt>Failed</dt><dd>${r.stats.n-r.stats.finished}</dd></div>
    </dl>
    <div class="analysis-grid">
      <section class="course-grid">
        <h2>Run map</h2>
        <div class="run-map">
          <div id="heat" role="group" aria-label="Select a run to replay. Use arrow keys to move between runs."></div>
          <div id="run-key" aria-hidden="true" hidden></div>
        </div>
      </section>
      <section class="curve">
        <h2>Runs remaining</h2>
        <div id="survival"></div>
      </section>
    </div>
    <p id="replay-status" role="status"></p>
    `:
    `<section class="block player-card"><h2>${r.status==="running"?"Evaluation in progress":"Training record"}</h2>
    <p>${r.trainingMean!=null?"Best training mean · "+num(r.trainingMean)+" gates. ":""}This record has no validation scores.</p>
    </section>`}
    ${!inline&&h.length?`<section class="block player-card"><h3>Training gates by generation</h3>${graph(["best","mean","worst"].map(key=>h.map(x=>x[key])),1000,h.map(x=>"G"+x.generation),"Best, mean and worst gates")}<div class="legend"><span>Best</span><span>Mean</span><span>Worst</span></div></section>`:""}
    <dialog id="film" class="player-card"><p id="film-info"></p><div class="bezel"><div class="playfield"><canvas width="288" height="464"></canvas><output class="flight-score" aria-label="Levels cleared">0</output></div></div><div class="actions">
    <button id="film-pause">Pause</button><select id="film-speed" aria-label="Replay speed">${[0.25,0.5,1,2,5,10,50,100].map(n=>`<option value="${n}" ${n===1?"selected":""}>${n}×</option>`).join("")}</select><form method="dialog"><button>Close</button></form></div></dialog>`;
  $("#test")?.addEventListener("click",()=>openModel(record,false));
  $("#continue")?.addEventListener("click",()=>openModel(record,true));
  if(r.stats)renderRuns(r);
  if(inline) previewSavedRun(r);
}

function previewSavedRun(record) {
  if (!record?.runs?.length || selectedCard?.previewRunning || selectedCard?.batchRunning) return;
  if (!record.weights && record.engine !== "hand_rule.py" && record.engine !== "four_bit.py" &&
      (record.generation == null || (publicArchive && !record.network))) return;
  const worst = record.runs.findIndex(run => run.gates === record.stats.min);
  if (worst >= 0) choose(record, worst, true);
}
let switching=false;
let selectedCard=null;
let refreshTimer;
const resultsHost=card=>card?.panel.querySelector(".model-results");
function mount(host){
  lab.replaceChildren();
  host.querySelector(".report-host").append(lab);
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
    ?? exact.find(x=>x.stats && x.kind!=="single") ?? exact.find(x=>x.kind==="training");
  if(r) detail(r,true);
  else lab.innerHTML="<p>No saved results for this candidate. Run 100 tests to see results.</p>";
  const picker=document.createElement("div");
  picker.className="record-picker";
  picker.innerHTML=`<label>Saved results<span class="select-control"><select aria-label="Saved results">
    ${!r?`<option value="">G${card.generation} C${card.candidate} · No results</option>`:""}
    ${records.map(x=>`<option value="${esc(x.id)}" ${x===r?"selected":""}>${x.generation!=null?"G"+x.generation+" C"+x.candidate+" · ":""}${tag(x)} · ${x.stats?score(x):"History"} · ${esc(x.date.slice(0,10))}</option>`).join("")}
    </select><span class="selection-preview" aria-hidden="true">${r?.full ? "Validation v1" : r ? esc(tag(r)) : "No results"}</span></span></label>`;
  const select=picker.querySelector("select");
  select.title = select.selectedOptions[0]?.textContent ?? "";
  if(!records.length)select.disabled=true;
  select.onchange=()=>{if(select.value) location.hash="simulator/results/"+encodeURIComponent(select.value);};
  const info=card.panel.querySelector(".record-info");
  if (publicArchive) {
    // A history-only record can leave the checkpoint selectors unchanged.
    card.archiveRecord = r?.generation == null ? exact.find(x => x.weights || x.network) ?? r : r;
    card.refreshNetwork();
  }
  info.replaceChildren(picker);
  info.hidden=false;
  const description=card.panel.querySelector(".model-description");
  const notes=description.querySelector("textarea");
  const noteStatus=description.querySelector(".note-state");
  const noteKey="flight-lab.experiment-notes."+card.id;
  if(!notes.oninput){
    try{
      const existingNotes = records.map(record => localStorage.getItem("flight-lab.notes."+record.id)).filter(Boolean);
      notes.value=localStorage.getItem(noteKey)??[...new Set(existingNotes)].join("\n\n");
    }catch{}
    notes.oninput=()=>{
      try{
        localStorage.setItem(noteKey,notes.value);
        noteStatus.textContent="Saved locally.";
      }catch{noteStatus.textContent="Browser storage unavailable.";}
    };
  }
  const rename=document.createElement("form");
  rename.className="rename-experiment";
  rename.innerHTML='<label>Experiment name<input maxlength="32" required></label><button>Rename</button><small role="status">Saved in this browser</small>';
  const name=rename.querySelector("input");
  name.value=card.tab.textContent;
  rename.onsubmit=e=>{
    e.preventDefault();
    const label=name.value.trim();
    const status=rename.querySelector("small");
    if(!label){status.textContent="Enter a name.";return;}
    try{
      localStorage.setItem("flight.name."+card.id,label);
      card.tab.textContent=label;
      card.tab.setAttribute("aria-label",label+" · "+card.tab.dataset.score);
      $("#experiment-name").textContent=label;
      card.panel.querySelector(".model-description h2").textContent=label;
      status.textContent="Saved in this browser.";
    }catch{status.textContent="Browser storage unavailable.";}
  };
  description.querySelector(".experiment-name-settings").replaceChildren(rename);
  if(r?.status==="running"){
    function refreshIdle(){
      if(!viewingResults(card)||host.querySelector(":focus")||lab.querySelector("dialog[open]")) refreshTimer=setTimeout(refreshIdle,2500);
      else route();
    }
    refreshTimer=setTimeout(refreshIdle,2500);
  }
}
const menu=$("#experiment-menu");
function displayName(r){
  const button=document.getElementById("model-tab-"+encodeURIComponent(r.engine));
  if(!button)return reportTitles(r).short;
  const config=r.config;
  let label=button.dataset.label;
  if(config?.pairedDraws||r.source==="four_neurons.py"&&config?.sourceCandidate===14){
    label=(config.inputs.includes("nextGapDelta")?"Lookahead":"Control")+(config.seed===2718?"":" · "+config.seed);
  }
  try{return localStorage.getItem("flight.name."+r.engine)||label;}catch{return label;}
}
function loadPublicCatalog(){
  const catalog=new Map();
  for(const r of rows){
    if(!r.engine||!r.available)continue;
    if(!catalog.has(r.engine))catalog.set(r.engine,{
      id:r.engine,name:r.name,inputs:r.config?.inputs,layers:r.config?.layers,
      trainedThrough:r.through,generations:[]
    });
    const group=catalog.get(r.engine);
    if(r.generation==null||r.candidate==null)continue;
    let g=group.generations.find(g=>g.generation===r.generation);
    if(!g){
      g={generation:r.generation,candidate:r.candidate,candidates:[]};
      group.generations.push(g);
    }
    if(!g.candidates.includes(r.candidate))g.candidates.push(r.candidate);
  }
  document.dispatchEvent(new CustomEvent("lab-catalog",{detail:[...catalog.values()]}));
}
function populateMenu(){
  for(const button of document.querySelectorAll("#pilot-tab-strip button")){
    const record=bestBatch(button.dataset.engine)??rows.find(x=>x.engine===button.dataset.engine);
    const average=record?.full?num(record.stats.mean):null;
    button.dataset.score=average===null?"—":average+" avg";
    if(record)button.textContent=displayName(record);
    button.tabIndex=0;
    button.setAttribute("aria-label",button.textContent+" · "+(average===null?"No full validation result":average+" average pipes cleared"));
    if(selectedCard?.id===button.dataset.engine)$("#experiment-name").textContent=button.textContent;
  }
}
document.addEventListener("click",e=>{if(!menu.contains(e.target)||e.target.closest("a"))menu.open=false;});
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  const key = $("#run-key");
  if (key) key.hidden = true;
  if (menu.open) {
    menu.open = false;
    menu.querySelector("summary").focus();
  }
});
function changeView(hash){
  history.replaceState(null,"",hash);
  route();
}
document.addEventListener("lab-mode",({detail:{card,results,opening}})=>{
  const sameExperiment = selectedCard === card;
  selectedCard=card;
  $(".players").scrollTop=0;
  if(switching||sim.hidden)return;
  if(results) changeView("#simulator/"+(opening||publicArchive?"model/":"test/")+encodeURIComponent(card.id));
  else {
    revision++;
    clearTimeout(refreshTimer);
    // The replay belongs to the experiment, including its training and notes tabs.
    if (!sameExperiment) stopReplay();
    lab.hidden=true;
    history.replaceState(null,"",card.id==="human"?"#play":card.id==="train"?"#new":"#simulator/train/"+encodeURIComponent(card.id));
    $("#pilot-tabs").hidden=card.id==="human";
  }
});
function viewingResults(card){
  return !switching && !sim.hidden && selectedCard===card && !resultsHost(card)?.hidden;
}
document.addEventListener("lab-testing",({detail:card})=>{
  if(!viewingResults(card))return;
  revision++;
  clearTimeout(refreshTimer);
  stopReplay();
  lab.hidden=true;
});
for(const event of ["lab-selection","lab-finished"]){
  document.addEventListener(event,({detail:card})=>{
    if(!viewingResults(card))return;
    if(event==="lab-selection")endPreview();
    changeView("#simulator/test/"+encodeURIComponent(card.id));
  });
}
async function route(){
  stopReplay();
  clearTimeout(refreshTimer);
  const rev=++revision;
  replayId++;
  const [page,sub,key]=location.hash.slice(1).split("/");
  if(page==="overview" || (page==="simulator" && sub==="results" && !key)){
    changeView("#experiments");
    return;
  }
  const play=!page||page==="play"||(publicArchive&&page==="new")||(page==="simulator"&&!sub);
  for(const a of document.querySelectorAll("#lab-head nav a")){
    if(a.hash===(play?"#play":"#experiments"))a.setAttribute("aria-current","page");
    else a.removeAttribute("aria-current");
  }
  sim.hidden=false;
  menu.open=false;
  $(".players").scrollTop=0;
  lab.scrollTop=0;
  if(play||page==="new"&&!publicArchive){
    lab.hidden=true;
    activate($(play?"#player-tab":"#train-tab"));
    $("#pilot-tabs").hidden=play;
    return;
  }
  $("#pilot-tabs").hidden=false;
  if(!$("#player-panel").hidden){
    if(!$("#pause").hidden&&$("#run-status").textContent==="Flying")$("#pause").click();
    sim.before(lab);
    lab.hidden=false;
    sim.hidden=true;
  }

  document.querySelectorAll(".record-info").forEach(el=>{
    el.hidden=true;
    el.replaceChildren();
  });
  lab.textContent="Reading experiment reports…";
  try{
    const [response]=await Promise.all([fetch(registryUrl),catalogReady]);
    if(!response.ok)throw Error("Could not load experiment reports.");
    const result=await response.json();
    if(rev!==revision)return;
    rows=result.rows;
    if(publicArchive)loadPublicCatalog();
    populateMenu();
    const token=decodeURIComponent((page==="experiments"?sub:key)??"");
    let record=rows.find(x=>x.id===token);
    const auto=page==="experiments"&&!sub;
    const directMode=sub==="test"||(!publicArchive&&sub==="train");
    const engine=auto
      ? selectedCard?.tab?.dataset.engine ?? rows.filter(x=>x.full&&x.available&&x.engine).sort(order)[0]?.engine ?? $("#pilot-tab-strip button")?.dataset.engine
      : sub==="model"||directMode ? token : record?.engine;
    const button=engine&&[...document.querySelectorAll("#pilot-tab-strip button[data-engine]")].find(b=>b.dataset.engine===engine);
    const panel=button&&document.getElementById(button.getAttribute("aria-controls"));
    const locked=panel?.querySelector(".engine-generation")?.disabled;
    if((auto||sub==="model") && !locked) record=bestBatch(engine);
    const mismatch=locked&&record?.generation!=null&&["generation","candidate"].some(k=>panel.querySelector(".engine-"+k).value!==String(record[k]));
    if(button&&!mismatch){
      sim.hidden=false;
      activate(button);

      const train=panel.querySelector(".engine-tabs [data-mode=train]");
      if(sub==="train"&&train){
        lab.hidden=true;
        activate(train);
        if (!locked) previewSavedRun(bestBatch(engine));
        return;
      }
      if(record){
        switching=true;
        try{setCheckpoint(panel,record);}finally{switching=false;}
      }
      if(selectedCard.batchRunning)lab.hidden=true;
      else modelResults(selectedCard,record);
    }else{
      sim.hidden = true;
      sim.before(lab);
      lab.hidden = false;

      if(record)detail(record);else lab.innerHTML='<p>No matching experiment.</p><a href="#experiments">Open experiments</a>';
    }
    if(result.warnings.length){
      const warning=document.createElement("p");
      warning.textContent="Unreadable reports · "+result.warnings.join(", ");
      lab.prepend(warning);
    }
  }catch(error){
    if(rev!==revision)return;
    sim.hidden=true;
    sim.before(lab);
    lab.hidden=false;
    lab.textContent=error.message;
  }
}
window.addEventListener("hashchange",route);
route();
